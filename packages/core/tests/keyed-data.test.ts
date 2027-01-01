import { preset } from "@tinkered/core/testing";
import { expect, expectTypeOf, test } from "vitest";

import {
  keyedData,
  batch,
  createScope,
  data,
  isError,
  operation,
  type Data,
  type Scope,
} from "@/index";

type Task = { project: string; id: string; title: string };

const asTask = (raw: unknown): Task => {
  const task = raw as Task;
  return { project: task.project, id: task.id, title: task.title };
};

const tasks = keyedData({
  label: "task.items",
  mode: "keyed",
  parse: asTask,
  key: (t) => ({ project: t.project, id: t.id }),
});

const task = (project: string, id: string, title = id): Task => ({ project, id, title });

/** A controller with two projects of two tasks each. */
const seeded = (): Scope.KeyedController<Task, { project: string; id: string }> => {
  const items = createScope().controller(tasks);
  items.set(task("p1", "a"));
  items.set(task("p1", "b"));
  items.set(task("p2", "c"));
  items.set(task("p2", "d"));

  return items;
};

type Flag = { id: string; n: number; state: string | number | boolean | null };

/** A keyed cell whose key holds a value of each kind in one field. */
const flags = keyedData({
  label: "flags",
  mode: "keyed",
  key: (row: Flag) => ({ id: row.id, state: row.state }),
});

/** The payload of the `InvalidKey` that `fn` raises; undefined when it raises none. */
const keyError = (fn: () => unknown): unknown => {
  try {
    fn();
  } catch (error) {
    if (!isError(error, "InvalidKey")) throw error;
    return error.payload;
  }
  return undefined;
};

test("a keyed cell starts empty and reads all members in the order they came", () => {
  const items = createScope().controller(tasks);
  const empty = items.get();

  items.set(task("p2", "c"));
  items.set(task("p1", "a"));
  items.set(task("p2", "c", "renamed"));

  expect(empty).toEqual([]);
  expect(items.get()).toEqual([task("p2", "c", "renamed"), task("p1", "a")]);
});

test("a keyed cell shows the key, schema and equality of one member as keyed (#112)", () => {
  const member = tasks.keyed;

  expect(member.parse).toBe(asTask);
  expect(member.key(task("p1", "a", "x"))).toEqual({ project: "p1", id: "a" });
  expect(member.eq(task("p1", "a"), task("p1", "a"))).toBe(false);
  expect(tasks.parse).not.toBe(asTask);
  expectTypeOf(member.key).returns.toEqualTypeOf<{ project: string; id: string }>();
  expectTypeOf(member.parse).toEqualTypeOf<Data.Parse<Task> | undefined>();
});

test("of reads one member and where reads the members of a part", () => {
  const items = seeded();

  const one = items.of({ project: "p1", id: "b" }).get();
  const part = items.where({ project: "p2" }).get();
  const none = items.of({ project: "p9", id: "b" }).get();

  expect(one).toEqual(task("p1", "b"));
  expect(part).toEqual([task("p2", "c"), task("p2", "d")]);
  expect(none).toBe(undefined);
});

test("where shares the empty result across missing parts even when the cell has members", () => {
  const items = createScope().controller(tasks);
  const empty = items.where({ project: "p1" }).get();

  items.set(task("p2", "a"));
  const missing = items.where({ project: "p3" }).get();

  expect(missing).toBe(empty);
});

test("only the held where reader skips a second scan for a missing key", () => {
  const rows = keyedData({ mode: "keyed", key: (row: { id: number }) => row });
  const items = createScope().controller(rows);
  let reads = 0;
  items.set({
    get id() {
      reads++;
      return 1;
    },
  });
  const held = items.where({ id: 2 });
  held.get();

  reads = 0;
  held.get();
  const repeated = reads;
  items.where({ id: 2 }).get();

  expect(repeated).toBe(0);
  expect(reads).toBeGreaterThan(0);
});

test("an empty where reader sees a match arrive and leave", () => {
  const items = seeded();
  const held = items.where({ project: "p3" });
  const seen: number[] = [];
  held.watch((list) => seen.push(list.length));

  items.set(task("p3", "e"));
  items.delete({ project: "p3", id: "e" });

  expect(seen).toEqual([1, 0]);
});

test("set replaces one member by its key, and delete removes one", () => {
  const items = seeded();

  items.set(task("p1", "a", "done"));
  items.delete({ project: "p2", id: "c" });
  items.delete({ project: "p2", id: "gone" });

  expect(items.get()).toEqual([task("p1", "a", "done"), task("p1", "b"), task("p2", "d")]);
});

test("a set and a preset run the member's parse", () => {
  const extra = { ...task("p1", "a"), extra: true } as Task;
  const items = createScope().controller(tasks);
  const seeded = createScope({ presets: [preset(tasks, [extra])] }).controller(tasks);

  items.set(extra);

  expect(items.get()).toEqual([task("p1", "a")]);
  expect(seeded.get()).toEqual([task("p1", "a")]);
});

test("a write wakes the watchers of its member and of its parts, and no other", () => {
  const items = seeded();
  const woke: string[] = [];
  const watch = (name: string, reader: { watch(fn: () => void): () => void }) =>
    reader.watch(() => woke.push(name));
  watch("all", items);
  watch("p1", items.where({ project: "p1" }));
  watch("p2", items.where({ project: "p2" }));
  watch("p1/a", items.of({ project: "p1", id: "a" }));
  watch("p1/b", items.of({ project: "p1", id: "b" }));
  watch("a", items.where({ id: "a" }));
  watch("p1&a", items.where({ id: "a", project: "p1" }));

  items.set(task("p1", "a", "done"));

  expect(woke.sort()).toEqual(["a", "all", "p1", "p1&a", "p1/a"]);
});

test("a reader's watcher gets the new and the old member", () => {
  const items = seeded();
  const seen: [Task | undefined, Task | undefined][] = [];
  items.of({ project: "p1", id: "a" }).watch((next, prev) => seen.push([next, prev]));

  items.set(task("p1", "a", "done"));
  items.delete({ project: "p1", id: "a" });

  expect(seen).toEqual([
    [task("p1", "a", "done"), task("p1", "a")],
    [undefined, task("p1", "a", "done")],
  ]);
});

test("a delete of a key that is not there wakes no one", () => {
  const items = seeded();
  let woke = 0;
  items.watch(() => woke++);

  items.delete({ project: "p1", id: "gone" });

  expect(woke).toBe(0);
});

test("a stop called twice leaves the other watchers of the part", () => {
  const items = seeded();
  const part = items.where({ project: "p1" });
  const woke: string[] = [];
  const stop = part.watch(() => woke.push("first"));
  part.watch(() => woke.push("second"));
  part.watch(() => woke.push("third"));

  stop();
  stop();
  items.set(task("p1", "z"));

  expect(woke).toEqual(["second", "third"]);
});

test("the last watcher of one part leaving keeps the watchers of another", () => {
  const items = seeded();
  let woke = 0;
  const stop = items.where({ project: "p1" }).watch(() => undefined);
  items.where({ project: "p2" }).watch(() => woke++);

  stop();
  items.set(task("p2", "z"));

  expect(woke).toBe(1);
});

test("a watcher that writes during a write leaves each reader on the last value", () => {
  const items = seeded();
  items.watch((next) => {
    if (next.length === 5 && !next.some((t) => t.title === "chained")) {
      items.set(task("p2", "c", "chained"));
    }
  });
  const seen: string[] = [];
  items.where({ project: "p1" }).watch((next) => seen.push(next.map((t) => t.title).join()));
  items.where({ project: "p2" }).watch((next) => seen.push(next.map((t) => t.title).join()));
  items.of({ project: "p1", id: "a" }).watch(() => seen.push("a"));

  items.set(task("p1", "z"));

  expect(seen.toSorted((x, y) => x.localeCompare(y))).toEqual(["a,b,z", "chained,d"]);
});

test("a reader that stopped watching is not woken", () => {
  const items = seeded();
  let woke = 0;
  const stop = items.where({ project: "p1" }).watch(() => woke++);

  stop();
  stop();
  items.set(task("p1", "z"));

  expect(woke).toBe(0);
});

test("a write of a member equal by eq wakes no one", () => {
  const items = createScope().controller(
    keyedData({
      label: "titles",
      mode: "keyed",
      key: (t: Task) => t.id,
      eq: (a, b) => a.title === b.title,
    }),
  );
  items.set(task("p1", "a"));
  let woke = 0;
  items.watch(() => woke++);

  items.set(task("p2", "a"));

  expect(woke).toBe(0);
});

test("two keys with the same fields in another order name one member", () => {
  const items = createScope().controller(
    keyedData({
      label: "order",
      mode: "keyed",
      key: (t: Task) =>
        t.id === "a" ? { id: t.id, project: t.project } : { project: t.project, id: t.id },
    }),
  );

  items.set(task("p1", "a"));
  items.set(task("p1", "a", "one"));

  expect(items.get()).toEqual([task("p1", "a", "one")]);
});

test("a key with a number that is not finite raises InvalidKey", () => {
  const items = createScope().controller(
    keyedData({ mode: "keyed", key: (row: { n: number }) => ({ n: row.n }) }),
  );

  let thrown: unknown;
  try {
    items.set({ n: Number.NaN });
  } catch (error) {
    thrown = error;
  }

  if (!isError(thrown, "InvalidKey")) throw thrown;
  expect(thrown.payload).toEqual({ label: "anon", field: "n" });
});

test("a number and a string with the same text are two keys", () => {
  const ids = keyedData({ mode: "keyed", key: (row: { id: number | string }) => ({ id: row.id }) });
  const items = createScope({ presets: [preset(ids, [{ id: 1 }])] }).controller(ids);

  items.set({ id: "1" });

  expect(items.get()).toEqual([{ id: 1 }, { id: "1" }]);
});

test("true, false, null, 0 and 1 are each their own key, apart from their text (#129)", () => {
  const items = createScope().controller(flags);
  const states: Flag["state"][] = [true, "true", false, 0, null, "null", 1, "1"];

  states.forEach((state, n) => items.set({ id: "x", n, state }));
  const parts = states.map((state) =>
    items
      .where({ state })
      .get()
      .map((row) => row.n),
  );
  const ones = states.map((state) => items.of({ id: "x", state }).get()?.n);

  expect(items.get()).toHaveLength(8);
  expect(parts).toEqual([[0], [1], [2], [3], [4], [5], [6], [7]]);
  expect(ones).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
});

test("undefined in a field of a key or a part raises InvalidKey with the field (#129)", () => {
  const items = createScope().controller(flags);
  items.set({ id: "a", n: 0, state: "on" });
  const loose = { id: "a", state: undefined } as never;

  const payloads = [
    () => items.set({ id: "b", n: 1, state: undefined } as never),
    () => items.of(loose),
    () => items.delete(loose),
    () => items.where({ state: undefined }),
    () => items.where({ id: "a" }, { order: undefined } as never),
  ].map(keyError);

  expect(payloads).toEqual([
    { label: "flags", field: "state" },
    { label: "flags", field: "state" },
    { label: "flags", field: "state" },
    { label: "flags", field: "state" },
    { label: "flags", field: "order" },
  ]);
  expect(items.get()).toEqual([{ id: "a", n: 0, state: "on" }]);
});

test("a key that is no string and no object raises InvalidKey with no field (#129)", () => {
  const items = createScope().controller(flags);

  const payloads = [true, 1, null, undefined].map((key) => keyError(() => items.of(key as never)));

  expect(payloads).toEqual([
    { label: "flags", field: "" },
    { label: "flags", field: "" },
    { label: "flags", field: "" },
    { label: "flags", field: "" },
  ]);
});

test("where with a null field reads only the members whose key holds null (#129)", () => {
  type Owned = { id: string; owner?: string | null };
  const owned = keyedData({
    label: "owned",
    mode: "keyed",
    key: (row: Owned): { id: string } | { id: string; owner: string | null } =>
      row.owner === undefined ? { id: row.id } : { id: row.id, owner: row.owner },
  });
  const items = createScope().controller(owned);
  items.set({ id: "free", owner: null });
  items.set({ id: "none" });
  items.set({ id: "text", owner: "null" });

  const free = items.where({ owner: null }).get();

  expect(free).toEqual([{ id: "free", owner: null }]);
});

test("a string key reads one member", () => {
  const items = createScope().controller(
    keyedData({ label: "names", mode: "keyed", key: (row: { name: string }) => row.name }),
  );
  items.set({ name: "x" });

  expect(items.of("y").get()).toBeUndefined();
  expect(items.of("x").get()).toEqual({ name: "x" });
});

test("an op reads one member through the controller", () => {
  const items = createScope();
  items.controller(tasks).set(task("p1", "a"));
  const read = operation({
    label: "task.read",
    depends: { items: tasks.controller },
    run: ({ items: ctl }, ctx: { input: { project: string; id: string } }) =>
      ctl.of(ctx.input).get(),
  });

  const found = items.run(read, { input: { project: "p1", id: "a" } });

  expect(found).toEqual(task("p1", "a"));
});

test("a session's write stays in the session, as with a single cell", async () => {
  const root = createScope();
  root.controller(tasks).set(task("p1", "a"));
  const session = root.createSession();
  let woke = 0;
  root
    .controller(tasks)
    .where({ project: "p1" })
    .watch(() => woke++);

  session.controller(tasks).set(task("p1", "b"));

  expect(session.controller(tasks).where({ project: "p1" }).get()).toHaveLength(2);
  expect(root.controller(tasks).get()).toEqual([task("p1", "a")]);
  expect(woke).toBe(0);
  await session.close();
});

test("a preset seeds the members", () => {
  const scope = createScope({ presets: [preset(tasks, [task("p1", "a")])] });

  const found = scope.controller(tasks).of({ project: "p1", id: "a" }).get();

  expect(found).toEqual(task("p1", "a"));
});

test("the types refuse no key, an initial, and a part field not in the key", () => {
  const ok = () => data({ initial: 0 });
  // @ts-expect-error a keyed cell needs a key
  const noKey = () => keyedData({ parse: asTask });
  const withInitial = () =>
    // @ts-expect-error a keyed cell starts empty
    keyedData({ mode: "keyed", key: (t: Task) => t.id, initial: [] });
  const where = (items: Scope.KeyedController<Task, { project: string; id: string }>) =>
    // @ts-expect-error title is not a field of the key
    items.where({ title: "x" });

  expectTypeOf(ok).returns.toEqualTypeOf<ReturnType<typeof data<number>>>();
  expectTypeOf(noKey).toBeFunction();
  expectTypeOf(withInitial).toBeFunction();
  expectTypeOf(where).toBeFunction();
});

test("a read on the cell names the part, and a part in use keeps one reader", () => {
  const items = seeded();
  const read = tasks.where({ project: "p1" });
  const before = items.where({ project: "p1" });
  const stop = before.watch(() => undefined);

  const during = items.where({ project: "p1" });
  stop();
  const after = items.where({ project: "p1" });

  expect([read.cell, read.read, read.part]).toEqual([tasks, "where", { project: "p1" }]);
  expect(during).toBe(before);
  expect(after).not.toBe(before);
});

test("an of and a where of one full key are two readers", () => {
  const items = seeded();
  const key = { project: "p1", id: "a" };
  items.of(key).watch(() => undefined);

  const part = items.where(key);
  part.watch(() => undefined);

  expect(part.get()).toEqual([task("p1", "a")]);
  expect(items.of(key).get()).toEqual(task("p1", "a"));
});

test("a keyed watch refused on a closed scope leaves its part not in use", async () => {
  const scope = createScope();
  const items = scope.controller(tasks);
  await scope.close();
  const refused = items.where({ project: "p1" });

  let thrown: unknown;
  try {
    refused.watch(() => undefined);
  } catch (error) {
    thrown = error;
  }
  const again = items.where({ project: "p1" });

  if (!isError(thrown, "Disposed")) throw thrown;
  expect(again).not.toBe(refused);
});

test("a keyed watch on a closed scope raises Disposed while another part is in use", async () => {
  const scope = createScope();
  const items = scope.controller(tasks);
  items.where({ project: "p1" }).watch(() => undefined);
  await scope.close();

  let thrown: unknown;
  try {
    items.of({ project: "p2", id: "c" }).watch(() => undefined);
  } catch (error) {
    thrown = error;
  }

  if (!isError(thrown, "Disposed")) throw thrown;
});

test("a read inside batch sees each member written before it: get, of and where", () => {
  const items = seeded();
  let seen: unknown[] = [];

  batch(() => {
    items.set(task("p1", "a", "renamed"));
    items.delete({ project: "p2", id: "c" });
    items.set(task("p3", "e"));
    seen = [
      items.get().length,
      items.of({ project: "p1", id: "a" }).get(),
      items.where({ project: "p2" }).get(),
      items.where({ project: "p3" }).get(),
    ];
  });

  expect(seen).toEqual([4, task("p1", "a", "renamed"), [task("p2", "d")], [task("p3", "e")]]);
});

test("in batch, a keyed cell's watcher and an `of` watcher each hear once, with the last member", () => {
  const items = seeded();
  const whole: [number, number][] = [];
  const one: [unknown, unknown][] = [];
  items.watch((next, prev) => whole.push([prev.length, next.length]));
  items.of({ project: "p1", id: "a" }).watch((next, prev) => one.push([prev, next]));

  batch(() => {
    items.set(task("p1", "a", "first"));
    items.set(task("p3", "e"));
    items.set(task("p1", "a", "last"));
  });

  expect(whole).toEqual([[4, 5]]);
  expect(one).toEqual([[task("p1", "a"), task("p1", "a", "last")]]);
});

test("in batch, each part's watcher hears once, with its own members", () => {
  const items = seeded();
  const heard: string[] = [];
  for (const project of ["p1", "p2", "p3"]) {
    items
      .where({ project })
      .watch((next) => heard.push(`${project}: ${next.map((t) => t.id).join()}`));
  }

  batch(() => {
    items.set(task("p2", "e"));
    items.set(task("p1", "f"));
    items.delete({ project: "p2", id: "c" });
  });

  expect(heard).toEqual(["p1: a,b,f", "p2: d,e"]);
});
