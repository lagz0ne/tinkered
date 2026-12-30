import { getEventListeners } from "node:events";
import { setImmediate as settle } from "node:timers/promises";

import { makeTestClock, memory } from "@tinkered/core/testing";
import { afterEach, expect, test } from "vitest";
import { z } from "zod";

import { keyedData, withCapsules, createScope, data, isError, operation, remoteData, withRemoteDataServer, transport } from "@/main";
import type { Data, RpcHooks, Scope } from "@/main";

const { hook } = transport;

// The time to ask again (ADR 0139 3): a part in use asks again on its cell's clock.

type Task = { project: string; id: string; title: string };

const tasks = keyedData({
  label: "refetch.tasks",
  mode: "keyed",
  key: (t: Task) => ({ project: t.project, id: t.id }),
});

const board = remoteData({ tasks });

const closers: Array<() => unknown> = [];

afterEach(async () => {
  for (const close of closers.splice(0).reverse()) await close();
});

const until = async (ok: () => boolean) => {
  for (let tries = 0; !ok(); tries++) {
    if (tries > 300) throw new Error("timed out");
    await settle();
  }
};

async function boot(
  refetchInterval?: { tasks?: number },
  onStart?: RpcHooks["onStart"],
  seeded = false,
) {
  const rows = new Map<string, Task>([["p1/a", { project: "p1", id: "a", title: "a" }]]);
  const asked: unknown[] = [];
  let refuse = false;
  let held: Promise<void> | undefined;
  const hold = () => {
    const gate = Promise.withResolvers<void>();
    held = gate.promise;
    closers.push(gate.resolve);
    return gate.resolve;
  };
  const loadTasks = operation({
    label: "refetch.load",
    input: z.object({ project: z.string(), id: z.string().optional() }),
    run: async (_, { input }) => {
      asked.push(input);
      const result = [...rows.values()].filter((t) => t.project === input.project);

      const wait = held;
      held = undefined;
      await wait;
      return result;
    },
  });
  const guard = operation({
    label: "refetch.guard",
    input: hook.start,
    run: (_, { input }) => (refuse ? input.refuse({ why: "closed" }) : undefined),
  });

  const server = await createScope({
    capsules: withCapsules([
      board({ serve: withRemoteDataServer(), load: { tasks: loadTasks }, onStart: [guard] }),
      memory.server({ services: [board] }),
    ]),
  }).ready;
  closers.push(() => server.close());

  const clock = makeTestClock();
  let lifetime: AbortSignal | undefined;
  const listeners = () => getEventListeners(lifetime!, "abort").length;
  const tab = await createScope({
    clock: {
      ...clock,
      sleep: (ms, signal) => {
        if (ms === refetchInterval?.tasks) lifetime = signal;
        return clock.sleep(ms, signal);
      },
    },
    capsules: withCapsules([
      memory.client({ peer: server }),
      board({
        read: memory.client,
        onStart,
        ...(refetchInterval && { refetchInterval }),
        ...(seeded && {
          initial: {
            tasks: [
              { read: "where" as const, part: { project: "p1" }, members: [...rows.values()] },
            ],
          },
        }),
      }),
    ]),
  }).ready;
  closers.push(() => tab.close());

  /** Moves the client's time, then lets the asks it starts land. */
  const pass = async (ms: number) => {
    clock.advance(ms);
    await settle();
  };
  const closeGate = (on: boolean) => {
    refuse = on;
  };
  return { tab, server, rows, asked, pass, closeGate, hold, listeners };
}

/** A reader kept in use until `stop`. */
const watch = <T>(scope: Scope.Handle, read: Data.Read<T>) => {
  const reader = scope.resolve(read);
  return { get: () => reader.get(), stop: reader.watch(() => undefined) };
};

const titles = (list: readonly Task[]) => list.map((t) => t.title);

test("a part in use asks again each interval, and sees a write no one signalled", async () => {
  const app = await boot({ tasks: 1000 });
  const p1 = watch(app.tab, board.tasks.where({ project: "p1" }));
  await until(() => p1.get().length > 0);

  app.rows.set("p1/a", { project: "p1", id: "a", title: "quiet" });
  await app.pass(999);
  const before = titles(p1.get());
  await app.pass(1);

  expect(before).toEqual(["a"]);
  expect(titles(p1.get())).toEqual(["quiet"]);
  expect(app.asked).toHaveLength(2);

  await app.pass(1000);
  expect(app.asked).toHaveLength(3);
});

test.each([undefined, { tasks: 0 }])("polling stays off with %j", async (interval) => {
  const app = await boot(interval);
  const p1 = watch(app.tab, board.tasks.where({ project: "p1" }));
  await until(() => p1.get().length > 0);

  await app.pass(3_600_000);

  expect(app.asked).toHaveLength(1);
});

test("a part with no reader stops its clock", async () => {
  const app = await boot({ tasks: 1000 });
  const p1 = watch(app.tab, board.tasks.where({ project: "p1" }));
  await until(() => p1.get().length > 0);

  p1.stop();
  await app.pass(5000);

  expect(app.asked).toHaveLength(1);
});

test("a part that rides a wider part asks nothing on its own clock", async () => {
  const app = await boot({ tasks: 1000 });
  const p1 = watch(app.tab, board.tasks.where({ project: "p1" }));
  await until(() => p1.get().length > 0);
  const a = watch(app.tab, board.tasks.where({ project: "p1", id: "a" }));
  await settle();

  await app.pass(1000);

  expect(titles(a.get())).toEqual(["a"]);
  expect(app.asked).toEqual([{ project: "p1" }, { project: "p1" }]);
});

test("a refused part waits for its clock, then asks again", async () => {
  const app = await boot({ tasks: 1000 });
  app.closeGate(true);
  const read = board.tasks.where({ project: "p1" });
  const p1 = watch(app.tab, read);
  const state = app.tab.resolve(board.status(read));
  await until(() => state.get()?.status === "fault");

  app.closeGate(false);
  await app.pass(1000);
  await until(() => state.get()?.status === "ready");

  expect(titles(p1.get())).toEqual(["a"]);
});

test.each([-1, 0.5, NaN, Infinity, 2 ** 31])(
  "rejects an invalid interval of %s at setup",
  async (tasks) => {
    try {
      await boot({ tasks });
      expect.unreachable();
    } catch (error) {
      if (!isError(error, "DataValidationFailed")) throw error;
      expect(error.payload).toMatchObject({ label: "remoteData.refetchInterval" });
    }
  },
);

test("a slow first read and slow polls each show their answer before one overdue poll", async () => {
  const app = await boot({ tasks: 1000 });
  let release = app.hold();
  const part = watch(app.tab, board.tasks.where({ project: "p1" }));
  await until(() => app.asked.length === 1);

  const seen = [];
  for (const title of ["b", "c"]) {
    await app.pass(1000);
    await app.pass(1000);
    seen.push(app.asked.length);

    app.rows.set("p1/a", { project: "p1", id: "a", title });
    release();
    release = app.hold();
    await settle();
    seen.push(titles(part.get()));
  }
  await app.pass(1000);
  part.stop();
  release();
  await settle();

  expect(seen).toEqual([1, ["a"], 2, ["b"]]);
  expect(app.asked).toHaveLength(3);
});

test("invalidate and a write still ask while a poll waits", async () => {
  const app = await boot({ tasks: 1000 });
  const part = watch(app.tab, board.tasks.where({ project: "p1" }));
  await settle();
  const release = app.hold();
  await app.pass(1000);

  const task = { project: "p1", id: "a", title: "new" };
  await app.tab.run(board.invalidate, { input: { tasks: { project: "p1" } } });
  app.rows.set("p1/a", task);
  app.server.controller(tasks).set(task);
  await settle();
  const seen = titles(part.get());
  release();
  await settle();

  expect(seen).toEqual(["new"]);
  expect(titles(part.get())).toEqual(["new"]);
  expect(app.asked).toHaveLength(4);
});

test("reconnects release each old stream's abort listener", async () => {
  const app = await boot({ tasks: 1000 });
  const part = watch(app.tab, board.tasks.where({ project: "p1" }));
  await settle();
  const start = app.listeners();

  for (let i = 0; i < 3; i++) {
    app.server.run(board.drop);
    await settle();
    await app.pass(100);
  }

  const live = app.listeners();
  part.stop();
  await settle();

  expect(app.asked).toHaveLength(4);
  expect(live).toBe(start);
  expect(app.listeners()).toBe(0);
});

test("waking a refused part releases the old wait's abort listener", async () => {
  const app = await boot({ tasks: 1000 });
  app.closeGate(true);
  const read = board.tasks.where({ project: "p1" });
  watch(app.tab, read);
  await settle();
  const start = app.listeners();

  await app.pass(1000);
  await app.pass(1000);

  expect(app.tab.resolve(board.status(read)).get()?.status).toBe("fault");
  expect(app.listeners()).toBe(start);
});

test("a slow read after reconnect finishes before the next poll", async () => {
  const app = await boot({ tasks: 1000 });
  watch(app.tab, board.tasks.where({ project: "p1" }));
  await settle();
  app.server.run(board.drop);
  await settle();
  const release = app.hold();
  await app.pass(100);

  await app.pass(900);
  const before = app.asked.length;
  release();
  await settle();

  expect(before).toBe(2);
  expect(app.asked).toHaveLength(3);
});

test("a new reader polls before a stopped reader's slow load finishes", async () => {
  const app = await boot({ tasks: 1000 });
  const read = board.tasks.where({ project: "p1" });
  app.hold();
  const first = watch(app.tab, read);
  await until(() => app.asked.length === 1);
  first.stop();
  const second = watch(app.tab, read);
  await until(() => second.get().length > 0);

  app.rows.set("p1/a", { project: "p1", id: "a", title: "quiet" });
  await app.pass(1000);

  expect(titles(second.get())).toEqual(["quiet"]);
});

test.each([true, false])("poll while the stream opens, seeded = %s", async (seeded) => {
  const opening = Promise.withResolvers<void>();
  const held = Promise.withResolvers<void>();
  const guard = operation({
    label: "refetch.open",
    input: hook.start,
    run: async (_, { input }) => {
      if (input.key !== "tasks") return;
      held.resolve();
      await opening.promise;
    },
  });
  const app = await boot({ tasks: 1000 }, [guard], seeded);
  closers.push(opening.resolve);
  const part = watch(app.tab, board.tasks.where({ project: "p1" }));
  await held.promise;
  if (!seeded) await app.tab.run(board.invalidate, { input: { tasks: { project: "p1" } } });
  const before = titles(part.get());

  app.rows.set("p1/a", { project: "p1", id: "a", title: "quiet" });
  await app.pass(1000);

  expect(before).toEqual(["a"]);
  expect(titles(part.get())).toEqual(["quiet"]);
});

test("a new answer frees the next poll even when an older load is still running", async () => {
  const app = await boot({ tasks: 1000 });
  app.hold();
  const part = watch(app.tab, board.tasks.where({ project: "p1" }));
  await until(() => app.asked.length === 1);
  await app.pass(1000);
  await app.tab.run(board.invalidate, { input: { tasks: { project: "p1" } } });

  app.rows.set("p1/a", { project: "p1", id: "a", title: "quiet" });
  await app.pass(1000);

  expect(titles(part.get())).toEqual(["quiet"]);
});

test("a newer answer wins while invalidate waits for every overlapping load", async () => {
  const app = await boot();
  const part = watch(app.tab, board.tasks.where({ project: "p1" }));
  await until(() => part.get().length > 0);
  const refresh = () => app.tab.run(board.invalidate, { input: { tasks: { project: "p1" } } });

  let done = false;
  const first = app.hold();
  const oldest = refresh().then(() => {
    done = true;
  });
  await until(() => app.asked.length === 2);
  const second = app.hold();
  const middle = refresh();
  await until(() => app.asked.length === 3);

  app.rows.set("p1/a", { project: "p1", id: "a", title: "latest" });
  await refresh();
  first();
  await app.pass(0);
  expect(done).toBe(false);
  expect(titles(part.get())).toEqual(["latest"]);

  second();
  await Promise.all([oldest, middle]);
  expect(titles(part.get())).toEqual(["latest"]);
  part.stop();
});
