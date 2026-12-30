import { setImmediate as settle } from "node:timers/promises";

import { memory } from "@tinkered/core/testing";
import { expect, test } from "vitest";

import { keyedData, withCapsules, createScope, data, remoteData, withRemoteDataServer } from "@/main";

type Row = Record<string, number>;
const rows = keyedData({ mode: "keyed", key: (row: Row) => row });

const keyOf = (width: number): Row =>
  Object.fromEntries(Array.from({ length: width }, (_, i) => ["f" + i, i]));

test.each([3, 31, 32, 33, 64])(
  "a %i-field write wakes only matching readers in field order",
  async (width) => {
    const scope = createScope();
    const items = scope.controller(rows);
    const key = keyOf(width);
    const seen: string[] = [];

    items.where({ f2: 2, f1: 1 }).watch(() => seen.push("both"));
    items.where({ f2: 2 }).watch(() => seen.push("second"));
    items.where({ f1: 1 }).watch(() => seen.push("first"));
    items.where({ f1: 0 }).watch(() => seen.push("other"));
    items.where({}).watch(() => seen.push("all"));
    items.of(key).watch(() => seen.push("exact"));
    /** Nine reads exceed the eight subsets of the small key. */
    for (const f0 of [4, 5, 6]) items.where({ f0 }).watch(() => seen.push("other"));

    items.set(key);
    items.delete(key);
    await scope.close();
    const order = ["exact", "all", "first", "second", "both"];
    expect(seen).toEqual([...order, ...order]);
  },
);

test("wide remote writes update a field in the last word of the key", async () => {
  const board = remoteData({ rows });
  const server = await createScope({
    capsules: withCapsules([board({ serve: withRemoteDataServer() }), memory.server({ services: [board] })]),
  }).ready;
  const tab = await createScope({
    capsules: withCapsules([memory.client({ peer: server }), board({ read: memory.client })]),
  }).ready;

  const part = tab.resolve(board.rows.where({ f63: 63 }));
  const seen: number[] = [];
  const stop = part.watch((next) => seen.push(next.length));
  await settle();

  const key = keyOf(64);
  server.controller(rows).set(key);
  await settle();
  server.controller(rows).delete(key);
  await settle();

  stop();
  await tab.close();
  await server.close();
  expect(seen).toEqual([1, 0]);
});

test("a missing filter field does not read the member's prototype", async () => {
  const scope = createScope();
  const items = scope.controller(rows);
  let reads = 0;
  const key = { f0: 1 };
  Object.setPrototypeOf(key, {
    get f1() {
      reads++;
      return 1;
    },
  });

  items.set(key);
  expect(items.where({ f1: 1 }).get()).toEqual([]);
  await scope.close();
  expect(reads).toBe(0);
});
