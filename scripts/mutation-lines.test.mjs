import assert from "node:assert/strict";
import { test } from "node:test";

import { changedLines, inRanges, mutated, pickRanges, rangeText } from "./mutation-lines.mjs";

const at = (line, from, to, endLine = line) => ({
  location: { start: { line, column: from }, end: { line: endLine, column: to } },
});

await test("changed lines are the new side of each hunk", () => {
  const diff = [
    "diff --git a/src/a.ts b/src/a.ts",
    "--- a/src/a.ts",
    "+++ b/src/a.ts",
    "@@ -3 +3 @@ x",
    "@@ -10,2 +11,3 @@ y",
    "@@ -20,4 +22,0 @@ z",
    "diff --git a/src/gone.ts b/src/gone.ts",
    "+++ /dev/null",
    "@@ -1,5 +0,0 @@",
  ].join("\n");

  assert.deepEqual(changedLines(diff), new Map([["src/a.ts", new Set([3, 11, 12, 13])]]));
});

await test("the last pattern that matches a file wins", () => {
  const patterns = ["src/**/*.ts", "!src/cli.ts"];

  assert.equal(mutated("src/graph/units.ts", patterns), true);
  assert.equal(mutated("src/cli.ts", patterns), false);
  assert.equal(mutated("tests/a.test.ts", patterns), false);
});

await test("each changed line gives its smallest one-line node", () => {
  const mutants = [at(4, 2, 30), at(4, 10, 14), at(4, 10, 14), at(5, 0, 9, 9), at(7, 1, 3)];

  assert.deepEqual(pickRanges(mutants, new Set([4, 5, 6])), [at(4, 10, 14).location]);
});

await test("on a tie, the node that starts first", () => {
  const mutants = [at(2, 8, 12), at(2, 1, 5)];

  assert.deepEqual(pickRanges(mutants, new Set([3])), [at(2, 1, 5).location]);
});

await test("a range runs every mutant inside it, and no other", () => {
  const mutants = [at(4, 10, 14), at(4, 11, 13), at(4, 2, 30), at(5, 10, 14)];

  assert.deepEqual(inRanges(mutants, [at(4, 10, 14).location]), mutants.slice(0, 2));
});

await test("a range is Stryker's --mutate text, lines from 1", () => {
  assert.equal(rangeText("src/a.ts", at(3, 4, 9).location), "src/a.ts:4:4-4:9");
});
