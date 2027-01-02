import { expect, test } from "vitest";

import { casesOf, pair } from "./near-apps";

/** The names of the language that a function may read (ADR 0248 point 2). */
const pure = [
  "Array",
  "Boolean",
  "Infinity",
  "JSON",
  "Map",
  "Math",
  "NaN",
  "Number",
  "Object",
  "RegExp",
  "Set",
  "String",
  "decodeURIComponent",
  "encodeURIComponent",
  "isFinite",
  "isNaN",
  "parseFloat",
  "parseInt",
  "undefined",
];

/** Two look-alike functions that read a name: each name has its own number, so its own code. */
const names = pure.map(
  (name, index) =>
    [name, pair(index + 2, undefined, `n < limit + Number(typeof ${name} === "string")`)] as const,
);

const shown = casesOf(names);

test.each(names)("a near line for two functions that read the name %s", (name) => {
  expect(shown(name)).toEqual(["under upTo differ{list=[-1] limit=-1}"]);
});
