import { expect, test } from "vitest";

import { causesOf } from "@/model/causes";
import type { Orders } from "@/model/explore";
import { saysNo } from "@/model/says-no";

const bad = (kind: Orders.Bad["kind"], one: string, two: string): Orders.Bad => ({
  pair: `${one} | ${two}`,
  kind,
  path: [],
  acts: [
    { op: one, input: {}, by: "ann" },
    { op: two, input: {}, by: "ann" },
  ],
  cut: { first: 0, after: 1 },
  said: [],
  differs: [],
  orders: [],
});

test("pairs with one call in common are one cause, and another kind is another cause", () => {
  const causes = causesOf([
    bad("mixed", "note.save", "note.save"),
    bad("threw", "note.save", "user.delete"),
    bad("threw", "note.mark", "user.delete"),
    bad("threw", "note.mark", "note.save"),
    bad("mixed", "note.save", "user.delete"),
  ]);

  expect(causes.map(({ kind, op, pairs }) => [kind, op, pairs.length])).toEqual([
    ["mixed", "note.save", 2],
    ["threw", "note.save", 2],
    ["threw", "note.mark", 1],
  ]);
  expect(causesOf([])).toEqual([]);
});

test("a list where every line says no is a refusal, and one yes is not", () => {
  const line = (success: boolean) => ({ id: 1, success });

  expect(saysNo({ kind: "failed", reason: "GONE" })).toBe(true);
  expect(saysNo({ results: [line(false), line(false)] })).toBe(true);
  expect(saysNo({ results: [line(false), line(true)] })).toBe(false);
  expect(saysNo({ results: [] })).toBe(false);
  expect(saysNo({ kind: "done" })).toBe(false);
  expect(saysNo(null)).toBe(false);
});
