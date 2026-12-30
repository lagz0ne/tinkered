import { expect, test } from "vitest";

import {
  keyedResource,
  keyedData,
  batch,
  createScope,
  data,
  isError,
  namespace,
  operation,
  resource,
} from "@/main";

/** The error `fn` raised, so a test reads it the way a caller does. */
const caught = (fn: () => unknown): unknown => {
  try {
    fn();
  } catch (error) {
    return error;
  }
  return undefined;
};

test("a watcher that writes: a later watcher hears the writes in the order they were made", () => {
  const cell = data({ label: "rounds.order", initial: 0 });
  const count = createScope().controller(cell);
  const heard: [number, number][] = [];
  count.watch((next) => {
    if (next === 1) count.set(2);
  });
  count.watch((next, prev) => heard.push([prev, next]));

  count.set(1);

  expect(heard).toEqual([
    [0, 1],
    [1, 2],
  ]);
  expect(count.get()).toBe(2);
});

test("a write in a round keeps its value at once", () => {
  const cell = data({ label: "rounds.value", initial: 0 });
  const count = createScope().controller(cell);
  let read = -1;
  count.watch((next) => {
    if (next !== 1) return;
    count.set(2);
    read = count.get();
  });

  count.set(1);

  expect(read).toBe(2);
});

test("a watcher that corrects a value stops by itself", () => {
  const cell = data({ label: "rounds.clamp", initial: 0 });
  const count = createScope().controller(cell);
  let calls = 0;
  count.watch((next) => {
    calls++;
    if (next > 10) count.set(10);
  });

  count.set(99);

  expect(calls).toBe(2);
  expect(count.get()).toBe(10);
});

test("a watcher that writes its own cell without end raises UpdateDepth with the cells", () => {
  const cell = data({ label: "rounds.self", initial: 0 });
  const count = createScope().controller(cell);
  let calls = 0;
  count.watch((next) => {
    calls++;
    count.set(next + 1);
  });

  const error = caught(() => count.set(1));

  if (!isError(error, "UpdateDepth")) throw error;
  expect(error.payload.depth).toBe(101);
  expect(error.payload.cells.at(-1)).toBe("rounds.self");
  expect(calls).toBe(101);
});

test("two cells that write each other raise UpdateDepth, and the error names both", () => {
  const left = data({ label: "rounds.left", initial: 0 });
  const right = data({ label: "rounds.right", initial: 0 });
  const scope = createScope();
  const a = scope.controller(left);
  const b = scope.controller(right);
  a.watch((next) => b.set(next + 1));
  b.watch((next) => a.set(next + 1));

  const error = caught(() => a.set(1));

  if (!isError(error, "UpdateDepth")) throw error;
  expect(new Set(error.payload.cells)).toEqual(new Set(["rounds.left", "rounds.right"]));
});

test("the write after an UpdateDepth runs a new chain", () => {
  const cell = data({ label: "rounds.again", initial: 0 });
  const count = createScope().controller(cell);
  let loop = true;
  const heard: number[] = [];
  count.watch((next) => {
    heard.push(next);
    if (loop) count.set(next + 1);
  });
  caught(() => count.set(1));
  loop = false;
  heard.length = 0;

  count.set(1000);

  expect(heard).toEqual([1000]);
});

test("one watcher that writes many cells is one write deep, not a chain", () => {
  const first = data({ label: "rounds.fan", initial: 0 });
  const cells = Array.from({ length: 500 }, (_, at) =>
    data({ label: `rounds.fan.${at}`, initial: 0 }),
  );
  const scope = createScope();
  let told = 0;
  for (const each of cells) scope.controller(each).watch(() => told++);
  scope.controller(first).watch((next) => {
    for (const each of cells) scope.controller(each).set(next);
  });

  scope.controller(first).set(1);

  expect(told).toBe(500);
});

test("a chain 100 writes deep ends without an error", () => {
  const cell = data({ label: "rounds.limit", initial: 0 });
  const count = createScope().controller(cell);
  count.watch((next) => {
    if (next < 101) count.set(next + 1);
  });

  count.set(1);

  expect(count.get()).toBe(101);
});

test("a namespaced write in a round waits for the round too", () => {
  const ns = namespace();
  const cell = data({ label: "rounds.ns", initial: 0 });
  const scope = createScope();
  const count = scope.controller(cell, { ns });
  const heard: [number, number][] = [];
  count.watch((next) => {
    if (next === 1) count.set(2);
  });
  count.watch((next, prev) => heard.push([prev, next]));

  count.set(1);

  expect(heard).toEqual([
    [0, 1],
    [1, 2],
  ]);
});

test("a release in a round waits for the round too", () => {
  const cell = data({ label: "rounds.release", initial: 0 });
  const scope = createScope();
  const count = scope.controller(cell);
  const heard: [number, number][] = [];
  count.watch((next) => {
    if (next === 1) scope.release(cell);
  });
  count.watch((next, prev) => heard.push([prev, next]));

  count.set(1);

  expect(heard).toEqual([
    [0, 1],
    [1, 0],
  ]);
});

test("a keyed part's watcher that writes: the other part hears each write in order", () => {
  type Task = { project: string; id: string; title: string };
  const tasks = keyedData({
    label: "rounds.tasks",
    mode: "keyed",
    key: (task: Task) => ({ project: task.project, id: task.id }),
  });
  const items = createScope().controller(tasks);
  const heard: string[] = [];
  items.where({ project: "a" }).watch((next) => {
    if (next.length === 1) items.set({ project: "a", id: "2", title: "second" });
  });
  items.where({ project: "a" }).watch((next) => heard.push(next.map((t) => t.title).join()));

  items.set({ project: "a", id: "1", title: "first" });

  expect(heard).toEqual(["first", "first,second"]);
});

test("a keyed resource's watcher that writes a source: a later watcher hears the values in order", () => {
  const cell = data({ label: "rounds.source", initial: 0 });
  const double = keyedResource({
    label: "rounds.double",
    config: {},
    depends: { cell },
    factory: ({ cell }) => cell * 2,
  });
  const scope = createScope();
  const reader = scope.resolve(double);
  const heard: [unknown, unknown][] = [];
  reader.watch((next) => {
    if (next === 2) scope.controller(cell).set(2);
  });
  reader.watch((next, prev) => heard.push([prev, next]));

  scope.controller(cell).set(1);

  expect(heard).toEqual([
    [0, 2],
    [2, 4],
  ]);
});

test("a keyed resource whose factory writes a cell is a fault named WriteInRead, after one compute", () => {
  const rows = data({ label: "rounds.rows", initial: 0 });
  let computes = 0;
  const bump = operation({
    label: "rounds.bump",
    depends: { rows: rows.controller },
    run: ({ rows }) => rows.set(rows.get() + 1),
  });
  const loop = keyedResource({
    label: "rounds.loop",
    config: {},
    depends: { rows, bump },
    factory: ({ rows, bump }) => {
      computes++;
      bump.run();
      return rows;
    },
  });
  const scope = createScope();

  const error = caught(() => scope.resolve(loop).get());

  if (!isError(error, "WriteInRead")) throw error;
  expect(error.payload).toEqual({ resource: "rounds.loop", cell: "rounds.rows" });
  expect(computes).toBe(1);
  expect(scope.controller(rows).get()).toBe(0);
});

test("a keyed resource whose factory writes a cell it does not read is a fault too", () => {
  const rows = data({ label: "rounds.read", initial: 0 });
  const log = data({ label: "rounds.log", initial: 0 });
  const note = operation({
    label: "rounds.note",
    depends: { log: log.controller },
    run: ({ log }) => log.set(log.get() + 1),
  });
  const noisy = keyedResource({
    label: "rounds.noisy",
    config: {},
    depends: { rows, note },
    factory: ({ rows, note }) => {
      note.run();
      return rows;
    },
  });

  const error = caught(() => createScope().resolve(noisy).get());

  if (!isError(error, "WriteInRead")) throw error;
  expect(error.payload.cell).toBe("rounds.log");
});

test("a write after a keyed resource's compute is a plain write again", () => {
  const rows = data({ label: "rounds.after", initial: 1 });
  const twice = keyedResource({
    label: "rounds.twice",
    config: {},
    depends: { rows },
    factory: ({ rows }) => rows * 2,
  });
  const scope = createScope();

  expect(scope.resolve(twice).get()).toBe(2);
  scope.controller(rows).set(5);

  expect(scope.resolve(twice).get()).toBe(10);
});

test("a keyed resource that reads another keyed resource computes inside the outer one, and neither writes", () => {
  const rows = data({ label: "rounds.inner", initial: 1 });
  const inner = keyedResource({
    label: "rounds.inner.twice",
    config: {},
    depends: { rows },
    factory: ({ rows }) => rows * 2,
  });
  const outer = keyedResource({
    label: "rounds.outer",
    config: {},
    depends: { inner },
    factory: ({ inner }) => inner.get() + 1,
  });
  const scope = createScope();

  expect(scope.resolve(outer).get()).toBe(3);
  scope.controller(rows).set(2);

  expect(scope.resolve(outer).get()).toBe(5);
});

test("a keyed resource that waits for a build tells its watchers in a round when the build settles", async () => {
  const cell = data({ label: "rounds.park.cell", initial: 0 });
  const slow = resource({
    label: "rounds.slow",
    factory: async () => {
      await Promise.resolve();
      return 7;
    },
  });
  const parked = keyedResource({
    label: "rounds.parked",
    config: {},
    depends: { slow, cell },
    factory: ({ slow, cell }) => slow + cell,
  });
  const scope = createScope();
  const reader = scope.resolve(parked);
  const heard: [unknown, unknown][] = [];
  reader.watch((next) => {
    if (next === 7) scope.controller(cell).set(1);
  });
  reader.watch((next, prev) => heard.push([prev, next]));

  await scope.resolve(slow);
  await Promise.resolve();
  await Promise.resolve();

  expect(heard).toEqual([
    [undefined, 7],
    [7, 8],
  ]);
  await scope.close();
});

test("a watcher that writes and then throws: the write's watchers are told, the writer gets the error", () => {
  const first = data({ label: "rounds.throw.first", initial: 0 });
  const second = data({ label: "rounds.throw.second", initial: 0 });
  const scope = createScope();
  const heard: number[] = [];
  scope.controller(second).watch((next) => heard.push(next));
  scope.controller(first).watch((next) => {
    scope.controller(second).set(next);
    throw new Error("watcher failed");
  });

  const error = caught(() => scope.controller(first).set(1));

  expect(error).toEqual(new Error("watcher failed"));
  expect(heard).toEqual([1]);
});

test("the first of two watcher errors goes to the writer", () => {
  const first = data({ label: "rounds.errors.first", initial: 0 });
  const second = data({ label: "rounds.errors.second", initial: 0 });
  const scope = createScope();
  scope.controller(second).watch(() => {
    throw new Error("second failed");
  });
  scope.controller(first).watch((next) => {
    scope.controller(second).set(next);
    throw new Error("first failed");
  });

  const error = caught(() => scope.controller(first).set(1));

  expect(error).toEqual(new Error("first failed"));
});

test("a namespaced watcher that writes and then throws: the write's watchers are told, the writer gets the error", () => {
  const ns = namespace();
  const first = data({ label: "rounds.ns.throw.first", initial: 0 });
  const second = data({ label: "rounds.ns.throw.second", initial: 0 });
  const scope = createScope();
  const heard: number[] = [];
  scope.controller(second, { ns }).watch((next) => heard.push(next));
  scope.controller(first, { ns }).watch((next) => {
    scope.controller(second, { ns }).set(next);
    throw new Error("ns watcher failed");
  });

  const error = caught(() => scope.controller(first, { ns }).set(1));

  expect(error).toEqual(new Error("ns watcher failed"));
  expect(heard).toEqual([1]);
});

test("after a watcher throws, the next write tells its watchers at once", () => {
  const ns = namespace();
  const plain = data({ label: "rounds.after.plain", initial: 0 });
  const named = data({ label: "rounds.after.named", initial: 0 });
  const scope = createScope();
  const heard: string[] = [];
  let fail = true;
  for (const [label, control] of [
    ["plain", scope.controller(plain)],
    ["named", scope.controller(named, { ns })],
  ] as const) {
    control.watch((next) => {
      heard.push(`${label} ${next}`);
      if (fail) throw new Error(label);
    });
  }

  const errors = [
    caught(() => scope.controller(plain).set(1)),
    caught(() => scope.controller(named, { ns }).set(1)),
  ];
  fail = false;
  scope.controller(plain).set(2);
  scope.controller(named, { ns }).set(2);

  expect(errors).toEqual([new Error("plain"), new Error("named")]);
  expect(heard).toEqual(["plain 1", "named 1", "plain 2", "named 2"]);
});

test("a watcher that throws inside a waiting round: the rounds after it still run", () => {
  const first = data({ label: "rounds.wait.first", initial: 0 });
  const second = data({ label: "rounds.wait.second", initial: 0 });
  const third = data({ label: "rounds.wait.third", initial: 0 });
  const scope = createScope();
  const heard: string[] = [];
  scope.controller(second).watch((next) => {
    heard.push(`second ${next}`);
    throw new Error("second failed");
  });
  scope.controller(third).watch((next) => heard.push(`third ${next}`));
  scope.controller(first).watch((next) => {
    scope.controller(second).set(next);
    scope.controller(third).set(next);
  });

  const error = caught(() => scope.controller(first).set(1));

  expect(error).toEqual(new Error("second failed"));
  expect(heard).toEqual(["second 1", "third 1"]);
});

test("batch runs its work before it returns and gives nothing back", () => {
  const cell = data({ label: "batch.runs", initial: 0 });
  const count = createScope().controller(cell);
  const work = () => {
    count.set(1);
    return 7;
  };

  const given = batch(work);

  expect(given).toBeUndefined();
  expect(count.get()).toBe(1);
});

test("a read inside batch sees each write made before it", () => {
  const cell = data({ label: "batch.read", initial: 0 });
  const count = createScope().controller(cell);
  const reads: number[] = [];

  batch(() => {
    count.set(1);
    reads.push(count.get());
    count.set(2);
    reads.push(count.get());
  });

  expect(reads).toEqual([1, 2]);
});

test("no watcher hears a write in batch until its work ends, and each hears before batch returns", () => {
  const cell = data({ label: "batch.wait", initial: 0 });
  const count = createScope().controller(cell);
  const heard: number[] = [];
  count.watch((next) => heard.push(next));
  let inside: number[] = [];

  batch(() => {
    count.set(1);
    inside = [...heard];
  });

  expect(inside).toEqual([]);
  expect(heard).toEqual([1]);
});

test("three sets of a cell in batch make one call, with the value before it and the last one", () => {
  const cell = data({ label: "batch.once", initial: 0 });
  const count = createScope().controller(cell);
  const heard: [number, number][] = [];
  count.watch((next, prev) => heard.push([prev, next]));

  batch(() => {
    count.set(1);
    count.set(2);
    count.set(3);
  });

  expect(heard).toEqual([[0, 3]]);
});

test("a cell set away and back in batch tells no one", () => {
  const cell = data({ label: "batch.back", initial: 3 });
  const count = createScope().controller(cell);
  const heard: number[] = [];
  count.watch((next) => heard.push(next));

  batch(() => {
    count.set(9);
    count.set(3);
  });

  expect(heard).toEqual([]);
  expect(count.get()).toBe(3);
});

test("two cells written in batch are told in the order of their first write", () => {
  const scope = createScope();
  const a = scope.controller(data({ label: "batch.order.a", initial: 0 }));
  const b = scope.controller(data({ label: "batch.order.b", initial: 0 }));
  const heard: string[] = [];
  a.watch((next) => heard.push(`a ${next}`));
  b.watch((next) => heard.push(`b ${next}`));

  batch(() => {
    a.set(1);
    b.set(1);
    a.set(2);
  });

  expect(heard).toEqual(["a 2", "b 1"]);
});

test("a batch inside a batch tells no one at its own end; the outer end tells once", () => {
  const cell = data({ label: "batch.nested", initial: 0 });
  const count = createScope().controller(cell);
  const heard: [number, number][] = [];
  count.watch((next, prev) => heard.push([prev, next]));
  let inside: [number, number][] = [];

  batch(() => {
    count.set(1);
    batch(() => count.set(2));
    inside = [...heard];
  });

  expect(inside).toEqual([]);
  expect(heard).toEqual([[0, 2]]);
});

test("a batch inside a watcher is part of its round: a read sees the writes, and their watchers hear them after it", () => {
  const scope = createScope();
  const trigger = scope.controller(data({ label: "batch.watcher.trigger", initial: 0 }));
  const target = scope.controller(data({ label: "batch.watcher.target", initial: 0 }));
  const heard: number[] = [];
  let read = -1;
  let inside: number[] = [];
  trigger.watch(() => {
    batch(() => {
      target.set(1);
      target.set(2);
    });
    read = target.get();
    inside = [...heard];
  });
  target.watch((next) => heard.push(next));

  trigger.set(1);

  expect(read).toBe(2);
  expect(inside).toEqual([]);
  expect(heard).toEqual([2]);
});

test("when the work of batch throws, its writes stay, their watchers are told, and the caller gets the error", () => {
  const scope = createScope();
  const a = scope.controller(data({ label: "batch.throw.a", initial: 0 }));
  const b = scope.controller(data({ label: "batch.throw.b", initial: 0 }));
  const heard: string[] = [];
  a.watch((next) => heard.push(`a ${next}`));
  b.watch((next) => heard.push(`b ${next}`));
  const boom = new Error("work failed");

  const error = caught(() =>
    batch(() => {
      a.set(1);
      b.set(1);
      throw boom;
    }),
  );

  expect(error).toBe(boom);
  expect([a.get(), b.get()]).toEqual([1, 1]);
  expect(heard).toEqual(["a 1", "b 1"]);
});

test("a watcher that throws after batch: the other cells are still told, and the first error goes to the caller", () => {
  const scope = createScope();
  const a = scope.controller(data({ label: "batch.watcher.throw.a", initial: 0 }));
  const b = scope.controller(data({ label: "batch.watcher.throw.b", initial: 0 }));
  const c = scope.controller(data({ label: "batch.watcher.throw.c", initial: 0 }));
  const heard: number[] = [];
  a.watch(() => {
    throw new Error("a failed");
  });
  b.watch(() => {
    throw new Error("b failed");
  });
  c.watch((next) => heard.push(next));

  const error = caught(() =>
    batch(() => {
      a.set(1);
      b.set(1);
      c.set(1);
    }),
  );

  expect(error).toEqual(new Error("a failed"));
  expect(heard).toEqual([1]);
});

test("when the work of batch and a watcher both throw, the work's error goes to the caller: it came first", () => {
  const cell = data({ label: "batch.both", initial: 0 });
  const count = createScope().controller(cell);
  const heard: number[] = [];
  count.watch((next) => {
    heard.push(next);
    throw new Error("watcher failed");
  });
  const boom = new Error("work failed");

  const error = caught(() =>
    batch(() => {
      count.set(1);
      throw boom;
    }),
  );

  expect(error).toBe(boom);
  expect(heard).toEqual([1]);
});

test("a write after an await in the work of batch is told at once", async () => {
  const cell = data({ label: "batch.await", initial: 0 });
  const count = createScope().controller(cell);
  const heard: number[] = [];
  count.watch((next) => heard.push(next));
  let late: number[] = [];
  let done = Promise.resolve();

  batch(() => {
    done = (async () => {
      count.set(1);
      await Promise.resolve();
      count.set(2);
      late = [...heard];
    })();
  });
  await done;

  expect(late).toEqual([1, 2]);
});

test("a chain of watcher writes set off by batch still raises UpdateDepth, and the next write tells at once", () => {
  const scope = createScope();
  const count = scope.controller(data({ label: "batch.depth", initial: 0 }));
  const other = scope.controller(data({ label: "batch.depth.other", initial: 0 }));
  let loop = true;
  count.watch((next) => {
    if (loop) count.set(next + 1);
  });
  const heard: number[] = [];
  other.watch((next) => heard.push(next));

  const error = caught(() => batch(() => count.set(1)));
  loop = false;
  other.set(1);

  if (!isError(error, "UpdateDepth")) throw error;
  expect(error.payload.depth).toBe(101);
  expect(heard).toEqual([1]);
});

test("a batch inside a keyed resource's build still raises WriteInRead, and the next write tells at once", () => {
  const rows = data({ label: "batch.read.rows", initial: 0 });
  const other = data({ label: "batch.read.other", initial: 0 });
  const bump = operation({
    label: "batch.read.bump",
    depends: { rows: rows.controller },
    run: ({ rows }) => rows.set(rows.get() + 1),
  });
  const loop = keyedResource({
    label: "batch.read.loop",
    config: {},
    depends: { rows, bump },
    factory: ({ rows, bump }) => {
      batch(() => bump.run());
      return rows;
    },
  });
  const scope = createScope();
  const heard: number[] = [];
  scope.controller(other).watch((next) => heard.push(next));

  const error = caught(() => scope.resolve(loop).get());
  scope.controller(other).set(1);

  if (!isError(error, "WriteInRead")) throw error;
  expect(error.payload).toEqual({ resource: "batch.read.loop", cell: "batch.read.rows" });
  expect(heard).toEqual([1]);
});

test("a keyed resource read in batch whose factory writes a cell still raises WriteInRead, and the next write tells at once", () => {
  const rows = data({ label: "batch.inner.rows", initial: 0 });
  const other = data({ label: "batch.inner.other", initial: 0 });
  const bump = operation({
    label: "batch.inner.bump",
    depends: { rows: rows.controller },
    run: ({ rows }) => rows.set(rows.get() + 1),
  });
  const loop = keyedResource({
    label: "batch.inner.loop",
    config: {},
    depends: { rows, bump },
    factory: ({ rows, bump }) => {
      bump.run();
      return rows;
    },
  });
  const scope = createScope();
  const heard: number[] = [];
  scope.controller(other).watch((next) => heard.push(next));

  const error = caught(() => batch(() => scope.resolve(loop).get()));
  scope.controller(other).set(1);

  if (!isError(error, "WriteInRead")) throw error;
  expect(error.payload.cell).toBe("batch.inner.rows");
  expect(heard).toEqual([1]);
});

test("a namespaced write in batch waits for the work to end too", () => {
  const ns = namespace();
  const count = createScope().controller(data({ label: "batch.ns", initial: 0 }), { ns });
  const heard: [number, number][] = [];
  count.watch((next, prev) => heard.push([prev, next]));
  let inside: [number, number][] = [];

  batch(() => {
    count.set(1);
    count.set(2);
    inside = [...heard];
  });

  expect(inside).toEqual([]);
  expect(heard).toEqual([[0, 2]]);
});

test("a session's cell write in batch waits for the work to end too", async () => {
  const session = createScope().createSession();
  const count = session.controller(data({ label: "batch.session", initial: 0 }));
  const heard: [number, number][] = [];
  count.watch((next, prev) => heard.push([prev, next]));
  let inside: [number, number][] = [];

  batch(() => {
    count.set(1);
    count.set(2);
    inside = [...heard];
  });

  expect(inside).toEqual([]);
  expect(heard).toEqual([[0, 2]]);
  await session.close();
});

test("a replacement watcher first hears the next write", () => {
  const scope = createScope();
  const count = data({ label: "rounds.count", initial: 0 });
  const copy = keyedResource({
    label: "rounds.copy",
    config: {},
    depends: { count },
    factory: ({ count }) => count,
  });

  const cell = scope.controller(count);
  const seen: number[][] = [];
  for (const reader of [cell, scope.resolve(copy)]) {
    const heard: number[] = [];
    seen.push(heard);
    const join = (): (() => void) =>
      reader.watch((next) => {
        heard.push(next);
        stop();
        if (heard.length < 4) stop = join();
      });
    let stop = join();
  }

  cell.set(1);
  cell.set(2);
  expect(seen).toEqual([
    [1, 2],
    [1, 2],
  ]);
});

test("a batch does not send an old list to a reader that just rejoined", () => {
  const scope = createScope();
  const rows = keyedData({
    label: "round.rows",
    mode: "keyed",
    key: (_r: { n: number }) => ({ id: 1 }),
  });
  const view = scope.resolve(rows.where({}));
  const write = (n: number) => scope.controller(rows).set({ n });

  const seen: number[] = [];
  const join = (): (() => void) =>
    view.watch(([row]) => {
      seen.push(row!.n);
      stop();
      if (seen.length < 4) {
        write(2);
        stop = join();
      }
    });
  let stop = join();

  batch(() => {
    write(0);
    write(1);
  });
  stop();
  expect(seen).toEqual([1]);
});

test.each(["sibling", "child"])("a new %s session hears a write in its own round", async (kind) => {
  const scope = createScope();
  const session = scope.createSession();
  const count = data({ label: "rounds.inherited", initial: 0 });
  const cell = scope.controller(count);
  const first = scope.controller(data({ label: "rounds.first", initial: 0 }));
  const heard: number[] = [];
  first.watch((value) => heard.push(value));
  session.controller(count).watch((value) => {
    if (value !== 1) return;
    const next = (kind === "child" ? session : scope).createSession();
    next.controller(count).watch((n) => heard.push(n));
    first.set(1);
    cell.set(2);
  });

  cell.set(1);
  await scope.close();

  expect(heard).toEqual([1, 2]);
});
