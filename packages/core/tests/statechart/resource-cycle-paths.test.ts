/** Bug 19 of docs/states/resource-life: a build that failed in a resource cycle kept its holds,
 * a later build closed a loop with them, and `close()` never resolved (ADR 0027). A close that
 * stays open fails its test by the test timeout. The order tests at the end pin what the fix
 * keeps (ADR 0063 d4) and the one order it changes (ADR 0063, as built). */
import { expect, test } from "vitest";

import { withCapsules,
  capsule,
  createScope,
  isError,
  namespace,
  operation,
  resource,
  tag,
  type Resource,
} from "@/index";

type Unit = Resource.Handle<unknown>;

/** `size` resources in a ring: `first` reads the next one, and so on; `last` reads `first`. */
function ring(size: number) {
  const back: Record<string, Unit> = {};
  const last: Unit = resource({ label: "ring.last", depends: back, factory: (_deps, _ctx) => 0 });

  let first = last;
  for (let at = 1; at < size; at++) {
    first = resource({
      label: `ring.${at}`,
      depends: { next: first },
      factory: (_deps, _ctx) => at,
    });
  }

  back.first = first;
  return { first, last };
}

/** Runs `read`, which must throw `CircularResource`. */
function circular(read: () => unknown): void {
  let thrown: unknown;
  try {
    read();
  } catch (error) {
    thrown = error;
  }
  if (!isError(thrown, "CircularResource")) throw thrown;
}

test.each([2, 3, 4, 12])(
  "CloseResolves path 4: a ring of %i, two members resolved; close() resolves (ADR 0027)",
  async (size) => {
    const { first, last } = ring(size);
    const scope = createScope();

    circular(() => scope.resolve(first));
    circular(() => scope.resolve(last));

    expect((await scope.close()).status).toBe("cancelled");
  },
);

test("CloseResolves: a resource outside the ring reads it; close() resolves (ADR 0027)", async () => {
  const { first, last } = ring(2);
  const outside = resource({ label: "outside", depends: { first }, factory: (_deps, _ctx) => 0 });
  const scope = createScope();

  circular(() => scope.resolve(outside));
  circular(() => scope.resolve(last));

  expect((await scope.close()).status).toBe("cancelled");
});

test("CloseResolves: a close during a pool build beside the ring ends the pool once (ADR 0027)", async () => {
  const gate = Promise.withResolvers<void>();
  let ends = 0;
  const pool = resource({
    label: "async.pool",
    factory: async (_deps, ctx) => {
      await gate.promise;
      ctx.defer(() => void ends++);
      return 1;
    },
  });
  const back: Record<string, Unit> = { pool };
  const b = resource({ label: "async.b", depends: back, factory: (_deps, _ctx) => 0 });
  const a = resource({ label: "async.a", depends: { b }, factory: (_deps, _ctx) => 0 });
  const scope = createScope();
  back.a = a;

  circular(() => scope.resolve(a));
  circular(() => scope.resolve(b));
  const closed = scope.close();
  gate.resolve();
  await closed;

  expect(ends).toBe(1);
});

test("CloseResolves: a ring of session resources; the session and its parent close (ADR 0027)", async () => {
  const back: Record<string, Unit> = {};
  const b = resource({
    label: "s.b",
    target: "session",
    depends: back,
    factory: (_deps, _ctx) => 0,
  });
  const a = resource({
    label: "s.a",
    target: "session",
    depends: { b },
    factory: (_deps, _ctx) => 0,
  });
  const scope = createScope();

  back.a = a;
  const session = scope.session((handle) => {
    circular(() => handle.resolve(a));
    circular(() => handle.resolve(b));
  });

  const closed = await scope.close();
  await session;

  expect(closed.status).toBe("cancelled");
});

test("DependentFinishesFirst: a named pool fails in a cycle, then builds with another fallback; its client ends first (ADR 0063 d4)", async () => {
  const log: string[] = [];
  const next = tag<Resource.Handle<number>>({ label: "next" });
  const pool = resource({
    label: "pool",
    target: "namespace",
    depends: { next },
    factory: (_deps, ctx) => {
      ctx.defer(() => void log.push("pool"));
      return 1;
    },
  });
  const client = resource({
    label: "client",
    target: "namespace",
    depends: { pool },
    factory: (deps, ctx) => {
      ctx.defer(() => void log.push("client"));
      return deps.pool + 1;
    },
  });
  const leaf = resource({ label: "leaf", factory: () => 0 });
  const head = namespace();
  const loop = namespace({ tags: [next(client)] });
  const safe = namespace({ tags: [next(leaf)] });
  const scope = createScope();

  circular(() => scope.resolve(pool, { ns: [head, loop] }));
  scope.resolve(pool, { ns: [head, safe] });
  scope.resolve(client, { ns: head });
  await scope.close();

  expect(log).toEqual(["client", "pool"]);
});

test("DependentFinishesFirst: a run borrows a client whose build fails; the released pool ends after the run (ADR 0063 d4)", async () => {
  const log: string[] = [];
  const offline = new Error("the client is offline");
  let fail = (): void => undefined;
  const gate = new Promise<void>((resolve) => {
    fail = resolve;
  });
  const pool = resource({
    label: "pool",
    factory: (_deps, ctx) => {
      ctx.defer(() => void log.push("pool"));
      return 1;
    },
  });
  const client = resource({
    label: "client",
    depends: { pool },
    factory: async () => {
      await gate;
      throw offline;
    },
  });
  const lender = capsule({
    label: "lender",
    governance: true,
    hooks: {
      run: async (event) => {
        event.defer(() => void log.push("run"));
        const load = event.load(client, { role: "handler", explain: "Borrow the client" });
        await expect(load).rejects.toBe(offline);
        return event.next();
      },
    },
  });

  const scope = await createScope({ capsules: withCapsules([lender]) }).ready;
  const running = scope.run(operation({ label: "task", run: async () => 1 }));
  scope.release(pool);
  fail();
  await running;
  await scope.close();

  expect(log).toEqual(["run", "pool"]);
});

test("a release does not wait for a borrowed client that was never built (ADR 0063, as built)", async () => {
  const log: string[] = [];
  const offline = new Error("the lookup is offline");
  let release = (): void => undefined;
  const pool = resource({
    label: "pool",
    factory: (_deps, ctx) => {
      ctx.defer(() => void log.push("pool"));
      return 1;
    },
  });
  const lookup = resource({
    label: "lookup",
    factory: () => {
      release();
      throw offline;
    },
  });
  const client = resource({
    label: "client",
    depends: { pool, lookup },
    factory: (_deps, _ctx) => 1,
  });
  const lender = capsule({
    label: "lender",
    governance: true,
    hooks: {
      run: async (event) => {
        event.defer(() => void log.push("run"));
        const load = event.load(client, { role: "handler", explain: "Borrow the client" });
        await expect(load).rejects.toBe(offline);
        return event.next();
      },
    },
  });

  const scope = await createScope({ capsules: withCapsules([lender]) }).ready;
  release = () => scope.release(pool);
  await scope.run(operation({ label: "task", run: async () => 1 }));
  await scope.close();

  expect(log).toEqual(["pool", "run"]);
});
