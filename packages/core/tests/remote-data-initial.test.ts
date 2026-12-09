/**
 * A reading root starts with the values it is given, as TanStack Query's `hydrate` (ADR 0184,
 * #106): a page puts the first data in its HTML, and the socket only brings the changes.
 */
import { memory } from "@tinkered/core/testing";
import { afterEach, expect, expectTypeOf, test } from "vite-plus/test";
import { z } from "zod";

import { createScope, data, operation, remoteData, transport } from "@/main";
import type { Data, Observe, Scope } from "@/main";

type Task = { project: string; id: string; title: string };

const Task = z.object({ project: z.string(), id: z.string(), title: z.string() });

const tasks = data({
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

const until = async (ok: () => boolean) => {
  for (let tries = 0; !ok(); tries++) {
    if (tries > 300) throw new Error("timed out");
    await new Promise((done) => setTimeout(done, 10));
  }
};

/** A server whose store has tasks in p1, p2 and p3, `me` "ann" and `team` "core". The stream of
 * each key in `held` waits for `release`. Each load's input goes to `asked`, each stream's key to
 * `seen`, and each client log line to `logs`. */
async function boot(...held: string[]) {
  const rows = [task("p1", "a"), task("p2", "b"), task("p3", "c"), task("p3", "d")];
  const asked: unknown[] = [];
  const seen: string[] = [];
  const logs: Observe.Log[] = [];
  let release = () => undefined as void;
  const gate = new Promise<void>((done) => (release = done));
  const guard = operation({
    label: "given.guard",
    input: transport.hook.start,
    run: async (_, { input }) => {
      seen.push(input.key);
      if (held.includes(input.key)) await gate;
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
    capsules: [
      board({ serve: true, load: { tasks: load }, onStart: [guard] }),
      memory.server({ services: [board] }),
    ],
  }).ready;
  closers.push(() => server.close());
  await server.run(name);

  const client = async (initial: Initial) => {
    const scope = await createScope({
      observe: { log: (entry) => void logs.push(entry) },
      capsules: [memory.client({ peer: server }), board({ read: memory.client, initial })],
    }).ready;
    closers.push(() => scope.close());
    return scope;
  };
  return { asked, seen, logs, release, client };
}

/** A reader kept in use until `stop`, with the state of its part. */
const watch = <T>(scope: Scope.Handle, read: Data.Read<T>) => {
  const reader = scope.resolve(read);
  const stop = reader.watch(() => undefined);
  const status = () => scope.resolve(board.status(read)).get()?.status;
  return { get: () => reader.get(), status, stop };
};

test("only a reading root takes initial: a serving root's config with it does not type-check", () => {
  type Served = { serve: true; initial: { me: string } };

  expectTypeOf<{ read: typeof memory.client; initial: { me: string } }>().toExtend<Config>();
  expectTypeOf<Served>().not.toExtend<Config>();
});

test("initial takes the value type of each plain key and the member type of each keyed key", () => {
  expectTypeOf<NonNullable<Initial["me"]>>().toEqualTypeOf<string>();
  expectTypeOf<NonNullable<Initial["tasks"]>[number]["members"]>().toEqualTypeOf<readonly Task[]>();
});

test("a given plain key has its value at ready, and its stream's first push sets the server's", async () => {
  const app = await boot("me");

  const tab = await app.client({ me: "from the page" });
  const atReady = tab.resolve(board.me).get();
  app.release();

  expect(atReady).toBe("from the page");
  await until(() => tab.resolve(board.me).get() === "ann");
});

test("a plain key that is not given still holds the start, beside one that is given", async () => {
  const app = await boot("me", "team");

  const started = app.client({ me: "from the page" });
  await until(() => app.seen.includes("team"));
  const early = await Promise.race([started.then(() => "ready"), Promise.resolve("waiting")]);
  app.release();

  expect(early).toBe("waiting");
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
  const before = app.asked.length;

  const reader = watch(tab, p1);

  expect(before).toBe(0);
  expect(reader.status()).toBe("ready");
  await until(() => reader.get()[0]?.title === "a");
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
  await until(() => reader.status() === "ready");
  expect(reader.get()).toEqual([task("p1", "a")]);
  reader.stop();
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
  await until(() => bad.status() === "ready");
  expect(bad.get()).toEqual([task("p1", "a")]);
  for (const read of [bad, before, after]) read.stop();
});

test("a given plain value that fails the parse is left out with one warn line, and holds the start", async () => {
  const app = await boot("me");

  const started = app.client(JSON.parse(`{"me": 5}`));
  await until(() => app.seen.includes("me"));
  const early = await Promise.race([started.then(() => "ready"), Promise.resolve("waiting")]);
  app.release();

  expect(early).toBe("waiting");
  expect((await started).resolve(board.me).get()).toBe("ann");
  expect(app.logs.filter((l) => l.level === 40)).toEqual([
    expect.objectContaining({ attributes: expect.objectContaining({ address: "me" }) }),
  ]);
});
