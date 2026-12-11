import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { afterAll, expect, test } from "vite-plus/test";

import { check } from "@/index";

const folders: string[] = [];

afterAll(() => {
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});

/** Check a fresh app folder that holds only these files; answer every finding of every rule. */
function findings(files: Record<string, string | string[]>) {
  const folder = mkdtempSync(join(tmpdir(), "tinker-module-"));
  folders.push(folder);
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), typeof text === "string" ? text : text.join("\n"));
  }

  return check(folder).findings.map(
    ({ path, line, rule, what }) => `${path}:${line} ${rule} ${what}`,
  );
}

/** What a lazy module of an outside module in another shape says. */
const shape = (at: string, path: string) =>
  `${at} tinker/module \`import("${path}")\`: a lazy module takes names: \`const { a } = await import("${path}"); return { a };\``;

/** What a lazy module in the one shape says when it has `depends` beside it. */
const withDepends = (at: string, path: string) =>
  `${at} tinker/module \`import("${path}")\`: a lazy module has no \`depends\`: \`const { a } = await import("${path}"); return { a };\``;

/** What a load anywhere else in a unit body says. */
const elsewhere = (at: string, call: string) =>
  `${at} tinker/module \`${call}\` in a unit body: take the module from a lazy module in \`depends\``;

const core = `import { capsule, operation, resource } from "@tinkered/core";`;

/** A resource on one line, so its line in a file is its place in the list. */
const lazy = (label: string, factory: string) =>
  `export const ${label} = resource({ label: "${label}", factory: ${factory} });`;

test("a lazy module that takes names passes, as an async arrow, function or method", () => {
  const found = findings({
    "src/a.ts": [
      core,
      lazy(
        "picked",
        `async () => { const { object, default: z } = await import("zod/mini"); return { z, object }; }`,
      ),
      lazy("fn", `async function () { const { a } = await import("lib-fn"); return { a }; }`),
      `export const method = resource({ label: "method", async factory() { const { a } = await import("lib-method"); return { a }; } });`,
    ],
  });

  expect(found).toEqual([]);
});

test("an outside import in a factory of any other shape is one finding, at the import", () => {
  const found = findings({
    "src/a.ts": [
      core,
      lazy("whole", `() => import("lib-whole")`),
      lazy("then", `() => import("lib-then").then((m) => ({ a: m.default.a }))`),
      lazy("ns", `async () => { const m = await import("lib-ns"); return m; }`),
      lazy(
        "rest",
        `async () => { const { a, ...more } = await import("lib-rest"); return { a, more }; }`,
      ),
      lazy("value", `async () => { const { a = 1 } = await import("lib-value"); return { a }; }`),
      lazy(
        "nested",
        `async () => { const { a: { b } } = await import("lib-nested"); return { b }; }`,
      ),
      lazy("rename", `async () => { const { a: b } = await import("lib-rename"); return { b }; }`),
      lazy("rebind", `async () => { let { a } = await import("lib-let"); return { a }; }`),
      lazy("two", `async () => { const { a } = await import("lib-two"), b = 1; return { a, b }; }`),
      lazy("unawaited", `async () => { const { then } = import("lib-await"); return { then }; }`),
      lazy(
        "three",
        `async () => { const { a } = await import("lib-three"); void a; return { a }; }`,
      ),
      lazy("expr", `async () => (await import("lib-expr")).a`),
      lazy(
        "missing",
        `async () => { const { a, b } = await import("lib-missing"); return { a }; }`,
      ),
      lazy("keyed", `async () => { const { a } = await import("lib-keyed"); return { a, b: a }; }`),
      lazy("twice", `async () => { const { a, b } = await import("lib-twice"); return { a, a }; }`),
      lazy("other", `async () => { const { a, b } = await import("lib-other"); return { a, c }; }`),
      lazy("list", `async () => { const { a } = await import("lib-list"); return [a]; }`),
      lazy("noReturn", `async () => { const { a } = await import("lib-log"); globalThis.a = a; }`),
      lazy("bare", `async () => { const { a } = await import("lib-bare"); return; }`),
      lazy("required", `() => { require("lib-x"); return import("lib-req"); }`),
      `export const deps = resource({ label: "deps", depends: { whole }, factory: async () => { const { a } = await import("lib-deps"); return { a }; } });`,
      `export const pair = resource({ label: "pair", factory: async () => {`,
      `  const { a } = await import("lib-first");`,
      `  const { b } = await import("lib-second");`,
      `  return { a, b };`,
      `} });`,
    ],
  });

  const paths = [
    "whole",
    "then",
    "ns",
    "rest",
    "value",
    "nested",
    "rename",
    "let",
    "two",
    "await",
    "three",
    "expr",
    "missing",
    "keyed",
    "twice",
    "other",
    "list",
    "log",
    "bare",
    "req",
  ];
  expect(found).toEqual([
    ...paths.map((path, index) => shape(`src/a.ts:${index + 2}`, `lib-${path}`)),
    withDepends("src/a.ts:22", "lib-deps"),
    shape("src/a.ts:24", "lib-first"),
  ]);
});

test("a lazy module of an own module is the whole import; an own import in another shape is a finding", () => {
  const found = findings({
    "src/a.ts": [
      core,
      lazy("schemas", `() => import("./schemas")`),
      lazy("tinkerPath", `() => import("~/x")`),
      lazy("srcPath", `() => import("@/y")`),
      lazy("member", `async () => (await import("./own")).a`),
      `export const deps = resource({ label: "deps", depends: { schemas }, factory: () => import("./deps") });`,
      lazy("named", `async () => { const { a } = await import("./named"); return { a }; }`),
    ],
  });

  expect(found).toEqual([
    elsewhere("src/a.ts:5", `import("./own")`),
    elsewhere("src/a.ts:6", `import("./deps")`),
    elsewhere("src/a.ts:7", `import("./named")`),
  ]);
});

test("import(), require or createRequire anywhere else in a unit body is a finding", () => {
  const found = findings({
    "src/a.ts": [
      core,
      `export const load = operation({ label: "load", run: async () => (await import("lib-run")).a });`,
      lazy("dynamic", `() => import(process.env.LIB ?? "")`),
      lazy("inner", `() => [1].map(() => require("lib-inner"))`),
      `export const hooked = capsule({ label: "hooked", hooks: { start: () => { createRequire(import.meta.url); } } });`,
      `export const other = resource({ label: "other", factory: () => 1, dispose: async () => { const { a } = await import("lib-option"); return { a }; } });`,
    ],
  });

  expect(found).toEqual([
    elsewhere("src/a.ts:2", `import("lib-run")`),
    elsewhere("src/a.ts:3", `import(process.env.LIB ?? "")`),
    elsewhere("src/a.ts:4", `require("lib-inner")`),
    elsewhere("src/a.ts:5", "createRequire(import.meta.url)"),
    elsewhere("src/a.ts:6", `import("lib-option")`),
  ]);
});

test("code outside a unit body is not read: a top-level lazy page, a top-level await, a component", () => {
  const found = findings({
    "src/page.tsx": [
      `import { lazy } from "react";`,
      `export const Page = lazy(() => import("./page-body"));`,
      `export const data = await import("lib-top");`,
      `export function View() {`,
      `  return <button onClick={() => import("lib-click")}>go</button>;`,
      `}`,
    ],
  });

  expect(found).toEqual([]);
});

test("a second lazy module for one path is a finding that names the first", () => {
  const zod = (label: string, name: string) =>
    lazy(
      label,
      `async () => { const { ${name} } = await import("zod/mini"); return { ${name} }; }`,
    );

  const found = findings({
    "src/a.ts": [core, zod("first", "object"), lazy("x", `() => import("@/x")`)],
    "src/b.ts": [
      core,
      zod("again", "string"),
      lazy("xAgain", `() => import("./x")`),
      zod("third", "number"),
    ],
    "src/c/d.ts": [
      core,
      lazy("otherX", `() => import("./x")`),
      zod("far", "boolean"),
      lazy("up", `() => import("../x")`),
    ],
  });

  expect(found).toEqual([
    'src/b.ts:2 tinker/module a second lazy module for "zod/mini": the first is at src/a.ts:2; depend on that one',
    'src/b.ts:3 tinker/module a second lazy module for "./x": the first is at src/a.ts:3; depend on that one',
    'src/b.ts:4 tinker/module a second lazy module for "zod/mini": the first is at src/a.ts:2; depend on that one',
    'src/c/d.ts:3 tinker/module a second lazy module for "zod/mini": the first is at src/a.ts:2; depend on that one',
    'src/c/d.ts:4 tinker/module a second lazy module for "../x": the first is at src/a.ts:3; depend on that one',
  ]);
});

test("a gap row allows a lazy module that takes the whole library", () => {
  const found = findings({
    "tinker.json": JSON.stringify({ gaps: "gaps.md" }),
    "gaps.md": [
      "# Gaps",
      "",
      "## G1: the TypeScript API as a whole",
      "",
      "- Status: open",
      "- Lines: 1",
      "",
    ],
    "src/a.ts": [core, "// tinker-gap: G1", lazy("ts", `() => import("typescript-api")`)],
  });

  expect(found).toEqual([]);
});

test("tinker/plain reads a library through either shape; the old one gets only the tinker/module finding", () => {
  const found = findings({
    "src/kit.ts": [
      core,
      "",
      `const kit = resource({ label: "module:kit", factory: async () => { const { make, Client } = await import("kit"); return { make, Client }; } });`,
      `const old = resource({ label: "module:old", factory: () => import("old-kit") });`,
      "",
      "export const use = operation({",
      '  label: "use",',
      "  depends: { kit, old },",
      "  run: ({ kit, old }) => {",
      "    const { make } = kit;",
      "    return [kit.make({ start: () => 1 }), make({ start: () => 2 }), new kit.Client({ start: () => 3 }), old.make({ start: () => 4 })];",
      "  },",
      "});",
    ],
  });

  expect(found).toEqual([shape("src/kit.ts:4", "old-kit")]);
});

test("a library through a lazy module of a third shape gets only the tinker/module finding", () => {
  const found = findings({
    "src/kit.ts": [
      core,
      lazy("thenKit", `() => import("then-kit").then((m) => ({ make: m.make }))`),
      lazy("nsKit", `async () => { const m = await import("ns-kit"); return m; }`),
      "",
      "export const use = operation({",
      '  label: "use",',
      "  depends: { thenKit, nsKit },",
      "  run: ({ thenKit, nsKit }) => [thenKit.make({ start: () => 1 }), nsKit.make({ start: () => 2 })],",
      "});",
    ],
  });

  expect(found).toEqual([shape("src/kit.ts:2", "then-kit"), shape("src/kit.ts:3", "ns-kit")]);
});

test("the site's four lazy modules: the old shapes are findings, the new ones pass", () => {
  const old = findings({
    "src/a.ts": [
      core,
      lazy(
        "sdk",
        `() => import("@stackblitz/sdk").then((m) => ({ openProject: m.default.openProject }))`,
      ),
      lazy("typescript", `() => import("typescript-api")`),
      lazy("esbuild", `() => import("esbuild-wasm")`),
      `export const workerThreads = resource({ label: "module:node:worker_threads", target: "scope", factory: () => import("node:worker_threads") });`,
    ],
  });
  const now = findings({
    "src/a.ts": [
      core,
      lazy(
        "stackblitzSdk",
        `async () => { const { default: blitz } = await import("@stackblitz/sdk"); return { blitz }; }`,
      ),
      lazy(
        "typescript",
        `async () => { const { createLanguageService, Extension, JsxEmit, ModuleKind, ScriptSnapshot, ScriptTarget } = await import("typescript-api"); return { createLanguageService, Extension, JsxEmit, ModuleKind, ScriptSnapshot, ScriptTarget }; }`,
      ),
      lazy(
        "esbuild",
        `async () => { const { build, initialize } = await import("esbuild-wasm"); return { build, initialize }; }`,
      ),
      `export const workerThreads = resource({ label: "module:node:worker_threads", target: "scope", factory: async () => { const { Worker } = await import("node:worker_threads"); return { Worker }; } });`,
    ],
  });

  expect(old).toEqual([
    shape("src/a.ts:2", "@stackblitz/sdk"),
    shape("src/a.ts:3", "typescript-api"),
    shape("src/a.ts:4", "esbuild-wasm"),
    shape("src/a.ts:5", "node:worker_threads"),
  ]);
  expect(now).toEqual([]);
});
