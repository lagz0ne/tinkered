import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterAll, expect, test } from "vitest";

import { main } from "@/index";

/** This package's folder: an app links its `node_modules`, with Core. */
const at = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url));

const folders: string[] = [];

afterAll(() => {
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});

const key = `key: (x: { id: string }) => ({ id: x.id })`;

/** A barrel that re-exports only `data` and `resource`, and one that re-exports all of Core. */
const barrel = {
  "src/barrel.ts": [`export { data, resource } from "@tinkered/core";`],
  "src/all.ts": [`export * from "@tinkered/core";`],
  "src/use.ts": [
    `import * as all from "./all";`,
    `import * as api from "./barrel";`,
    ``,
    `export const items = api.data({ label: "b.items", mode: "keyed", ${key} });`,
    `export const cached = api.resource({ label: "b.cached", config: {}, factory: () => 1 });`,
    `export const count = api.data({ label: "b.count", initial: 0 });`,
    `export const rows = all.data({ label: "b.rows", mode: "keyed", ${key} });`,
  ],
};

const barrelAfter = {
  ...barrel,
  "src/use.ts": [
    `import * as all from "./all";`,
    `import * as api from "./barrel";`,
    `import { keyedData, keyedResource } from "@tinkered/core";`,
    ``,
    `export const items = keyedData({ label: "b.items", ${key} });`,
    `export const cached = keyedResource({ label: "b.cached", config: {}, factory: () => 1 });`,
    `export const count = api.data({ label: "b.count", initial: 0 });`,
    `export const rows = all.keyedData({ label: "b.rows", ${key} });`,
  ],
};

/** An app's own `packages/core`, with Core's names and no Tinker import. */
const local = {
  "packages/core/index.ts": [
    `export const createScope = (options: { observe?: { history: number } }) => options;`,
    `export const data = (options: { label: string; mode?: string }) => options;`,
    `export const withTrace = (n: number) => n;`,
  ],
  "src/app.ts": [
    `import { createScope, data } from "../packages/core";`,
    ``,
    `export const scope = createScope({ observe: { history: 3 } });`,
    `export const items = data({ label: "own", mode: "keyed" });`,
  ],
};

/** Options the codemod cannot see into, next to ordinary code that needs nothing. */
const hand = {
  "src/hand.ts": [
    `import { createScope, data, operation, remoteData, resource } from "@tinkered/core";`,
    ``,
    `const cells = { label: "cells", mode: "keyed" as const, ${key} };`,
    `const config = { label: "count", config: {}, factory: () => 1 };`,
    `const plain = { label: "plain", initial: 0 };`,
    `const store = { label: "store", factory: () => 1 };`,
    `export const keyed = data(cells);`,
    `export const spread = data({ ...cells });`,
    `export const counted = resource(config);`,
    `export const flat = data(plain);`,
    `export const kept = resource(store);`,
    `export const board = remoteData({ items: keyed });`,
    `const served = { serve: true };`,
    `export const on = board(served);`,
    `export const off = board({ onStart: () => undefined });`,
    `const op = operation({ label: "one", run: () => 1 });`,
    `const job = { run: () => 1 };`,
    `export const scope = createScope();`,
    `export const a = scope.run({ run() { return 1; } });`,
    `export const b = scope.settle({ run() { return 1; } });`,
    `export const c = scope.run(job);`,
    `export const d = scope.run(op);`,
  ],
};

/** Names, spacing and values at the edge of what the codemod rewrites. */
const edges = {
  "src/named.ts": [`export { data, keyedData } from "@tinkered/core";`],
  "src/edges.ts": [
    `import "@tinkered/core";`,
    `import { createScope, data, keyedData, withTrace } from "@tinkered/core";`,
    `import * as named from "./named";`,
    ``,
    `const keyedData2 = 1;`,
    `const make = () => ({ history: 1 });`,
    `const config = { history: 2 };`,
    `const observe = withTrace({ history: 3 });`,
    `const bare = { startTimeout: 5 };`,
    `export const first = keyedData({ label: "e.first", ${key} });`,
    `export const shadow = (keyedData: number) => keyedData + keyedData2;`,
    `export const items = data({`,
    `  label: "e.items",`,
    `  mode: "keyed",`,
    `  ${key},`,
    `});`,
    `export const rows = named.data({ label: "e.rows", mode: "keyed", ${key} });`,
    `export const made = createScope({ observe: make() });`,
    `export const held = createScope({ observe: config });`,
    `export const kept = createScope({ observe });`,
    `export const quiet = createScope(bare);`,
    `export const inner = quiet.session({ observe: { history: 4 } }, () => 1);`,
  ],
};

const edgesAfter = {
  ...edges,
  "src/edges.ts": [
    `import "@tinkered/core";`,
    `import { createScope, data, keyedData, withTrace, keyedData as keyedData3 } from "@tinkered/core";`,
    `import * as named from "./named";`,
    ``,
    `const keyedData2 = 1;`,
    `const make = () => ({ history: 1 });`,
    `const config = { history: 2 };`,
    `const observe = withTrace({ history: 3 });`,
    `const bare = { startTimeout: 5 };`,
    `export const first = keyedData({ label: "e.first", ${key} });`,
    `export const shadow = (keyedData: number) => keyedData + keyedData2;`,
    `export const items = keyedData3({`,
    `  label: "e.items",`,
    `  ${key},`,
    `});`,
    `export const rows = named.keyedData({ label: "e.rows", ${key} });`,
    `export const made = createScope({ observe: withTrace(make()) });`,
    `export const held = createScope({ observe: withTrace(config) });`,
    `export const kept = createScope({ observe });`,
    `export const quiet = createScope(bare);`,
    `export const inner = quiet.session({ observe: withTrace({ history: 4 }) }, () => 1);`,
  ],
};

/** Values of no known type, a spread beside a member, and a `mode` in a variable. */
const loose = {
  "src/loose.ts": [
    `import { createScope, data, operation } from "@tinkered/core";`,
    ``,
    `declare const any: any;`,
    `const cells = { label: "l.cells", mode: "keyed" as const, ${key} };`,
    `const mode = "keyed" as const;`,
    `const base = { observe: { history: 1 } };`,
    `const none = {};`,
    `const op = operation({ label: "l.op", run: () => 1 });`,
    `export const scope = createScope();`,
    `export const untyped = data(any);`,
    `export const mixed = data({ ...cells, label: "l.mixed" });`,
    `export const open = data({ label: "l.open", mode, ${key} });`,
    `export const spread = createScope({ ...base });`,
    `export const unsure = createScope({ observe: any });`,
    `export const short = ((observe: any) => createScope({ observe }))(any);`,
    `export const ran = scope.controller(op).run(none);`,
  ],
};

/** A fresh app with these files, on Core's `node_modules`. */
function appOf(files: Record<string, string[]>) {
  const folder = mkdtempSync(join(tmpdir(), "tinker-size-split-"));
  folders.push(folder);
  symlinkSync(at("node_modules"), join(folder, "node_modules"));

  const tsconfig = {
    extends: at("base/tsconfig.json"),
    compilerOptions: { target: "esnext", module: "esnext", moduleResolution: "bundler" },
    include: ["src"],
  };
  const all = {
    "package.json": [JSON.stringify({ name: "app", private: true, type: "module" })],
    "tsconfig.json": [JSON.stringify(tsconfig)],
    ...files,
  };
  for (const [path, lines] of Object.entries(all)) {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), lines.join("\n"));
  }
  return folder;
}

/** A run of the 0.64.0 CLI: no notice, no registry, the test's own `PATH`. */
const self = { version: "0.64.0", env: { PATH: process.env.PATH }, registry: "data:,", now: 0 };

const upgrade = (folder: string) => main(["upgrade", folder, "--from", "0.62.0"], "/", self);

/** Each file's text after a run, and what TypeScript says of the app. */
const textsOf = (folder: string, files: Record<string, string[]>) => ({
  texts: Object.fromEntries(
    Object.keys(files).map((path) => [path, readFileSync(join(folder, path), "utf8").split("\n")]),
  ),
  tsc: spawnSync(at("node_modules/.bin/tsc"), ["--noEmit", "-p", folder], { encoding: "utf8" })
    .stdout,
});

const next = "Next: run `tinker check --write`, then read the diff.";

test(
  "a barrel's data and resource become Core's own keyed calls, and the app type-checks",
  { timeout: 60_000 },
  () => {
    const folder = appOf(barrel);

    const { code, out } = upgrade(folder);

    expect(textsOf(folder, barrel)).toEqual({ texts: barrelAfter, tsc: "" });
    expect(out).toBe(`codemod 0.64.0 size-split: 1 file\n${next}\n`);
    expect(code).toBe(0);
  },
);

test("the rewritten barrel resource is keyed when the app runs", { timeout: 60_000 }, async () => {
  const folder = appOf(barrel);
  upgrade(folder);

  const { cached } = await import(join(folder, "src/use.ts"));

  expect(typeof cached).toBe("function");
});

test(
  "an app's own packages/core is not Core: no rewrite, no import, no place left",
  { timeout: 60_000 },
  () => {
    const folder = appOf(local);

    const { code, out } = upgrade(folder);

    expect(textsOf(folder, local)).toEqual({ texts: local, tsc: "" });
    expect(out).toBe(`codemod 0.64.0 size-split: 0 files\n${next}\n`);
    expect(code).toBe(0);
  },
);

const whyData = 'call keyedData if mode is "keyed", and drop mode';

/** Each place in `src/hand.ts` left to the writer, by the start of its line, with what to do. */
const left = [
  ["export const keyed", 'call keyedData if mode is "keyed", and drop mode'],
  ["export const spread", 'call keyedData if mode is "keyed", and drop mode'],
  ["export const counted", 'call keyedResource if it has config or mode "keyed", and drop mode'],
  ["export const on", "set serve: withRemoteDataServer() where serve is true"],
  ["export const a", "declare the run with operation({ label, ... })"],
  ["export const b", "declare the run with operation({ label, ... })"],
  ["export const c", "declare the run with operation({ label, ... })"],
].map(([start, why]) => {
  const line = hand["src/hand.ts"].findIndex((each) => each.startsWith(`${start} `)) + 1;
  return `src/hand.ts:${line} size-split: rewrite by hand: ${why}`;
});

test(
  "options in a variable, a spread, and a run method are each named with what to do, twice",
  { timeout: 60_000 },
  () => {
    const folder = appOf(hand);
    const first = upgrade(folder);

    const again = upgrade(folder);

    const tail = `codemod 0.64.0 size-split: 0 files, 7 places to rewrite by hand\n${next}\n`;
    expect([first.out, again.out]).toEqual([
      `${left.join("\n")}\n${tail}`,
      `${left.join("\n")}\n${tail}`,
    ]);
    expect(textsOf(folder, hand).texts).toEqual(hand);
  },
);

test(
  "an import of its own, a shadowed name, a named barrel and a value in a variable are each rewritten",
  { timeout: 60_000 },
  () => {
    const folder = appOf(edges);

    const { code, out } = upgrade(folder);

    expect(textsOf(folder, edges)).toEqual({ texts: edgesAfter, tsc: "" });
    expect(out).toBe(`codemod 0.64.0 size-split: 1 file\n${next}\n`);
    expect(code).toBe(0);
  },
);

/** Each place in `src/loose.ts` left to the writer, by the start of its line, with what to do. */
const leftLoose = [
  ["export const untyped", whyData],
  ["export const mixed", whyData],
  ["export const open", whyData],
  ["export const spread", "wrap observe in withTrace(...)"],
  ["export const unsure", "wrap observe in withTrace(...)"],
  ["export const short", "wrap observe in withTrace(...)"],
].map(([start, why]) => {
  const line = loose["src/loose.ts"].findIndex((each) => each.startsWith(`${start} `)) + 1;
  return `src/loose.ts:${line} size-split: rewrite by hand: ${why}`;
});

test(
  "a value of no known type, a spread beside a member and a mode in a variable are left, not a plain run",
  { timeout: 60_000 },
  () => {
    const folder = appOf(loose);

    const { out } = upgrade(folder);

    const tail = `codemod 0.64.0 size-split: 0 files, 6 places to rewrite by hand\n${next}\n`;
    expect(out).toBe(`${leftLoose.join("\n")}\n${tail}`);
    expect(textsOf(folder, loose).texts).toEqual(loose);
  },
);
