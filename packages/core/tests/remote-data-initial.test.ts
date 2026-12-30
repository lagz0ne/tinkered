/**
 * A reading root starts with the values it is given, as TanStack Query's `hydrate` (ADR 0184,
 * #106): a page puts the first data in its HTML, and the socket only brings the changes.
 */
import { memory } from "@tinkered/core/testing";
import { afterEach, expect, expectTypeOf, test } from "vitest";
import { z } from "zod";

import { withTrace, keyedData, withCapsules, capsule, createScope, data, operation, remoteData, withRemoteDataServer, transport } from "@/main";
import type { Data, Observe, Scope } from "@/main";

type Task = { project: string; id: string; title: string };

const Task = z.object({ project: z.string(), id: z.string(), title: z.string() });

const tasks = keyedData({
  label: "given.tasks",
  mode: "keyed",
  parse: Task,
  key: (t) => ({ project: t.project, id: t.id }),
});

const me = data({ label: "given.me", initial: "", parse: z.string() });

const team = data({ label: "given.team", initial: "", parse: z.string() });

const board = remoteData({ tasks, me, team });

const task = (project: string, id: string, title = id): Task => ({ project, id, title });

const p1 = board.tasks.where({ project: "p1" });

const byTitle = { order: "title", limit: 2 };

type Config = Parameters<typeof board>[0];

type Initial = NonNullable<Extract<Config, { read: unknown }>["initial"]>;

const closers: Array<() => unknown> = [];

afterEach(async () => {
  for (const close of closers.splice(0).reverse()) await close();
});

/** Resolves once `ok` holds for the reader's value: a watch of it, not a timer. */
const until = <T>(
  reader: { get(): T; watch(on: () => void): () => void },
  ok: (value: T) => boolean,
) =>
  new Promise<void>((done) => {
    const check = () => {
      if (!ok(reader.get())) return;
      stop();
      done();
    };
    const stop = reader.watch(check);
    check();
  });

/** A server whose store has tasks in p1, p2 and p3, `me` "ann" and `team` "core". The stream of
 * each key in `held` waits for `release`; `reached` settles when the first of them opens. Each
 * load's input goes to `asked`, and each client log line to `logs`. `passed` says whether a
 * client's start has gone past the board: capsules start in list order. */
async function boot(...held: string[]) {
  const rows = [task("p1", "a"), task("p2", "b"), task("p3", "c"), task("p3", "d")];
  const asked: unknown[] = [];
  const logs: Observe.Log[] = [];
  let release = () => undefined as void;
  const gate = new Promise<void>((done) => (release = done));
  let heard = () => undefined as void;
  const reached = new Promise<void>((done) => (heard = done));
  let past = false;
  const after = capsule({
    label: "given.after",
    hooks: {
      start: () => {
        past = true;
      },
    },
  });
  const guard = operation({
    label: "given.guard",
    input: transport.hook.start,
    run: async (_, { input }) => {
      if (!held.includes(input.key)) return;
      heard();
      await gate;
    },
  });
  const load = operation({
    label: "given.load",
    input: z.object({
      project: z.string(),
      id: z.string().optional(),
      order: z.enum(["title"]).optional(),
      limit: z.number().optional(),
    }),
    run: (_, { input }) => {
      asked.push(input);
      const found = rows.filter((t) => t.project === input.project && (input.id ?? t.id) === t.id);
      return found.slice(0, input.limit);
    },
  });
  const name = operation({
    label: "given.name",
    depends: { mine: me.controller, ours: team.controller },
    run: ({ mine, ours }) => {
      mine.set("ann");
      ours.set("core");
    },
  });

  const server = await createScope({
    capsules: withCapsules([
      board({ serve: withRemoteDataServer(), load: { tasks: load }, onStart: [guard] }),
      memory.server({ services: [board] }),
    ]),
  }).ready;
  closers.push(() => server.close());
  server.run(name);

  const client = async (initial: Initial) => {
    const scope = await createScope({
      observe: withTrace({ log: (entry) => void logs.push(entry) }),
      capsules: withCapsules([memory.client({ peer: server }), board({ read: memory.client, initial }), after]),
    }).ready;
    closers.push(() => scope.close());
    return scope;
  };
  return { asked, reached, logs, release, client, passed: () => past };
}

/** A reader kept in use until `stop`, with the state of its part. */
const watch = <T>(scope: Scope.Handle, read: Data.Read<T>) => {
  const reader = scope.resolve(read);
  const stop = reader.watch(() => undefined);
  const status = () => scope.resolve(board.status(read)).get()?.status;
  return { get: () => reader.get(), status, stop };
};

test("only a reading root takes initial: a serving root's config with it does not type-check", () => {
  type Served = { serve: ReturnType<typeof withRemoteDataServer>; initial: { me: string } };

  expectTypeOf<{ read: typeof memory.client; initial: { me: string } }>().toExtend<Config>();
  expectTypeOf<Served>().not.toExtend<Config>();
});

test("initial takes the value type of each plain key and the member type of each keyed key", () => {
  expectTypeOf<NonNullable<Initial["me"]>>().toEqualTypeOf<string>();
  expectTypeOf<NonNullable<Initial["tasks"]>[number]["members"]>().toEqualTypeOf<readonly Task[]>();
});

test("a given part is typed by the cell's key: a misspelled field does not type-check", () => {
  type Given = NonNullable<Initial["tasks"]>[number];
  type Misspelled = { read: "where"; part: { projct: string }; members: Task[] };

  expectTypeOf<{ read: "where"; part: { project: string }; members: Task[] }>().toExtend<Given>();
  expectTypeOf<Misspelled>().not.toExtend<Given>();
});

test("a given plain key has its value at ready, and its stream's first push sets the server's", async () => {
  const app = await boot("me");

  const tab = await app.client({ me: "from the page" });
  const atReady = tab.resolve(board.me).get();
  app.release();

  expect(atReady).toBe("from the page");
  await until(tab.resolve(board.me), (name) => name === "ann");
});

test("a plain key that is not given still holds the start, beside one that is given", async () => {
  const app = await boot("me", "team");

  const started = app.client({ me: "from the page" });
  await app.reached;
  const early = app.passed();
  app.release();

  expect(early).toBe(false);
  expect((await started).resolve(board.team).get()).toBe("core");
});

test("a given where, of and window part each hold their members at their first reader", async () => {
  const app = await boot();
  const tab = await app.client({
    tasks: [
      { read: "where", part: { project: "p1" }, members: [task("p1", "a", "page a")] },
      { read: "of", part: { project: "p2", id: "b" }, members: [task("p2", "b", "page b")] },
      {
        read: "where",
        part: { project: "p3" },
        window: byTitle,
        members: [task("p3", "d", "page d"), task("p3", "c", "page c")],
      },
    ],
  });

  const where = watch(tab, p1);
  const of = watch(tab, board.tasks.of({ project: "p2", id: "b" }));
  const window = watch(tab, board.tasks.where({ project: "p3" }, byTitle));

  expect(where.get()).toEqual([task("p1", "a", "page a")]);
  expect(of.get()).toEqual(task("p2", "b", "page b"));
  expect(window.get()).toEqual([task("p3", "d", "page d"), task("p3", "c", "page c")]);
  for (const read of [where, of, window]) read.stop();
});

test("a given part is ready at its first reader with no ask before it; then its stream asks", async () => {
  const app = await boot();
  const tab = await app.client({
    tasks: [{ read: "where", part: { project: "p1" }, members: [task("p1", "a", "page a")] }],
  });

  const reader = watch(tab, p1);
  const asked = app.asked.length;

  expect([reader.status(), asked]).toEqual(["ready", 0]);
  await until(tab.resolve(p1), (list) => list[0]?.title === "a");
  expect(reader.status()).toBe("ready");
  reader.stop();
});

test("a given part is ready once: after its last reader leaves, a new reader is pending", async () => {
  const app = await boot();
  const tab = await app.client({
    tasks: [{ read: "where", part: { project: "p1" }, members: [task("p1", "a", "page a")] }],
  });
  watch(tab, p1).stop();

  const reader = watch(tab, p1);

  expect(reader.status()).toBe("pending");
  await until(tab.resolve(board.status(p1)), (state) => state?.status === "ready");
  expect(reader.get()).toEqual([task("p1", "a")]);
  reader.stop();
});

test("a given part not yet read keeps its members when another part's last reader leaves", async () => {
  const app = await boot();
  const tab = await app.client({
    tasks: [
      { read: "where", part: { project: "p1" }, members: [task("p1", "a", "page a")] },
      { read: "of", part: { project: "p1", id: "a" }, members: [task("p1", "a", "page a")] },
    ],
  });
  watch(tab, p1).stop();

  const one = watch(tab, board.tasks.of({ project: "p1", id: "a" }));

  expect([one.status(), one.get()]).toEqual(["ready", task("p1", "a", "page a")]);
  one.stop();
});

test("a server answer that leaves a member out drops it, from a given part not yet read too", async () => {
  const app = await boot();
  const tab = await app.client({
    tasks: [
      { read: "where", part: { project: "p2" }, members: [task("p2", "x", "page x")] },
      { read: "of", part: { project: "p2", id: "x" }, members: [task("p2", "x", "page x")] },
    ],
  });
  const p2 = watch(tab, board.tasks.where({ project: "p2" }));
  await until(tab.resolve(board.tasks.where({ project: "p2" })), (list) => list[0]?.id === "b");

  const one = watch(tab, board.tasks.of({ project: "p2", id: "x" }));

  expect([one.status(), one.get()]).toEqual(["ready", undefined]);
  for (const read of [p2, one]) read.stop();
});

test("a given part that fails the parse is left out with one warn line; the parts beside it stay", async () => {
  const app = await boot();
  const page: Initial = JSON.parse(`{"tasks": [
    {"read": "where", "part": {"project": "p2"}, "members": [{"project": "p2", "id": "b", "title": "page b"}]},
    {"read": "where", "part": {"project": "p1"}, "members": [{"project": "p1"}]},
    {"read": "of", "part": {"project": "p3", "id": "c"}, "members": [{"project": "p3", "id": "c", "title": "page c"}]}
  ]}`);
  const tab = await app.client(page);

  const bad = watch(tab, p1);
  const before = watch(tab, board.tasks.where({ project: "p2" }));
  const after = watch(tab, board.tasks.of({ project: "p3", id: "c" }));

  expect(app.logs.filter((l) => l.level === 40)).toEqual([
    expect.objectContaining({ attributes: expect.objectContaining({ address: "tasks" }) }),
  ]);
  expect([bad.status(), bad.get()]).toEqual(["pending", []]);
  expect([before.get(), after.get()]).toEqual([
    [task("p2", "b", "page b")],
    task("p3", "c", "page c"),
  ]);
  await until(tab.resolve(board.status(p1)), (state) => state?.status === "ready");
  expect(bad.get()).toEqual([task("p1", "a")]);
  for (const read of [bad, before, after]) read.stop();
});

test("a given plain value that fails the parse is left out with one warn line, and holds the start", async () => {
  const app = await boot("me");

  const started = app.client(JSON.parse(`{"me": 5, "team": "from the page"}`));
  await app.reached;
  const early = app.passed();
  app.release();

  expect(early).toBe(false);
  expect((await started).resolve(board.me).get()).toBe("ann");
  expect(app.logs.filter((l) => l.level === 40)).toEqual([
    expect.objectContaining({ attributes: expect.objectContaining({ address: "me" }) }),
  ]);
});
