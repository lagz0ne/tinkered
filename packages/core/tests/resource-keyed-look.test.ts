import { expect, test } from "vitest";

import { batch, createScope, data, namespace, resource, type Data } from "@/index";

/** A keyed resource looks at its sources again only after a change it can read (ADR 0157). These
 * tests hold the promise behind that: a read is never older than the last change. */

const stock = data({ label: "look.stock", initial: 1 });

const twice = resource({
  label: "look.twice",
  config: {},
  depends: { stock },
  factory: ({ stock }) => stock * 2,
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
  resource({
    label: "look.node",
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
    const cells = Array.from({ length: 6 }, () => data({ label: "look.cell", initial: 0 }));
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
