import { expect, test } from "vitest";

import { casesOf, kept, kinds, pair, wide } from "./near-apps";

/** Look-alike pairs that tla-ts cannot list the inputs of, or cannot tell apart. */
const none = [
  [
    "with an input that is a function",
    pair(47, "list: number[], limit: number, more: () => number", "n < limit + more()"),
  ],
  [
    "with an input that is a function with a field",
    pair(137, "list: number[], limit: number, more: { (): number; a: 1 }", "n < limit + more.a"),
  ],
  [
    "with an input that makes objects",
    pair(53, "list: number[], limit: number, more: new () => object", "n < limit + [more].length"),
  ],
  [
    "with an input that has any key",
    pair(
      59,
      "list: number[], limit: number, all: Record<string, number>",
      "n < limit + (all.a ?? 0)",
    ),
  ],
  ["with a number that is not whole", pair(61, "list: number[], limit: 0.5 | 1.5")],
  [
    "with a text of one pattern",
    pair(113, "list: number[], limit: number, id: `id-${string}`", "n < limit + id.length"),
  ],
  [
    "with a list of a fixed length",
    pair(127, "list: number[], limit: number, two: [number, number]", "n < limit + two[0]"),
  ],
  [
    "with an input of a class",
    pair(131, "list: number[], limit: number, day: Date", "n < limit + day.getTime()"),
  ],
  ["with an input of any type", pair(67, "list: number[], limit: any")],
  [
    "with a list of two kinds",
    pair(71, "list: (number | string)[], limit: number", "Number(n) < limit"),
  ],
  [
    "with a field of two kinds",
    pair(73, wide("a: string | number"), "n < limit + String(wide.a).length"),
  ],
  [
    "with an input four levels deep",
    pair(79, wide("a: { b: { c: { d: boolean } } }"), "n < limit + Number(wide.a.b.c.d)"),
  ],
  [
    "with an input of nine fields",
    pair(
      83,
      wide("a: 1; b: 1; c: 1; d: 1; e: 1; f: 1; g: 1; h: 1; i: 1"),
      "n < limit + Object.keys(wide).length - 9",
    ),
  ],
  [
    "with an input whose field has an odd name",
    pair(89, wide(`"a-b": 1`), "n < limit + Object.keys(wide).length - 1"),
  ],
  ["with an input of no fields", pair(97, wide(""), "n < limit + Object.keys(wide).length")],
  ["with sixteen runs of kinds", [kinds("few", 4, "<"), kinds("fewOr", 4, "<=")]],
  [
    "with more than 2,000 inputs",
    pair(101, "list: number[], limit: number, more: number[]", "n < limit + more.length"),
  ],
  [
    "whose inputs are not the same",
    [
      kept("under", "n < limit", 103),
      kept("upTo", "n <= limit", 103, "list: number[], limit: 1 | 2"),
    ],
  ],
  [
    "that no small input tells apart",
    [
      `export const one = (n: number) => [n > 5 && n < 3 ? "one" : "none", String(n), "end"].join("-");`,
      `export const two = (n: number) => [n > 5 && n < 3 ? "two" : "none", String(n), "end"].join("-");`,
    ],
  ],
  ["of three: one function with a parameter", [...pair(107), kept("over", "n > limit", 107)]],
  [
    "that differ in two places",
    [kept("under", "n < limit", 109), kept("upTo", "n <= limit + 1", 109)],
  ],
] as const;

const shown = casesOf(none);

test.each(none)("no near line for two functions %s", (title) => {
  expect(shown(title)).toEqual([]);
});
