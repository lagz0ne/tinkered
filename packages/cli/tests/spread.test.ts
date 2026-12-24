import { expect, test } from "vitest";

import { spreadBy } from "@/model/spread";

test("each group has its turn, so a rare one is there before a common one comes twice", () => {
  const all = ["a1", "a2", "a3", "b1", "c1", "c2"];
  const some = (most: number) => spreadBy(all, (each) => each.slice(0, 1), most);

  expect(some(4)).toEqual(["a1", "b1", "c1", "a2"]);
  expect(some(2)).toEqual(["a1", "b1"]);
  expect(some(99)).toEqual(["a1", "b1", "c1", "a2", "c2", "a3"]);
  expect(spreadBy([], String, 3)).toEqual([]);
});
