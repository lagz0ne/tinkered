import { expect, test } from "vitest";

import {
  withTrace,
  keyedResource,
  keyedData,
  createScope,
  data,
  isError,
  operation,
  resource,
  tag,
} from "@/main";

type Task = { project: string; id: string; done: boolean };

const tasks = keyedData({
  label: "life.tasks",
  mode: "keyed",
  key: (t: Task) => ({ project: t.project, id: t.id }),
});

const project = tag<string>({ label: "life.project" });
const log: string[] = [];

/** One unit: keyed by config, follows its source, has a lifecycle, is a span. */
const open = keyedResource({
  label: "life.open",
  config: { project: project.required },
  depends: (c) => ({ rows: tasks.where({ project: c.project }) }),
  factory: ({ rows }, { config, defer }) => {
    log.push(`build ${config.project}`);
    defer(() => void log.push(`end ${config.project}`));
    return rows.get().filter((t) => !t.done).length;
  },
});

/** An operation depends on it, as on any resource. */
const count = operation({
  label: "life.count",
  depends: { open: open({ project: "p" }) },
  run: ({ open }) => open.get(),
});

const level = data({ label: "life.cleanup.level", initial: 0 });
const lastError = new Error("end 1");

function throwingEnds(ends: number[], cause: unknown) {
  return keyedResource({
    label: "life.cleanup",
    config: {},
    depends: { level },
    factory: ({ level }, { defer }) => {
      defer(() => {
        ends.push(1);
        throw lastError;
      });
      defer(() => {
        ends.push(2);
        throw cause;
      });
      defer(() => void ends.push(3));
      return { level };
    },
  });
}

function waitingBuild() {
  const gate = Promise.withResolvers<number>();
  const steps: string[] = [];
  const slow = resource({ label: "life.source", factory: () => gate.promise });
  const item = keyedResource({
    label: "life.waiting",
    config: {},
    depends: { slow },
    factory: ({ slow }, { defer }) => {
      steps.push("build");
      defer(() => void steps.push("end"));
      return slow;
    },
  });
  return { gate, steps, item };
}

function thrownBy(call: () => void): unknown {
  try {
    call();
  } catch (error) {
    return error;
  }
  expect.unreachable("expected a thrown value");
}

test("a resource with config is keyed, follows its source, ends, and is a span an op can read", async () => {
  const spans: string[] = [];
  const scope = createScope({
    observe: withTrace({ export: (s) => void spans.push(`${s.kind} ${s.name}`) }),
  });
  const list = scope.controller(tasks);
  list.set({ project: "p", id: "1", done: false });

  const reader = scope.resolve(open({ project: "p" }));
  const heard: number[] = [];
  const stop = reader.watch((n) => void heard.push(n));
  expect(reader.get()).toBe(1);
  expect(scope.resolve(open({ project: "q" })).get()).toBe(0);

  list.set({ project: "p", id: "2", done: false });
  expect(heard).toEqual([2]);
  expect(await scope.run(count)).toBe(2);

  stop();
  expect(log).toEqual(["build p", "build q", "end p", "build p", "end p"]);
  expect(spans).toEqual([
    "resource life.open",
    "resource life.open",
    "resource life.open",
    "operation life.count",
  ]);
  await scope.close();
});

const cam = data({ label: "life.cam", initial: 0 });
const detail = data({ label: "life.detail", initial: "far" });

const setDetail = operation({
  label: "life.setDetail",
  depends: { cam, detail: detail.controller },
  run: ({ cam, detail }) => detail.set(cam > 5 ? "near" : "far"),
});

/** A reaction: Hedl's `boardFollow` shape, with the source in depends. */
const follow = keyedResource({
  label: "life.follow",
  config: {},
  depends: { cam, setDetail },
  factory: ({ setDetail }) => setDetail.run(),
});

test("a reaction that writes a cell", async () => {
  const spans: string[] = [];
  const scope = createScope({
    observe: withTrace({ export: (s) => void spans.push(`${s.name} ${s.status}`) }),
  });
  const reader = scope.resolve(follow);
  reader.watch(() => undefined);

  scope.controller(cam).set(9);

  expect(reader.get()).toBeUndefined();
  expect(scope.resolve(detail)).toBe("near");
  expect(spans).toEqual([
    "life.setDetail ok",
    "life.follow ok",
    "life.setDetail ok",
    "life.follow ok",
  ]);
  await scope.close();
});

const n = data({ label: "life.n", initial: 0 });

const bump = operation({
  label: "life.bump",
  depends: { n: n.controller },
  run: ({ n }) => n.update((v) => v + 1),
});

/** A reaction that writes its own source: a loop. */
const loop = keyedResource({
  label: "life.loop",
  config: {},
  depends: { n, bump },
  factory: ({ bump }) => bump.run(),
});

test("a reaction that writes its own source stops at the round limit", async () => {
  const scope = createScope();
  scope.resolve(loop).watch(() => undefined);

  expect(() => scope.controller(n).set(1)).toThrow("UpdateDepth");
  expect(scope.resolve(n)).toBe(102);
  await scope.close();
});

test("a scope close runs the ends of a build that still has a reader, last first", async () => {
  const ends: string[] = [];
  const held = keyedResource({
    label: "life.held",
    config: {},
    factory: (_, { defer }) => {
      defer(() => void ends.push("first"));
      defer(() => void ends.push("second"));
      return 1;
    },
  });
  const scope = createScope();
  scope.resolve(held).watch(() => undefined);

  await scope.close();

  expect(ends).toEqual(["second", "first"]);
});

test("a reader that watches again closes in the order of its new build", async () => {
  const ends: string[] = [];
  const item = keyedResource({
    label: "life.rejoin",
    config: {},
    factory: (_, { defer }) => defer(() => void ends.push("end")),
  });
  const scope = createScope();
  const reader = scope.resolve(item);
  reader.watch(() => undefined)();

  scope.onClose(() => void ends.push("between"));
  reader.watch(() => undefined);
  await scope.close();

  expect(ends).toEqual(["end", "end", "between"]);
});

test("a last stop during close does not repeat the close hook", async () => {
  const { gate, steps, item } = waitingBuild();
  const scope = createScope();
  const reader = scope.resolve(item);
  const stop = reader.watch(() => undefined);
  const parked = thrownBy(() => reader.get());
  gate.resolve(1);
  await parked;

  scope.onClose(() => {
    steps.push("stop");
    stop();
  });
  await scope.close();

  expect(steps).toEqual(["build", "stop", "end"]);
});

test("the last stop runs every end and throws the first error, even undefined", async () => {
  const ends: number[] = [];
  const scope = createScope();
  const stop = scope.resolve(throwingEnds(ends, undefined)).watch(() => undefined);

  const error = thrownBy(stop);
  stop();
  await scope.close();

  expect(error).toBeUndefined();
  expect(ends).toEqual([3, 2, 1]);
});

test("a held reader gets a fresh value when it watches again after a throwing stop", async () => {
  const scope = createScope();
  const reader = scope.resolve(throwingEnds([], new Error("end 2")));
  const stop = reader.watch(() => undefined);
  const old = reader.get();

  thrownBy(stop);
  reader.watch(() => undefined);
  const next = reader.get();
  await scope.close();

  expect(next).not.toBe(old);
});

test("a read inside an end cannot start the next build before the last end runs", async () => {
  const steps: string[] = [];
  const scope = createScope();
  const item = keyedResource({
    label: "life.reentry",
    config: {},
    factory: (_, { defer }): number => {
      steps.push("build");
      defer(() => void steps.push("end"));
      if (steps.length === 1) defer(() => reader.get());
      return 1;
    },
  });
  const reader = scope.resolve(item);
  const stop = reader.watch(() => undefined);

  stop();
  reader.watch(() => undefined);
  await scope.close();

  expect(steps).toEqual(["build", "end", "build", "end"]);
});

test("a throwing source stop still lets later sources and the parent end in order", async () => {
  const ends: string[] = [];
  const source = (label: string, cause: unknown) =>
    keyedResource({
      label,
      config: {},
      factory: (_, { defer }) => {
        defer(() => {
          ends.push(label);
          throw cause;
        });
      },
    });
  const parent = keyedResource({
    label: "life.parent",
    config: {},
    depends: { first: source("first", undefined), second: source("second", lastError) },
    factory: (_, { defer }) => {
      defer(() => {
        ends.push("parent");
        throw lastError;
      });
      return {};
    },
  });
  const scope = createScope();
  const reader = scope.resolve(parent);
  const stop = reader.watch(() => undefined);
  const old = reader.get();

  const error = thrownBy(stop);
  reader.watch(() => undefined);
  const next = reader.get();

  expect(error).toBeUndefined();
  expect(ends).toEqual(["first", "second", "parent"]);
  expect(next).not.toBe(old);
  await scope.close();
});

test("a source end that reads its parent cannot rebuild it before the parent ends", async () => {
  const steps: string[] = [];
  const first = keyedResource({
    label: "life.first",
    config: {},
    factory: (_, { defer }) => {
      defer(() => void steps.push("first"));
      return {};
    },
  });
  const second = keyedResource({
    label: "life.second",
    config: {},
    factory: (_, { defer }): void => {
      defer(() => reader.get());
    },
  });
  const parent = keyedResource({
    label: "life.parent",
    config: {},
    depends: { first, second },
    factory: (_, { defer }) => {
      steps.push("build");
      defer(() => {
        steps.push("parent");
        throw lastError;
      });
    },
  });
  const scope = createScope();
  const reader = scope.resolve(parent);
  const stop = reader.watch(() => undefined);

  const error = thrownBy(stop);
  await scope.close();

  expect(error).toBe(lastError);
  expect(steps).toEqual(["build", "first", "parent"]);
});

test("a rebuild runs every end and keeps the first error for the reader", async () => {
  const ends: number[] = [];
  const cause = new Error("end 2");
  const scope = createScope();
  const reader = scope.resolve(throwingEnds(ends, cause));
  reader.watch(() => undefined);

  scope.controller(level).set(1);
  const error = thrownBy(() => reader.get());
  await scope.close();

  expect(error).toBe(cause);
  expect(ends).toEqual([3, 2, 1]);
});

test("close reports every keyed end error in the order the ends ran", async () => {
  const ends: number[] = [];
  const cause = new Error("end 2");
  const scope = createScope();
  scope.resolve(throwingEnds(ends, cause)).watch(() => undefined);

  const result = await scope.close({ graceful: true });

  expect(result.status).toBe("success");
  expect(result.teardownErrors).toEqual([cause, lastError]);
  expect(ends).toEqual([3, 2, 1]);
});

test("a keyed resource with no end keeps its build when its last reader leaves", () => {
  let builds = 0;
  const plain = keyedResource({
    label: "life.plain",
    config: {},
    factory: () => ++builds,
  });
  const reader = createScope().resolve(plain);

  reader.watch(() => undefined)();

  expect(reader.get()).toBe(1);
});

test("a held reader's read after the scope closed raises Disposed and builds nothing (bug 2)", async () => {
  const builds: number[] = [];
  const level = data({ label: "life.level", initial: 0 });
  const shown = keyedResource({
    label: "life.shown",
    config: {},
    depends: { level },
    factory: ({ level }) => {
      builds.push(level);
      return level;
    },
  });
  const scope = createScope();
  scope.controller(level).set(1);
  const reader = scope.resolve(shown);
  reader.get();
  await scope.close();

  try {
    reader.get();
    expect.unreachable("a closed scope must refuse a read");
  } catch (error) {
    if (!isError(error, "Disposed")) throw error;
  }

  expect(builds).toEqual([1]);
});

test("a held reader whose watch went to its key's live entry reads that entry and builds nothing (bug 1)", () => {
  const steps: string[] = [];
  let builds = 0;
  const level = data({ label: "life.held", initial: 0 });
  const kept = keyedResource({
    label: "life.kept",
    config: {},
    depends: { level },
    factory: ({ level }, { defer }) => {
      const n = ++builds;
      steps.push(`build ${n}`);
      defer(() => void steps.push(`end ${n}`));
      return level;
    },
  });
  const scope = createScope();
  const held = scope.resolve(kept);
  held.get();
  held.watch(() => undefined)();
  const live = scope.resolve(kept);
  live.get();
  live.watch(() => undefined);
  held.watch(() => undefined);

  const value = held.get();

  expect({ value, steps }).toEqual({ value: 0, steps: ["build 1", "end 1", "build 2"] });
});

test("a source that settles after the scope closed builds nothing and wakes the parked read with no error", async () => {
  const { gate, steps, item } = waitingBuild();
  const scope = createScope();
  const reader = scope.resolve(item);
  reader.watch(() => undefined);
  const parked = thrownBy(() => reader.get());

  const closed = scope.close();
  gate.resolve(1);
  await parked;
  await closed;

  expect(steps).toEqual([]);
});

test("a source that settles after the last stop skips the build until the held reader reads again", async () => {
  const { gate, steps, item } = waitingBuild();
  const scope = createScope();
  const held = scope.resolve(item);
  const stop = held.watch(() => undefined);
  const parked = thrownBy(() => held.get());

  stop();
  gate.resolve(1);
  await parked;
  const before = steps.slice();
  const value = held.get();
  held.watch(() => undefined)();
  await scope.close();

  expect(before).toEqual([]);
  expect(value).toBe(1);
  expect(steps).toEqual(["build", "end"]);
});

test("a new watcher builds once when the old reader left while waiting", async () => {
  const { gate, steps, item } = waitingBuild();
  const scope = createScope();
  const held = scope.resolve(item);
  held.watch(() => undefined)();
  const live = scope.resolve(item);
  const heard: number[] = [];
  live.watch((value) => heard.push(value));
  const parked = thrownBy(() => live.get());

  gate.resolve(2);
  await parked;
  const value = held.get();
  await scope.close();

  expect(heard).toEqual([2]);
  expect(value).toBe(2);
  expect(steps).toEqual(["build", "end"]);
});

test("a read without a watch still builds when its source settles", async () => {
  const { gate, steps, item } = waitingBuild();
  const scope = createScope();
  const parked = thrownBy(() => scope.resolve(item).get());

  gate.resolve(3);
  await parked;
  await scope.close();

  expect(steps).toEqual(["build", "end"]);
});

test("a held read after the last stop shares its new build with the next reader", async () => {
  const scope = createScope();
  const ends: object[] = [];
  const unit = keyedResource({
    label: "life.again",
    config: {},
    factory: (_, { defer }) => {
      const value = {};
      defer(() => void ends.push(value));
      return value;
    },
  });
  const held = scope.resolve(unit);
  held.watch(() => undefined)();

  const next = held.get();
  const same = scope.resolve(unit).get();
  await scope.close();

  expect(same).toBe(next);
  expect(ends).toHaveLength(2);
});
