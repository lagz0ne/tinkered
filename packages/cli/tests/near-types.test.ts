import { expect, test } from "vitest";

import { casesOf } from "./near-apps";

/** A function that gives a list when `test` is true of its input: its twin gives it at once. */
const when = (name: string, type: string, test: string, by: number, operator: string) =>
  `export const ${name} = (${type}) => [${test} ? 1 : 0].filter((n) => n ${operator} 1).map((n) => n * ${by} + ${by});`;

/** Two functions that differ for the one input that passes `test`: the line shows that input. */
const only = (by: number, type: string, test: string) => [
  when("under", type, test, by, "<"),
  when("upTo", type, test, by, "<="),
];

const types = [
  ["a text", only(2, "more: string", 'more === "b"'), 'more="b"'],
  ["a text that the code names", only(3, "more: string", 'more === "zed"'), 'more="zed"'],
  ["a text with marks of a list", only(61, "more: string", 'more === "a, [b"'), 'more="a, [b"'],
  [
    "a text with a quote",
    only(67, "more: string", `more === 'say "b"'`),
    String.raw`more="say \"b\""`,
  ],
  ["a number", only(5, "more: number", "more === -1"), "more=-1"],
  ["a number that the code names", only(7, "more: number", "more === 12"), "more=12"],
  ["a flag", only(11, "more: boolean", "more"), "more=true"],
  ["one of some texts", only(13, 'more: "x" | "y"', 'more === "y"'), 'more="y"'],
  ["one of some numbers", only(17, "more: 4 | 6", "more === 6"), "more=6"],
  ["a text or null", only(19, "more: string | null", "more === null"), "more=null"],
  [
    "a text that can be left out",
    only(23, "more?: string", "more === undefined"),
    "more=undefined",
  ],
  ["null alone", only(29, "more: null", "more === null"), "more=null"],
  ["a list of three", only(31, "more: number[]", "more.length === 3"), "more=[-1,-1,-1]"],
  [
    "a list that is read only",
    only(37, "more: readonly boolean[]", "more[1]"),
    "more=[false,true]",
  ],
  ["a list or null", only(41, "more: string[] | null", "more === null"), "more=null"],
  [
    "a field that can be left out",
    only(43, "more: { a?: number }", "more.a === undefined"),
    "more={a:undefined}",
  ],
  [
    "two objects in one",
    only(47, "more: { a: 1 } & { b: 2 }", "more.a + more.b === 3"),
    "more={a:1,b:2}",
  ],
  [
    "the one field that is read of nine",
    only(
      53,
      "more: { a: 4; b: 1; c: 1; d: 1; e: 1; f: 1; g: 1; h: 1; i: () => void }",
      "more.a === 4",
    ),
    "more={a:4}",
  ],
  [
    "each field, when the whole object is read too",
    only(73, "more: { a: 4; b: 1 }", "more.a === 4 && Object.keys(more).length === 2"),
    "more={a:4,b:1}",
  ],
  [
    "each field, when another input starts as the whole object",
    only(79, "more: { a: 4; b: 1 }, all = more", "more.a === 4 && all.b === 1"),
    "more={a:4,b:1} all={b:1}",
  ],
  [
    "the one field that is taken, under another name",
    only(59, "{ a: taken }: { a: 4; b: () => void }", "taken === 4"),
    "$1={a:4}",
  ],
  [
    "each field, when the rest is taken",
    only(71, "{ a, ...rest }: { a: 4; b: 1 }", "a === 4 && rest.b === 1"),
    "$1={a:4,b:1}",
  ],
] as const;

const shown = casesOf(types);

test.each(types)("tla-ts lists the values of %s", (title, _, input) => {
  expect(shown(title)).toEqual([`under upTo differ{${input}}`]);
});
