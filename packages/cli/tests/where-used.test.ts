import { mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterAll, expect, test } from "vitest";

import { main } from "@/index";

/** This package's `node_modules`: the page links it, so it has `vp` and Core. */
const modules = fileURLToPath(new URL("../node_modules", import.meta.url));

const folder = mkdtempSync(join(tmpdir(), "tinker-where-"));

afterAll(() => rmSync(folder, { recursive: true, force: true }));

/** The packages of the page; each leaves a mark on the page, so the build keeps it. */
const packages = [
  "@kit/scoped",
  "shorthand",
  "key-only",
  "block-hides",
  "inner-block",
  "inner-fn",
  "sent-on",
  "star",
  "star-named",
  "type-only",
  "type-names",
  "mixed",
  "no-label",
  "side",
  "later-too",
  "q-view",
  "q-page",
  "q-folder",
  "q-module",
  "q-text",
  "q-top",
];

const page: Record<string, string> = {
  "cmds/index.html": `<script type="module" src="./main.ts"></script>`,
  "cmds/main.ts": [
    `import "./units";`,
    `import "./names";`,
    `import "./loads";`,
    `import "../tinker/exports";`,
    `document.addEventListener("click", () => import("./all"));`,
  ].join("\n"),
  "tinker/exports.ts": [
    `import { value as sent } from "sent-on";`,
    `import { operation } from "@tinkered/core";`,
    `export * from "star";`,
    `export * as named from "star-named";`,
    `export type { T } from "type-only";`,
    `export { type U } from "type-names";`,
    `export { type V, value } from "mixed";`,
    `export { sent };`,
    `Object.assign(globalThis, { c: operation({ label: "c", run: () => sent }) });`,
  ].join("\n"),
  "cmds/units.ts": [
    `import { operation } from "@tinkered/core";`,
    `import { value as shorthand } from "shorthand";`,
    `import { value as keyed } from "key-only";`,
    `import { value as bare } from "no-label";`,
    `const { keyed: other } = globalThis;`,
    `export const a = operation({ label: "a", run: () => ({ shorthand }) });`,
    `export const b = operation({ label: "b", run: () => keyed });`,
    `Object.assign(globalThis, { a, b, other });`,
    `Object.assign(globalThis, [operation({ run: () => bare })]);`,
  ].join("\n"),
  "cmds/names.ts": [
    `import { operation } from "@tinkered/core";`,
    `import { value as scoped } from "@kit/scoped";`,
    `import { value as hidden } from "block-hides";`,
    `import { value as inBlock } from "inner-block";`,
    `import { value as inFn } from "inner-fn";`,
    `import { value as late } from "later-too";`,
    `import "side";`,
    `const t = 1;`,
    `const o = 2;`,
    `const p = 3;`,
    `document.addEventListener("copy", () => [scoped, late, t, o, p]);`,
    `document.addEventListener("cut", () => { const hidden = 1; return hidden; });`,
    `document.addEventListener("drag", () => { { const inBlock = 1; } return inBlock; });`,
    `document.addEventListener("drop", () => { [1].map(() => { const inFn = 1; return inFn; }); return inFn; });`,
    `Object.assign(globalThis, { hides: operation({ label: "hides", run: () => hidden }) });`,
  ].join("\n"),
  "cmds/loads.ts": [
    `import { resource } from "@tinkered/core";`,
    `document.addEventListener("focus", () => import("./lazy/view"));`,
    `document.addEventListener("blur", () => import("./lazy/page.mjs"));`,
    `document.addEventListener("input", () => import("./lazy/folder"));`,
    'document.addEventListener("wheel", () => import(`./lazy/text.ts`));',
    `export const later = resource({ label: "later", factory: () => import("./lazy/module") });`,
    `Object.assign(globalThis, { later });`,
    `void import("./lazy/top");`,
  ].join("\n"),
  "cmds/all.ts": `import { value } from "later-too";\nObject.assign(globalThis, { all: value });\n`,
  "cmds/lazy/view.tsx": `import { value } from "q-view";\nexport const odd = value;\n`,
  "cmds/lazy/page.mjs": `import { value } from "q-page";\nexport const odd = value;\n`,
  "cmds/lazy/folder/index.ts": `import { value } from "q-folder";\nexport const odd = value;\n`,
  "cmds/lazy/module.ts": `import { value } from "q-module";\nexport const odd = value;\n`,
  "cmds/lazy/text.ts": `import { value } from "q-text";\nexport const odd = value;\n`,
  "cmds/lazy/top.ts": `import { value } from "q-top";\nexport const odd = value;\n`,
};

const brings = `import "type-only";\nimport "type-names";\n`;

const files = {
  "package.json": JSON.stringify({ name: "app", private: true, type: "module" }),
  ...page,
  ...Object.fromEntries(
    packages.flatMap((name) => [
      [`node_modules/${name}/package.json`, JSON.stringify({ name, type: "module" })],
      [
        `node_modules/${name}/index.js`,
        `${name === "mixed" ? brings : ""}globalThis["${name}"] = 1;\nexport const value = "${name}";\n`,
      ],
    ]),
  ),
};

mkdirSync(join(folder, "node_modules"));

for (const name of readdirSync(modules)) {
  symlinkSync(join(modules, name), join(folder, "node_modules", name));
}

for (const [path, text] of Object.entries(files)) {
  mkdirSync(dirname(join(folder, path)), { recursive: true });
  writeFileSync(join(folder, path), text);
}

const report: {
  facts: { start: { name: string; where?: string }[]; lazy: { name: string; by: string[] }[] }[];
} = JSON.parse(main(["check", folder, "--json"], "/").out);

const [facts] = report.facts;

/** Each package at start with where the page uses it, and each lazy one with what loads it. */
const where = new Map(facts?.start.map((item) => [item.name, item.where]));

const by = new Map(facts?.lazy.map((item) => [item.name, item.by]));

test.each([
  ["a name in `{ name }` is a use", "shorthand", "in a"],
  ["a key of a destructure is no use", "key-only", "in b"],
  ["a name in an `export { }` with no path is no use", "sent-on", "in c"],
  ["a block's own name hides the import in it", "block-hides", "in hides"],
  ["a unit with no label is its file and line", "no-label", "in cmds/units.ts:9"],
  ["a name of an inner block hides nothing after it", "inner-block", "in components"],
  ["a name of an inner function hides nothing after it", "inner-fn", "in components"],
  ["a package with a scope", "@kit/scoped", "in components"],
  ["a file that only an `import()` loads says nothing of the start", "later-too", "in components"],
  ["an import of no name", "side", "top level"],
  ["`export *`", "star", "top level"],
  ["`export * as`", "star-named", "top level"],
  ["an export of one value and one type", "mixed", "top level"],
  ["an `export type`", "type-only", "with another package"],
  ["an export of types alone", "type-names", "with another package"],
])("%s: %s is %s", (_what, name, used) => {
  expect(where.get(name)).toBe(used);
});

test.each([
  ["a file with another ending", "q-view", "cmds/loads.ts:2"],
  ["a path with its ending", "q-page", "cmds/loads.ts:3"],
  ["a folder's index", "q-folder", "cmds/loads.ts:4"],
  ["a path in a template names its file", "q-text", "cmds/loads.ts"],
  ["a lazy module is its label", "q-module", "later"],
  ["an `import()` in no function", "q-top", "cmds/loads.ts:8"],
])("%s: %s loads by %s", (_what, name, loader) => {
  expect(by.get(name)).toEqual([loader]);
});
