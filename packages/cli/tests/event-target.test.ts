import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterAll, expect, test } from "vitest";

import { main } from "@/index";

/** This package's folder: an app links its `node_modules`, with Core. */
const at = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url));

const folder = mkdtempSync(join(tmpdir(), "tinker-event-target-"));

afterAll(() => rmSync(folder, { recursive: true, force: true }));

const run = `(event: Capsule.Events["run"], op: Operation.Handle<unknown, string>)`;
const types = `import type { Capsule, Operation } from "@tinkered/core";`;
const added = `import { isEventFor } from "@tinkered/core";`;

/** Each file before the codemod, and after it: the same text where nothing is to do. */
const files: Record<string, { what: string; before: string[]; after?: string[] }> = {
  "app/src/named.ts": {
    what: "a name the file has for `isEventFor` is used",
    before: [
      `import { isEventFor as isFor, type Capsule, type Operation } from "@tinkered/core";`,
      `export const a = ${run} => event.is(op) || isFor(event, op);`,
    ],
    after: [
      `import { isEventFor as isFor, type Capsule, type Operation } from "@tinkered/core";`,
      `export const a = ${run} => isFor(event, op) || isFor(event, op);`,
    ],
  },
  "app/src/last.ts": {
    what: "after names that all sort before it, the import goes last",
    before: [
      `import { capsule, data } from "@tinkered/core";`,
      types,
      `export const a = ${run} => [event.is(op), capsule, data];`,
    ],
    after: [
      `import { capsule, data, isEventFor } from "@tinkered/core";`,
      types,
      `export const a = ${run} => [isEventFor(event, op), capsule, data];`,
    ],
  },
  "app/src/space.ts": {
    what: "an import of all of Core takes no name: a line is added",
    before: [
      `import * as core from "@tinkered/core";`,
      types,
      `export const a = ${run} => [event.is(op), core];`,
    ],
    after: [
      `import * as core from "@tinkered/core";`,
      types,
      added,
      `export const a = ${run} => [isEventFor(event, op), core];`,
    ],
  },
  "app/src/effect.ts": {
    what: "an import of no name takes none, and neither does another package's",
    before: [
      `import "@tinkered/core";`,
      types,
      `import { z } from "zod";`,
      `export const a = ${run} => [event.is(op), z];`,
    ],
    after: [
      `import "@tinkered/core";`,
      types,
      `import { z } from "zod";`,
      added,
      `export const a = ${run} => [isEventFor(event, op), z];`,
    ],
  },
  "app/src/none.ts": {
    what: "a file with no import gets its first line",
    before: [
      `export const a = (event: import("@tinkered/core").Capsule.Events["run"]) => event.is(1);`,
    ],
    after: [
      added,
      `export const a = (event: import("@tinkered/core").Capsule.Events["run"]) => isEventFor(event, 1);`,
    ],
  },
  "app/src/nested.ts": {
    what: "the arguments of an `is` change too",
    before: [
      types,
      `const pick = (unit: unknown) => unit;`,
      `export const a = ${run} => event.is(pick(event.op)) && event.is(op) && event.op;`,
    ],
    after: [
      types,
      added,
      `const pick = (unit: unknown) => unit;`,
      `export const a = ${run} => isEventFor(event, pick(event.target)) && isEventFor(event, op) && event.target;`,
    ],
  },
  "app/src/inside.ts": {
    what: "an event inside another place changes, also where that place is left",
    before: [
      types,
      `declare const near: (unit: unknown) => Capsule.Events["run"];`,
      `export const a = ${run} => near(event.op).is(op);`,
      `export const b = ${run} => [String(event.op).length, op];`,
      `export const c = ${run} => [near(event.op)?.op, op];`,
      `export const d = ${run} => [near(event.op).is, op];`,
    ],
    after: [
      types,
      added,
      `declare const near: (unit: unknown) => Capsule.Events["run"];`,
      `export const a = ${run} => isEventFor(near(event.target), op);`,
      `export const b = ${run} => [String(event.target).length, op];`,
      `export const c = ${run} => [near(event.target)?.op, op];`,
      `export const d = ${run} => [near(event.target).is, op];`,
    ],
  },
  "app/src/other.ts": {
    what: "a member of the other event, and a look-alike of no event, stay",
    before: [
      types,
      `type Fake = { kind: "run"; target: string; op: string; is(unit: unknown): boolean };`,
      `export const a = ${run} => event.cell;`,
      `export const b = (event: Capsule.Events["write"]) => [event.op, event.is(1)];`,
      `export const c = (event: Fake) => [event.op, event.is(1)];`,
      `export const d = ({ op }: Fake, [is]: string[]) => [op, is];`,
      `export const e = ({ cell, next }: Capsule.Events["run"]) => [cell, next];`,
    ],
  },
  "app/src/hand.ts": {
    what: "an `is` that is not called, or may be none, and a destructure are left",
    before: [
      types,
      `const use = (value: unknown) => value;`,
      `export const a = ${run} => [use(event.is), op];`,
      `export const b = ${run} => event.is?.(op);`,
      `export const c = ${run} => { const { op: unit } = event; return [unit, op]; };`,
      `export const d = ({ is }: Capsule.Events["run"]) => is;`,
    ],
  },
  "shared/out.ts": {
    what: "a file outside the root stays",
    before: [types, `export const a = ${run} => event.is(op);`],
  },
  "app/src/node_modules/kit/index.ts": {
    what: "a file of a package stays",
    before: [types, `export const a = ${run} => event.is(op);`],
  },
};

const all = {
  "app/package.json": JSON.stringify({ name: "app", private: true, type: "module" }),
  "app/tsconfig.json": JSON.stringify({
    extends: at("base/tsconfig.json"),
    include: ["src", "src/node_modules/kit", "../shared"],
    exclude: [],
  }),
  ...Object.fromEntries(
    Object.entries(files).map(([path, { before }]) => [path, before.join("\n")]),
  ),
};

for (const [path, text] of Object.entries(all)) {
  mkdirSync(dirname(join(folder, path)), { recursive: true });
  writeFileSync(join(folder, path), text);
}

symlinkSync(at("node_modules"), join(folder, "node_modules"));

const result = main(["upgrade", "app", "--from", "0.36.12"], folder);

test.each(
  Object.entries(files).map(([path, { what, before, after }]) => [what, path, after ?? before]),
)("%s (%s)", (_what, path, lines) => {
  expect(readFileSync(join(folder, path), "utf8").split("\n")).toEqual(lines);
});

test("each place left to the writer is named, by file and line", () => {
  expect(result).toMatchObject({ code: 0, err: "" });
  expect(result.out.split("\n").filter((line) => line.startsWith("src/"))).toEqual(
    ["hand.ts:3", "hand.ts:4", "hand.ts:5", "hand.ts:6", "inside.ts:5", "inside.ts:6"].map(
      (place) => `src/${place} event-target: rewrite by hand`,
    ),
  );
});
