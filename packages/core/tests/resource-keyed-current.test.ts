import { expect, test } from "vitest";

import { keyedResource, batch, createScope, data, namespace, resource, type Data } from "@/index";

/** A read of a keyed resource is never older than its sources (ADR 0157 d4). A change that makes
 * reads do less work must keep these: a count of cell writes and releases broke the first three. */

const stock = data({ label: "current.stock", initial: 1 });

const twice = keyedResource({
  label: "current.twice",
  config: {},
  depends: { stock },
  factory: ({ stock }) => stock * 2,
});

test("a read gives the new build of a source whose last watcher left", async () => {
  const link = keyedResource({
    label: "current.link",
    config: {},
    factory: (_, { defer }) => {
      const state = { open: true };
      defer(() => (state.open = false));
      return state;
    },
  });
  const query = keyedResource({
    label: "current.query",
    config: {},
    depends: { link: link({}) },
    factory: ({ link }) => link.get(),
  });
  const scope = createScope();
  const reader = scope.resolve(query({}));
  const stop = scope.resolve(link({})).watch(() => undefined);
  const before = reader.get();

  stop();

  expect(before.open).toBe(false);
  expect(reader.get().open).toBe(true);
  await scope.close();
});

test("a reader that is read while its source builds again still gets the new build", async () => {
  const inEnd: { read?: () => number } = {};
  const up = keyedResource({
    label: "current.up",
    config: {},
    depends: { stock },
    factory: ({ stock }, { defer }) => {
      defer(() => void inEnd.read?.());
      return stock * 10;
    },
  });
  const down = keyedResource({
    label: "current.down",
    config: {},
    depends: { up: up({}) },
    factory: ({ up }) => up.get() + 1,
  });
  const scope = createScope();
  const reader = scope.resolve(down({}));
  inEnd.read = () => reader.get();
  const heard: number[] = [];
  reader.watch((next) => heard.push(next));

  scope.controller(stock).set(2);

  expect(reader.get()).toBe(21);
  expect(heard).toEqual([21]);
  await scope.close();
});

test("a read takes a nearer namespace's resource once it is built", async () => {
  const [team, org] = [namespace(), namespace()];
  let builds = 0;
  const pool = resource({
    label: "current.pool",
    target: "namespace",
    factory: () => ++builds,
  });
  const size = keyedResource({
    label: "current.size",
    config: {},
    depends: { pool },
    factory: ({ pool }) => pool,
  });
  const scope = createScope({ ns: [team, org] });
  await scope.session({ ns: [org] }, (session) => session.resolve(pool));
  const reader = scope.resolve(size({}));
  const before = reader.get();

  await scope.session({ ns: [team] }, (session) => session.resolve(pool));

  expect([before, reader.get()]).toEqual([1, 2]);
  await scope.close();
});

test("a read after the release of a cell computes from its initial value", async () => {
  const scope = createScope();
  scope.controller(stock).set(5);
  const reader = scope.resolve(twice({}));
  const before = reader.get();

  scope.release(stock);

  expect([before, reader.get()]).toEqual([10, 2]);
  await scope.close();
});

test("a read after the release of a named cell computes from its initial value", async () => {
  const team = namespace();
  const scope = createScope({ ns: team });
  scope.controller(stock).set(5);
  const reader = scope.resolve(twice({}));
  const before = reader.get();

  scope.releaseNs(stock, team);

  expect([before, reader.get()]).toEqual([10, 2]);
  await scope.close();
});

/** Whole numbers below a limit, the same ones for a seed, so a failed graph can run again. */
const numbers = (seed: number) => {
  let at = seed;
  return (below: number) => {
    at = (Math.imul(at, 1664525) + 1013904223) >>> 0;
    return Math.floor((at / 2 ** 32) * below);
  };
};

/** A keyed resource that reads one cell, or two others. Its value is small, so a change often ends
 * on the way: a sum that did not move wakes no one after it. */
const node = (sources: Record<string, Data.Cell<number> | Data.Built<number>>) =>
  keyedResource({
    label: "current.node",
    config: {},
    depends: sources,
    factory: (values) =>
      Object.values(values).reduce(
        (sum: number, value) => sum + (typeof value === "number" ? value : value.get()),
        0,
      ) % 5,
  })({});

test.each(Array.from({ length: 20 }, (_, at) => at + 1))(
  "random graph %i reads and tells as a plain compute of all its nodes",
  async (seed) => {
    const pick = numbers(seed);
    const cells = Array.from({ length: 6 }, () => data({ label: "current.cell", initial: 0 }));
    const nodes = cells.map((cell) => node({ cell }));
    const pairs = Array.from({ length: 30 }, (_, at) => [pick(6 + at), pick(6 + at)] as const);
    for (const [left, right] of pairs) nodes.push(node({ left: nodes[left], right: nodes[right] }));
    const inputs = cells.map(() => 0);
    const computed = () => {
      const values = inputs.map((value) => value % 5);
      for (const [left, right] of pairs) values.push((values[left] + values[right]) % 5);
      return values;
    };
    const scope = createScope();
    const readers = nodes.map((one) => scope.resolve(one));
    const heard: string[] = [];
    const wanted: string[] = [];
    readers.forEach((reader, at) => {
      if (at % 3 === 0) reader.watch((next) => heard.push(`${at}: ${next}`));
    });

    for (let round = 0; round < 60; round++) {
      const before = computed();
      batch(() => {
        for (let writes = 1 + pick(3); writes > 0; writes--) {
          const at = pick(6);
          inputs[at] = pick(9);
          scope.controller(cells[at]).set(inputs[at]);
        }
      });
      computed().forEach((value, at) => {
        if (at % 3 === 0 && value !== before[at]) wanted.push(`${at}: ${value}`);
      });

      expect(readers.map((reader) => reader.get())).toEqual(computed());
    }

    expect(heard.toSorted()).toEqual(wanted.toSorted());
    await scope.close();
  },
);
