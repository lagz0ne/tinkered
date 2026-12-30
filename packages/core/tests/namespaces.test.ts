import { expect, test } from "vitest";

import { withCapsules,
  createScope,
  data,
  capsule,
  isError,
  namespace,
  operation,
  resource,
  tag,
  type Ns,
} from "@/index";

const asNumber = (v: unknown): number => {
  if (typeof v !== "number") throw new Error("not a number");
  return v;
};

const cellOps = (cell: ReturnType<typeof data<number>>) => ({
  bump: operation({
    label: "bump",
    input: asNumber,
    depends: { c: cell.controller },
    run: ({ c }, ctx) => {
      c.set(ctx.input);
      return c.get();
    },
  }),
  read: operation({
    label: "read",
    depends: { count: cell },
    run: ({ count }) => count,
  }),
});

test("two namespaces split one cell; the default is untouched", () => {
  const a = namespace();
  const b = namespace();
  const count = data({ label: "count", initial: 0, parse: asNumber });
  const { bump, read } = cellOps(count);
  const scope = createScope();

  expect(scope.run(bump, { input: 1, ns: a })).toBe(1);
  expect(scope.run(bump, { input: 2, ns: b })).toBe(2);
  expect(scope.run(read, { ns: a })).toBe(1);
  expect(scope.run(read, { ns: b })).toBe(2);
  expect(scope.run(read, { ns: [a, b] })).toBe(1);
  expect(scope.run(read)).toBe(0);

  expect(scope.resolve(count)).toBe(0);
  expect(scope.controller(count, { ns: b }).get()).toBe(2);
  return scope.close();
});

test("a tag chain [a, muse] finds the binding bound in muse", () => {
  const model = tag<string>({ label: "model" });
  const a = namespace();
  const muse = namespace({ tags: [model("claude")] });
  const getModel = operation({
    label: "getModel",
    depends: { model },
    run: ({ model }) => model,
  });

  const scope = createScope();
  expect(scope.run(getModel, { ns: [a, muse] })).toBe("claude");
  expect(scope.resolve(model.required, { ns: [a, muse] })).toBe("claude");
  expect(scope.resolve(model.optional, { ns: [a] })).toEqual({ present: false });

  let error: unknown;
  try {
    scope.run(getModel, { ns: [a] });
  } catch (cause) {
    error = cause;
  }

  expect(isError(error, "MissingTag")).toBe(true);
  return scope.close();
});

test("ambient createSession({ ns }) resolves in that ns; a per-call ns wins for one run", () => {
  const a = namespace();
  const b = namespace();
  const count = data({ label: "count", initial: 0, parse: asNumber });
  const { bump, read } = cellOps(count);
  const scope = createScope();
  const session = scope.createSession({ ns: a });

  expect(session.run(bump, { input: 5 })).toBe(5);
  expect(session.run(read)).toBe(5);
  expect(scope.resolve(count)).toBe(0);

  expect(session.run(read, { ns: b })).toBe(0);
  expect(session.run(read)).toBe(5);
  return scope.close();
});

test("a child's own default write shadows a parent's namespaced write (layers-first)", () => {
  const a = namespace();
  const b = namespace();
  const cell = data({ label: "cell", initial: 0, parse: asNumber });
  const scope = createScope();
  const parent = scope.createSession();

  parent.controller(cell, { ns: b }).set(99);
  const child = parent.createSession();
  child.controller(cell).set(7);

  expect(child.controller(cell, { ns: [a, b] }).get()).toBe(7);
  expect(parent.controller(cell, { ns: [a, b] }).get()).toBe(99);
  return scope.close();
});

test("tags and cells both use layers-first chain order", () => {
  const value = tag<number>({ label: "value" });
  const far = namespace({ tags: [value(99)] });
  const cell = data({ label: "cell", initial: 0, parse: asNumber });
  const scope = createScope();

  scope.controller(cell, { ns: far }).set(99);
  const child = scope.createSession({ tags: [value(7)] });
  child.controller(cell).set(7);

  expect(child.resolve(cell, { ns: far })).toBe(7);
  expect(child.resolve(value, { ns: far })).toBe(7);
  expect(child.resolve(value.all, { ns: far })).toEqual([7, 99]);
  return scope.close();
});

test("a child session inherits the parent's ambient ns; its own ns replaces it", () => {
  const model = tag<string>({ label: "model" });
  const muse = namespace({ tags: [model("claude")] });
  const other = namespace({ tags: [model("gpt")] });
  const getModel = operation({
    label: "getModel",
    depends: { model },
    run: ({ model }) => model,
  });

  const scope = createScope();
  const outer = scope.createSession({ ns: muse });
  const inner = outer.createSession();

  expect(inner.run(getModel)).toBe("claude");
  const own = outer.createSession({ ns: other });
  expect(own.run(getModel)).toBe("gpt");

  expect(inner.run(getModel)).toBe("claude");
  return scope.close();
});

test("a named write lands at (layer, first key) and never notifies a default watcher", () => {
  const a = namespace();
  const cell = data({ label: "cell", initial: 0, parse: asNumber });
  const scope = createScope();
  const defaultSeen: number[] = [];
  scope.controller(cell).watch((next) => defaultSeen.push(next));

  const ctl = scope.controller(cell, { ns: a });
  ctl.set(3);
  expect(scope.resolve(cell, { ns: a })).toBe(3);
  expect(scope.resolve(cell)).toBe(0);
  expect(defaultSeen).toEqual([]);

  const namedSeen: number[] = [];
  scope.controller(cell, { ns: a }).watch((next) => namedSeen.push(next));
  ctl.set(4);

  expect(namedSeen).toEqual([4]);
  expect(defaultSeen).toEqual([]);
  return scope.close();
});

test("a subflow .run({ input, ns }) writes its own bucket; without ns it inherits the run's", () => {
  const a = namespace();
  const b = namespace();
  const count = data({ label: "count", initial: 0, parse: asNumber });
  const bump = operation({
    label: "bump",
    input: asNumber,
    depends: { c: count.controller },
    run: ({ c }, ctx) => {
      c.set(ctx.input);
    },
  });
  const override = operation({
    label: "override",
    depends: { bump },
    run: ({ bump }) => {
      bump.run({ input: 9, ns: b });
    },
  });
  const inherit = operation({
    label: "inherit",
    depends: { bump },
    run: ({ bump }) => {
      bump.run({ input: 8 });
    },
  });

  const scope = createScope();
  scope.run(override, { ns: a });
  expect(scope.resolve(count, { ns: b })).toBe(9);
  expect(scope.resolve(count, { ns: a })).toBe(0);

  scope.run(inherit, { ns: a });
  expect(scope.resolve(count, { ns: a })).toBe(8);
  expect(scope.resolve(count)).toBe(0);
  return scope.close();
});

test("a tagged subflow inherits its named caller's namespace", async () => {
  const named = namespace();
  const marker = tag({ label: "marker", default: false });
  const cell = data({ label: "cell", initial: 0, parse: asNumber });
  const child = operation({
    label: "child",
    depends: { cell: cell.controller, marker },
    run: ({ cell, marker }) => {
      expect(marker).toBe(true);
      cell.set(cell.get() + 2);
      return cell.get();
    },
  });
  const parent = operation({
    label: "parent",
    depends: { child },
    run: ({ child }) => child.run({ tags: [marker(true)] }),
  });

  const scope = createScope();
  scope.controller(cell, { ns: named }).set(3);

  expect(await scope.run(parent, { ns: named })).toBe(5);
  expect(scope.resolve(cell, { ns: named })).toBe(3);
  expect(scope.resolve(cell)).toBe(0);
  await scope.close();
});

test("named calls keep the real layer lifecycle and extension registry", async () => {
  const readyValue = capsule({
    label: "readyValue",
    hooks: {
      start: async () => 42,
    },
  });
  const named = namespace();
  const cell = data({ label: "cell", initial: 0, parse: asNumber });
  const readExtension = operation({
    label: "readExtension",
    depends: { readyValue },
    run: ({ readyValue }) => readyValue,
  });
  const waitForAbort = operation({
    label: "waitForAbort",
    run: (_deps, ctx) =>
      new Promise<boolean>((resolve) => {
        ctx.signal.addEventListener("abort", async () => resolve(ctx.signal.aborted), {
          once: true,
        });
      }),
  });

  const scope = await createScope({ capsules: withCapsules([readyValue]) }).ready;

  expect(scope.run(readExtension, { ns: named })).toBe(42);
  const waiting = scope.run(waitForAbort, { ns: named });
  const closing = scope.close();

  expect(await waiting).toBe(true);
  await closing;
  expect(() => scope.controller(cell, { ns: named }).set(1)).toThrow("Disposed");
});

test("a tagged subflow in a named run uses session hooks", async () => {
  let sessions = 0;
  const spy = capsule({
    label: "spy",
    hooks: {
      session: async (event) => {
        sessions += 1;
        return event.next();
      },
    },
  });
  const marker = tag({ label: "marker", default: 0 });
  const child = operation({ label: "child", depends: { marker }, run: ({ marker }) => marker });
  const parent = operation({
    label: "parent",
    depends: { child },
    run: ({ child }) => child.run({ tags: [marker(1)] }),
  });

  const scope = createScope({ capsules: withCapsules([spy]) });
  await scope.ready;
  expect(await scope.run(parent, { ns: namespace() })).toBe(1);
  expect(sessions).toBe(1);
  await scope.close();
});

test("pass-through extensions preserve namespaces for writes and resolves", async () => {
  const pass = capsule({
    label: "pass",
    governance: true,
    hooks: {
      resolve: (event) => event.next(),
      write: (event) => event.next(),
    },
  });

  const named = namespace();
  const cell = data({ label: "cell", initial: 0, parse: asNumber });
  const scope = createScope({ capsules: withCapsules([pass]) });
  await scope.ready;

  const defaultSeen: number[] = [];
  scope.controller(cell).watch((next) => defaultSeen.push(next));
  scope.controller(cell, { ns: named }).set(4);

  expect(scope.resolve(cell, { ns: named })).toBe(4);
  expect(scope.resolve(cell)).toBe(0);
  expect(defaultSeen).toEqual([]);
  await scope.close();
});

test("a session-target resource builds once in each namespace and reuses its warm bucket", () => {
  const a = namespace();
  const b = namespace();
  let builds = 0;
  const client = resource({
    label: "client",
    target: "session",
    factory: () => ({ build: ++builds }),
  });

  const scope = createScope();
  const firstA = scope.resolve(client, { ns: a });
  const secondA = scope.resolve(client, { ns: a });
  const firstB = scope.resolve(client, { ns: b });

  expect(secondA).toBe(firstA);
  expect(firstB).not.toBe(firstA);
  expect(builds).toBe(2);
  return scope.close();
});

test("a resource chain reuses its fallback then switches to a nearer warm bucket", () => {
  const a = namespace();
  const b = namespace();
  let builds = 0;
  const client = resource({
    label: "client",
    target: "session",
    factory: () => ({ build: ++builds }),
  });

  const scope = createScope();
  const fromB = scope.resolve(client, { ns: b });
  const chained = scope.controller(client, { ns: [a, b] });

  expect(chained.resolve()).toBe(fromB);
  const fromA = scope.resolve(client, { ns: a });
  expect(chained.resolve()).toBe(fromA);

  expect(chained.get()).toBe(fromA);
  expect(builds).toBe(2);
  return scope.close();
});

test("a sync-failed named bucket is not filled by a sibling chain", () => {
  const tenant = tag<string>({ label: "tenant" });
  const a = namespace({ tags: [tenant("A")] });
  const b = namespace({ tags: [tenant("B")] });
  let fail = true;
  const client = resource({
    label: "c",
    target: "session",
    depends: { tenant },
    factory: ({ tenant }) => {
      if (tenant === "B" && fail) {
        fail = false;
        throw new Error("bad");
      }
      return tenant;
    },
  });

  const scope = createScope();
  expect(() => scope.resolve(client, { ns: b })).toThrow();

  expect(scope.resolve(client, { ns: [a, b] })).toBe("A");
  expect(scope.resolve(client, { ns: b })).toBe("B");
});

test("a named resource dependency reads a nearer default before a farther named entry", () => {
  const a = namespace();
  const b = namespace();
  const config = data({ label: "config", initial: 0, parse: asNumber });
  let builds = 0;
  const client = resource({
    label: "client",
    target: "session",
    depends: { config },
    factory: ({ config }) => ({ build: ++builds, config }),
  });

  const scope = createScope();
  scope.controller(config, { ns: b }).set(99);
  const child = scope.createSession();
  child.controller(config).set(7);

  const near = child.resolve(client, { ns: [a, b] });
  expect(near.config).toBe(7);
  const inherited = scope.createSession();
  const far = inherited.resolve(client, { ns: [a, b] });
  expect(far.config).toBe(99);

  inherited.release(config);
  expect(inherited.resolve(client, { ns: [a, b] })).toBe(far);

  child.release(config);
  const rebuiltNear = child.resolve(client, { ns: [a, b] });
  expect(rebuiltNear).not.toBe(near);
  expect(rebuiltNear.config).toBe(99);

  scope.release(config);
  expect(child.resolve(client, { ns: [a, b] })).not.toBe(rebuiltNear);
  expect(inherited.resolve(client, { ns: [a, b] })).not.toBe(far);
  expect(builds).toBe(5);
  return scope.close();
});

test("namespace clients share one scope-target pool", () => {
  const a = namespace();
  const b = namespace();
  let poolBuilds = 0;
  let clientBuilds = 0;
  const pool = resource({
    label: "pool",
    target: "scope",
    factory: () => ({ build: ++poolBuilds }),
  });
  const client = resource({
    label: "client",
    target: "session",
    depends: { pool },
    factory: ({ pool }) => ({ build: ++clientBuilds, pool }),
  });

  const scope = createScope();
  const clientA = scope.resolve(client, { ns: a });
  const clientB = scope.resolve(client, { ns: b });

  expect(clientA.pool).toBe(clientB.pool);
  expect(poolBuilds).toBe(1);
  expect(clientBuilds).toBe(2);
  return scope.close();
});

test("namespace resources share a root bucket across request sessions", async () => {
  const a = namespace();
  const b = namespace();
  let builds = 0;
  const db = resource({
    label: "db",
    target: "namespace",
    factory: () => ({ id: ++builds }),
  });

  const scope = createScope();
  const first = scope.createSession({ ns: a });
  const second = scope.createSession({ ns: a });
  const other = scope.createSession({ ns: b });

  expect(second.resolve(db)).toBe(first.resolve(db));
  expect(other.resolve(db)).not.toBe(first.resolve(db));
  expect(builds).toBe(2);
  await scope.close();
});

test("sessions without a namespace share one root default resource", async () => {
  let builds = 0;
  const db = resource({
    label: "db",
    target: "namespace",
    factory: () => ({ id: ++builds }),
  });

  const scope = createScope();
  const first = scope.createSession();
  const second = scope.createSession();

  expect(first.resolve(db)).toBe(second.resolve(db));
  expect(second.resolve(db)).toBe(scope.resolve(db));
  expect(builds).toBe(1);
  await scope.close();
});

test("namespace resource dependencies see tenant and root tags but not request tags", async () => {
  const tenant = tag<string>({ label: "tenant" });
  const region = tag<string>({ label: "region" });
  const a = namespace({ tags: [tenant("tenant-a")] });
  const db = resource({
    label: "db",
    target: "namespace",
    depends: { tenant, region },
    factory: ({ tenant, region }) => ({ tenant, region }),
  });

  const scope = createScope({ tags: [region("root"), tenant("root")] });
  const request = scope.createSession({ ns: a, tags: [tenant("session"), region("session")] });
  const readDb = operation({ label: "read-db", depends: { db }, run: ({ db }) => db });

  expect(await request.run(readDb, { tags: [tenant("call"), region("call")] })).toEqual({
    tenant: "tenant-a",
    region: "root",
  });

  expect(scope.resolve(db)).toEqual({ tenant: "root", region: "root" });
  await scope.close();
});

test("request transactions share their tenant database but not each other", async () => {
  const a = namespace();
  let databases = 0;
  let transactions = 0;
  const db = resource({
    label: "db",
    target: "namespace",
    factory: () => ({ id: ++databases }),
  });
  const tx = resource({
    label: "tx",
    target: "session",
    depends: { db },
    factory: ({ db }) => ({ id: ++transactions, db }),
  });

  const scope = createScope();
  const first = scope.createSession({ ns: a });
  const second = scope.createSession({ ns: a });
  const firstTx = first.resolve(tx);
  const secondTx = second.resolve(tx);

  expect(firstTx).not.toBe(secondTx);
  expect(firstTx.db).toBe(secondTx.db);
  expect(databases).toBe(1);
  expect(transactions).toBe(2);

  first.release(db);
  expect(first.resolve(tx)).not.toBe(firstTx);
  expect(second.resolve(tx)).not.toBe(secondTx);
  expect(databases).toBe(2);
  await scope.close();
});

test("release waits for a request borrowing a namespace resource and clears all buckets", async () => {
  const a = namespace();
  const b = namespace();
  const ended: string[] = [];
  let finish = (): void => undefined;
  const gate = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const db = resource({
    label: "db",
    target: "namespace",
    factory: (_deps, ctx) => {
      const value = { closed: false };
      ctx.defer(() => {
        value.closed = true;
        ended.push("closed");
      });
      return value;
    },
  });
  const hold = operation({
    label: "hold",
    depends: { db },
    run: async ({ db }) => {
      await gate;
      return db.closed;
    },
  });

  const scope = createScope();
  const first = scope.createSession({ ns: a });
  const second = scope.createSession({ ns: b });
  const aDb = first.resolve(db);
  const bDb = second.resolve(db);

  const running = first.run(hold);
  second.release(db);
  expect(aDb.closed).toBe(false);
  expect(ended).toEqual([]);

  finish();
  expect(await running).toBe(false);

  await scope.close({ graceful: true });
  expect(aDb.closed).toBe(true);
  expect(bDb.closed).toBe(true);
  expect(ended).toEqual(["closed", "closed"]);
});

test("closing the root waits for a request and cleans each namespace bucket once", async () => {
  const a = namespace();
  const b = namespace();
  const ended: string[] = [];
  let finish = (): void => undefined;
  const gate = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const db = resource({
    label: "db",
    target: "namespace",
    factory: (_deps, ctx) => {
      ctx.defer(() => {
        ended.push("closed");
      });
      return {};
    },
  });
  const hold = operation({
    label: "hold",
    depends: { db },
    run: async () => {
      await gate;
    },
  });

  const scope = createScope();
  const first = scope.createSession({ ns: a });
  const second = scope.createSession({ ns: b });

  const running = first.run(hold);
  second.resolve(db);
  const closing = scope.close({ graceful: true });
  expect(ended).toEqual([]);

  finish();
  await running;
  await closing;
  expect(ended).toEqual(["closed", "closed"]);
});

test("close waits for a named resource borrow and tears every bucket down once", async () => {
  const tenant = tag<string>({ label: "tenant" });
  const a = namespace({ tags: [tenant("A")] });
  const b = namespace({ tags: [tenant("B")] });
  const ended: string[] = [];
  let finish = (): void => undefined;
  const gate = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const client = resource({
    label: "client",
    target: "session",
    depends: { tenant },
    factory: ({ tenant }, ctx) => {
      const value = { closed: false };
      ctx.defer((end) => {
        value.closed = true;
        ended.push(`${tenant}:${end.status}`);
      });
      return value;
    },
  });
  let held = { closed: true };
  const hold = operation({
    label: "hold",
    depends: { client },
    run: async ({ client }) => {
      held = client;
      await gate;
    },
  });

  const scope = createScope();
  scope.resolve(client, { ns: b });

  const running = scope.run(hold, { ns: a });
  const closing = scope.close({ graceful: true });
  expect(held.closed).toBe(false);
  expect(ended).toEqual([]);

  finish();
  await running;
  const result = await closing;

  expect(result.status).toBe("success");
  expect(held.closed).toBe(true);
  expect(ended).toEqual(["A:success", "B:success"]);
});

test("a scope-target resource is namespace-blind and keeps default storage clean", () => {
  const tenant = tag<string>({ label: "tenant" });
  const named = namespace({ tags: [tenant("named")] });
  const shared = resource({
    label: "shared",
    target: "scope",
    depends: { tenant },
    factory: ({ tenant }) => tenant,
  });

  const scope = createScope({ tags: [tenant("default")] });
  expect(scope.resolve(shared, { ns: named })).toBe("default");
  expect(scope.resolve(shared)).toBe("default");
  return scope.close();
});

test("an ambient namespace cannot enter a scope-target resource build", () => {
  const tenant = tag<string>({ label: "tenant" });
  const named = namespace({ tags: [tenant("named")] });
  const shared = resource({
    label: "ambient-shared",
    target: "scope",
    depends: { tenant },
    factory: ({ tenant }) => tenant,
  });

  const scope = createScope({ ns: named, tags: [tenant("default")] });
  expect(scope.resolve(shared)).toBe("default");
  expect(scope.resolve(shared)).toBe("default");
  return scope.close();
});

test("namespace-blind scope builds keep tagged operation dependencies blind", async () => {
  const tenant = tag<string>({ label: "tenant" });
  const marker = tag({ label: "marker", default: false });
  const named = namespace({ tags: [tenant("named")] });
  const readTenant = operation({
    label: "readTenant",
    depends: { tenant, marker },
    run: ({ tenant, marker }) => (marker ? tenant : "missing-marker"),
  });
  const shared = resource({
    label: "tagged-ambient-shared",
    target: "scope",
    depends: { readTenant },
    factory: ({ readTenant }) => readTenant.run({ tags: [marker(true)] }),
  });

  const scope = createScope({ ns: named, tags: [tenant("default")] });
  expect(await scope.resolve(shared)).toBe("default");
  await scope.close();
});

test("invalid input rejects before dependencies build", () => {
  let builds = 0;
  const dep = resource({ label: "dep", factory: () => ++builds });
  const op = operation({
    label: "op",
    input: asNumber,
    depends: { dep },
    run: ({ dep }) => dep,
  });

  const scope = createScope();
  expect(() => scope.run(op, { rawInput: "bad" })).toThrow("DataValidationFailed");

  expect(builds).toBe(0);
  return scope.close();
});

test("a re-registered named watcher refreshes its comparison value", () => {
  const named = namespace();
  const cell = data({ label: "cell", initial: 0, parse: asNumber });
  const scope = createScope();
  const ctl = scope.controller(cell, { ns: named });

  const stop = ctl.watch(() => undefined);
  stop();
  ctl.set(2);

  const seen: [number, number][] = [];
  ctl.watch((next, prev) => seen.push([next, prev]));
  ctl.set(0);

  expect(seen).toEqual([[0, 2]]);
  return scope.close();
});

test("a namespace-blind watcher observes default storage, never ambient tenant storage", () => {
  const tenant = namespace();
  const other = namespace();
  const cell = data({ label: "cell", initial: 1, parse: asNumber });
  const seen: [number, number][] = [];
  const observer = resource({
    label: "observer",
    target: "scope",
    depends: { cell: cell.controller },
    factory: ({ cell }) => {
      cell.watch((next, prev) => seen.push([prev, next]));
      cell.set(0);
      return cell.get();
    },
  });

  const scope = createScope({ ns: tenant });
  scope.controller(cell).set(9);

  expect(scope.resolve(observer)).toBe(0);
  expect(seen).toEqual([[1, 0]]);
  expect(scope.resolve(cell)).toBe(9);
  expect(scope.resolve(cell, { ns: other })).toBe(0);
  return scope.close();
});

test.each(["head-first", "chain-first"] as const)(
  "watchers with one head and different chains compare independently: %s",
  (order) => {
    const a = namespace();
    const b = namespace();
    const cell = data({ label: "cell", initial: 0, parse: asNumber });
    const scope = createScope();
    scope.controller(cell, { ns: b }).set(2);

    const head = scope.controller(cell, { ns: a });
    const chain = scope.controller(cell, { ns: [a, b] });
    const headSeen: [number, number][] = [];
    const chainSeen: [number, number][] = [];
    const watchHead = () => head.watch((next, prev) => headSeen.push([next, prev]));
    const watchChain = () => chain.watch((next, prev) => chainSeen.push([next, prev]));

    if (order === "head-first") {
      watchHead();
      watchChain();
    } else {
      watchChain();
      watchHead();
    }

    head.set(1);
    expect(headSeen).toEqual([[1, 0]]);
    expect(chainSeen).toEqual([[1, 2]]);
    return scope.close().then(() => undefined);
  },
);

test("a named write compares only its namespace watcher among a thousand", async () => {
  let comparisons = 0;
  const cell = data({
    label: "indexed-cell",
    initial: 0,
    eq: (a, b) => {
      comparisons++;
      return a === b;
    },
  });
  const scope = createScope();
  const seen: number[] = [];
  const controllers = Array.from({ length: 1000 }, (_, index) => {
    const ctl = scope.controller(cell, { ns: namespace() });
    ctl.watch(() => seen.push(index));
    return ctl;
  });

  comparisons = 0;
  controllers[513].set(1);

  expect(comparisons).toBe(2);
  expect(seen).toEqual([513]);
  await scope.close();
});

test("a chain watcher sees its fallback key but not an unrelated key", async () => {
  const a = namespace();
  const b = namespace();
  const c = namespace();
  let comparisons = 0;
  const cell = data({
    label: "fallback-watch",
    initial: 0,
    eq: (left, right) => {
      comparisons++;
      return left === right;
    },
  });

  const scope = createScope();
  const seen: number[] = [];
  scope.controller(cell, { ns: [a, b] }).watch((next) => seen.push(next));
  scope.controller(cell, { ns: b }).set(1);

  comparisons = 0;
  scope.controller(cell, { ns: c }).set(2);

  expect(comparisons).toBe(1);
  expect(seen).toEqual([1]);
  await scope.close();
});

test("unsubscribing a chain watcher removes it from every named key", async () => {
  const a = namespace();
  const b = namespace();
  const cell = data({ label: "unsubscribe-chain", initial: 0 });
  const scope = createScope();
  const seen: number[] = [];
  const stop = scope.controller(cell, { ns: [a, b] }).watch((next) => seen.push(next));

  stop();
  scope.controller(cell, { ns: a }).set(1);
  scope.controller(cell, { ns: b }).set(2);

  expect(seen).toEqual([]);
  await scope.close();
});

test("a chained watcher compares against the full resolved namespace chain", () => {
  const a = namespace();
  const b = namespace();
  const cell = data({ label: "cell", initial: 0, parse: asNumber });
  const scope = createScope();
  scope.controller(cell, { ns: b }).set(2);

  const ctl = scope.controller(cell, { ns: [a, b] });
  const seen: [number, number][] = [];
  ctl.watch((next, prev) => seen.push([next, prev]));
  ctl.set(0);

  expect(seen).toEqual([[0, 2]]);
  return scope.close();
});

test("an empty namespace chain is rejected", () => {
  const cell = data({ label: "cell", initial: 0, parse: asNumber });
  const scope = createScope();
  expect(() => scope.controller(cell, { ns: [] }).set(8)).toThrow("InvalidDependency");
  expect(scope.resolve(cell)).toBe(0);
  return scope.close();
});

test("a non-namespace ns value is a loud error, not a silent key", () => {
  const cell = data({ label: "cell", initial: 0, parse: asNumber });
  const scope = createScope();

  let error: unknown;
  try {
    scope.resolve(cell, { ns: "tenant" as unknown as Ns });
  } catch (cause) {
    error = cause;
  }

  expect(isError(error, "InvalidDependency")).toBe(true);
  return scope.close();
});

test("a watcher that writes during notify does not rob a later watcher of its change", async () => {
  const a = namespace();
  const cell = data<number>({ label: "reentrant", initial: 0 });
  const scope = createScope();
  scope.controller(cell, { ns: a }).set(1);

  /** The second of two watchers on one bucket; the first re-writes on seeing 2. The round of
   * the first write ends before the round of the second starts (ADR 0152): `[1, 2]`, then
   * `[2, 0]`, so the last change it hears is the cell's value. */
  const seen2: [number, number][] = [];
  scope.controller(cell, { ns: a }).watch((next) => {
    if (next === 2) scope.controller(cell, { ns: a }).set(0);
  });
  scope.controller(cell, { ns: a }).watch((next, prev) => seen2.push([prev, next]));

  scope.controller(cell, { ns: a }).set(2);

  expect(seen2).toEqual([
    [1, 2],
    [2, 0],
  ]);
  await scope.close();
});

test("named and chained cell watches notify only when their resolved value changes", async () => {
  const a = namespace();
  const b = namespace();
  const cell = data({ initial: 0 });
  const scope = createScope();
  const named: [number, number][] = [];
  const chain: [number, number][] = [];
  scope.controller(cell, { ns: a }).watch((next, prev) => named.push([prev, next]));
  scope.controller(cell, { ns: [a, b] }).watch((next, prev) => chain.push([prev, next]));

  scope.controller(cell, { ns: b }).set(1);
  expect(named).toEqual([]);
  expect(chain).toEqual([[0, 1]]);

  scope.controller(cell, { ns: b }).set(2);
  expect(chain).toEqual([
    [0, 1],
    [1, 2],
  ]);

  scope.controller(cell, { ns: a }).set(3);
  expect(named).toEqual([[0, 3]]);
  expect(chain).toEqual([
    [0, 1],
    [1, 2],
    [2, 3],
  ]);

  scope.controller(cell).set(9);
  expect(named).toEqual([[0, 3]]);
  expect(chain).toEqual([
    [0, 1],
    [1, 2],
    [2, 3],
  ]);
  await scope.close();
});

test("a failed named resource retries without leaking to a sibling chain", async () => {
  const tenant = tag<string>({ label: "tenant" });
  const a = namespace({ tags: [tenant("A")] });
  const b = namespace({ tags: [tenant("B")] });
  let fail = true;
  const built: string[] = [];
  const client = resource({
    label: "client",
    target: "session",
    depends: { tenant },
    factory: ({ tenant }) => {
      built.push(tenant);
      if (tenant === "A" && fail) throw new Error("not ready");
      return tenant;
    },
  });

  const scope = createScope();
  expect(() => scope.resolve(client, { ns: a })).toThrow("not ready");
  expect(scope.resolve(client, { ns: [b, a] })).toBe("B");

  fail = false;
  expect(scope.resolve(client, { ns: a })).toBe("A");
  expect(scope.resolve(client, { ns: [b, a] })).toBe("B");
  expect(built).toEqual(["A", "B", "A"]);
  await scope.close();
});

test("named tag all keeps repeated bindings through a chain", async () => {
  const value = tag<number>({ label: "value" });
  const a = namespace({ tags: [value(1), value(1)] });
  const b = namespace({ tags: [value(2)] });
  const scope = createScope();

  expect(scope.resolve(value.all, { ns: a })).toEqual([1, 1]);
  expect(scope.resolve(value.all, { ns: [a, b] })).toEqual([1, 1, 2]);
  await scope.close();
});

test("ambient namespace survives child, tagged subflow, inline run, and imperative controllers", async () => {
  const tenant = tag<string>({ label: "tenant" });
  const marker = tag({ label: "marker", default: false });
  const a = namespace({ tags: [tenant("A")] });
  const b = namespace({ tags: [tenant("B")] });
  const cell = data({ initial: 0 });
  const client = resource({
    label: "client",
    target: "session",
    depends: { tenant },
    factory: ({ tenant }) => tenant,
  });
  const leaf = operation({
    label: "leaf",
    depends: { tenant, marker, cell },
    run: ({ tenant, marker, cell }) => ({ tenant, marker, cell }),
  });
  const parent = operation({
    label: "parent",
    depends: { leaf },
    run: ({ leaf }) => leaf.run({ tags: [marker(true)] }),
  });

  const scope = createScope();
  scope.controller(cell, { ns: a }).set(1);
  scope.controller(cell, { ns: b }).set(2);
  const session = scope.createSession({ ns: a });
  const child = session.createSession();

  expect(child.resolve(tenant)).toBe("A");
  expect(await child.run(parent)).toEqual({ tenant: "A", marker: true, cell: 1 });
  expect(
    child.run(operation({ label: "inline", depends: { tenant, cell }, run: ({ tenant, cell }) => [tenant, cell] })),
  ).toEqual(["A", 1]);

  expect(child.controller(cell).get()).toBe(1);
  expect(child.controller(client).resolve()).toBe("A");
  expect(child.resolve(client)).toBe("A");
  expect(child.resolve(client, { ns: b })).toBe("B");
  expect(child.controller(cell, { ns: b }).get()).toBe(2);
  expect(child.resolve(client)).toBe("A");
  expect(child.controller(cell).get()).toBe(1);

  expect(await child.run(parent)).toEqual({ tenant: "A", marker: true, cell: 1 });
  await scope.close();
});

test("tag.all skips other tags bound on the same layer", () => {
  const zone = tag<string>({ label: "zone" });
  const other = tag<string>({ label: "other" });
  const scope = createScope({ tags: [zone("a"), other("b"), zone("c")] });
  expect(scope.resolve(zone.all)).toEqual(["a", "c"]);
  return scope.close();
});

test("tag.all skips other tags bound on the same namespace", () => {
  const zone = tag<string>({ label: "zone" });
  const other = tag<string>({ label: "other" });
  const far = namespace({ tags: [zone("a"), other("b"), zone("c")] });
  const scope = createScope();

  expect(scope.resolve(zone.all, { ns: far })).toEqual(["a", "c"]);
  return scope.close();
});
