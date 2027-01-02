import { expect, test } from "vitest";

import { casesOf, pair } from "./near-apps";

const inClass = (by: number, test: string) => [
  "export class Keep {",
  "  base = 1;",
  ...pair(by, undefined, test).map((line) => line.replace("export const", " ")),
  "}",
];

/** A function that loops from its first input to its second: with -1 to 2 it may never end. */
const looped = (by: number, loop: string) =>
  ["<", "<="].map(
    (operator, at) =>
      `export const loop${at} = (from: number, limit: number) => { let n = from; ${loop} return [n, from].filter((one) => one ${operator} ${by}); };`,
  );

/** Look-alike pairs with code that tla-ts cannot run as a plain function of its inputs. */
const none = [
  ["read the clock", pair(2, undefined, "n < limit + Date.now()")],
  ["read a random value", pair(3, undefined, "n < limit + Math.random()")],
  ["read a name of their file", pair(5, undefined, "n < limit + base", "const base = 1;")],
  [
    "read an import",
    pair(7, undefined, "n < limit + sep.length", `import { sep } from "node:path";`),
  ],
  ["read their module", pair(11, undefined, "n < limit + import.meta.url.length")],
  ["load a module", pair(13, undefined, `n < limit + Number(Boolean(import("node:path")))`)],
  ["make an element", pair(17, undefined, "n < limit + [<b>{n}</b>].length")],
  ["make an empty element", pair(19, undefined, "n < limit + [<br />].length")],
  ["make a fragment", pair(23, undefined, "n < limit + [<>{n}</>].length")],
  ["read `this`", inClass(29, "n < limit + (this === undefined ? 1 : 0)")],
  ["wait", pair(31).map((line) => line.replace("= (list", "= async (list"))],
  [
    "yield",
    pair(37).map((line) => line.replace(/= (.*?) => (.*);/, "= function* $1 { yield $2; };")),
  ],
  [
    "are methods",
    inClass(41, "n < limit").map((line) => line.replace(/ = (.*?) => (.*);/, "$1 { return $2; }")),
  ],
  ["loop while a test is true", looped(53, "while (n !== limit) n += 1;")],
  ["loop until a test is false", looped(59, "do n += 1; while (n !== limit);")],
  ["loop with a test", looped(61, "for (; n !== limit; n += 1);")],
  [
    "call themselves",
    ["under", "upTo"].map(
      (name, at) =>
        `export function ${name}(n: number): number { return n ${at ? "<=" : "<"} 1 ? 0 : ${name}(n - 1) + [n, n * 2, n * 3].length; }`,
    ),
  ],
  ["take the rest of their inputs", pair(43, "limit: number, ...list: number[]")],
] as const;

const shown = casesOf(none);

test.each(none)("no near line for two functions that %s", (title) => {
  expect(shown(title)).toEqual([]);
});
