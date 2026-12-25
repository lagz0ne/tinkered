import { mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterAll, expect, test } from "vitest";

import { main } from "@/index";

/** This package's `node_modules`: an app links it, so it has `vp` and `zod`. */
const modules = fileURLToPath(new URL("../node_modules", import.meta.url));

const folders: string[] = [];

afterAll(() => {
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});

/**
 * A page with no tsconfig and no lint config: only Tinker's own stages run. Its `node_modules`
 * links each of this package's, and holds each planted package: its name, and its `index.js`.
 */
function appOf(files: Record<string, string>, packages: Record<string, string> = {}) {
  const folder = mkdtempSync(join(tmpdir(), "tinker-budget-"));
  folders.push(folder);
  mkdirSync(join(folder, "node_modules"));
  for (const name of readdirSync(modules)) {
    if (name === ".vite-temp") continue;
    symlinkSync(join(modules, name), join(folder, "node_modules", name));
  }
  const planted = Object.entries(packages).flatMap(([name, code]): [string, string][] => [
    [`node_modules/${name}/package.json`, JSON.stringify({ name })],
    [`node_modules/${name}/index.js`, code],
  ]);

  const all = {
    "package.json": JSON.stringify({ name: "app", private: true, type: "module" }),
    "cmds/index.html": `<script type="module" src="./main.js"></script>`,
    ...Object.fromEntries(planted),
    ...files,
  };
  for (const [path, text] of Object.entries(all)) {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), text);
  }
  return folder;
}

const limited = (entry: string, limit: string) =>
  JSON.stringify({ budgets: { [entry]: { limit, reason: "a test" } } });

/** 24,000 characters that gzip cannot fold: the same seed gives the same text. */
const noise = (() => {
  let seed = 7;
  const words = Array.from({ length: 3000 }, () => {
    seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
    return seed.toString(16).padStart(8, "0");
  });
  return words.join("");
})();

/** A module of 24 KB. */
const heavy = `export const heavy = ${JSON.stringify(noise)};\n`;

const page = `<script type="module" src="./main.ts"></script>`;

/**
 * The packages of the notes app, one per line of its block, each a size of its own so the
 * order is fixed. `outer` brings `inner` and `spare`, `router` brings `store`, and `loader`
 * loads `lazyinner` by `import()`; `split` and `tiny2` also have a module only an `import()`
 * loads, and `topbig` a sub-path.
 */
const notesPackages = {
  topbig: `export const top = "${noise.slice(0, 24_000)}";\n`,
  effectbig: `globalThis.effect = "${noise.slice(0, 20_000)}";\n`,
  rebig: `export const rebig = "${noise.slice(0, 16_000)}";\n`,
  compbig: `export default "${noise.slice(0, 12_000)}";\n`,
  unitbig: `export const render = (x) => x + "${noise.slice(0, 10_000)}";\n`,
  router: `import { Store } from "store";\nexport const route = Store + "${noise.slice(0, 9000)}";\n`,
  outer: [
    `import { inner } from "inner";`,
    `import { spare } from "spare";`,
    `export const outer = inner + spare + "${noise.slice(0, 8000)}";`,
  ].join("\n"),
  inner: `export const inner = "${noise.slice(0, 6000)}";\n`,
  spare: `export const spare = "${noise.slice(0, 5000)}";\n`,
  store: `export const Store = "${noise.slice(0, 4500)}";\n`,
  lazybig: `export const big = "${noise.slice(0, 7000)}";\n`,
  loader: `export const load = () => import("lazyinner");\n`,
  lazyinner: `export const deep = "${noise.slice(0, 200)}";\n`,
  tiny1: `export function tiny1(x) { return [x, "tiny one"].join(" "); }\n`,
  tiny2: `export function tiny2(x) { return [x, "tiny two"].join(" "); }\n`,
  split: `export const part = "part";\n`,
};

/**
 * The notes app: each where (ADR 0199 decision 4) and each lazy word, read from its files.
 * Lines 20 to 22 of `main.ts` are `import()`s outside a lazy module. `alert` has no literal
 * label, so its `const` names it. `again.ts` imports `spare` and never uses it. A listener's
 * parameter `draw` in `notes.ts` hides the import of that name.
 */
const notesFiles = {
  "tinker.json": limited("cmds/index.html", "10 KB"),
  "cmds/index.html": page,
  "cmds/main.ts": [
    `import "effectbig";`,
    `import comp from "compbig";`,
    `import * as outerNs from "outer";`,
    `import { load } from "loader";`,
    `import { route } from "router";`,
    `import { part } from "split";`,
    `import { tiny1 } from "tiny1";`,
    `import { tiny2 } from "tiny2";`,
    `import { top } from "topbig";`,
    `import type { Inner } from "inner";`,
    `import { again } from "./again";`,
    `import { later, lazyBig } from "./lazy";`,
    `import { alert, archive, keys, preview, publish, render, sink, stock } from "./notes";`,
    `import { third } from "./third";`,
    `import { reexported } from "../tinker/reexport";`,
    `document.body.append(top, outerNs.outer, part, tiny1("a"), tiny2("b"), again, third);`,
    `document.body.append(route, reexported);`,
    `document.addEventListener("click", () => document.body.append(comp));`,
    `document.addEventListener("blur", load);`,
    `document.addEventListener("keydown", () => import("split/extra"));`,
    `document.addEventListener("keyup", () => import("tiny2/extra"));`,
    `document.addEventListener("focus", () => import("lazybig"));`,
    `Object.assign(globalThis, { alert, archive, keys, preview, publish, render, sink, stock });`,
    `Object.assign(globalThis, { later, lazyBig });`,
  ].join("\n"),
  "cmds/again.ts": [
    `import { type Inner } from "inner";`,
    `import { spare } from "spare";`,
    `import { top } from "topbig";`,
    `export const again = top.slice(0, 1);`,
  ].join("\n"),
  "cmds/third.ts": `import { tail } from "topbig/tail";\nexport const third = tail;\n`,
  "tinker/reexport.ts": `export { rebig as reexported } from "rebig";\n`,
  "cmds/notes.ts": [
    `import { capsule, operation } from "@tinkered/core";`,
    `import { Store } from "store";`,
    `import { render as draw } from "unitbig";`,
    `type Draw = typeof draw;`,
    `document.addEventListener("copy", (draw) => draw);`,
    `export const keys = { draw: globalThis.draw };`,
    `export const preview = operation({ label: "notes.preview", run: () => draw("p") });`,
    `export const publish = operation({ label: "notes.publish", run: () => draw("q") });`,
    `export const render = operation({ label: "notes.render", run: () => draw("r") });`,
    `export const archive = operation({ label: "notes.archive", run: () => draw("a") });`,
    `export const alert = operation({ label: \`notes.\${"alert"}\`, run: () => draw("s") });`,
    `export const sink = capsule({ label: "jobs.sink", hooks: { start: () => draw("h") } });`,
    `export const stock = operation({ label: "notes.stock", run: () => Store });`,
  ].join("\n"),
  "cmds/lazy.ts": [
    `import { resource } from "@tinkered/core";`,
    `export const lazyBig = resource({`,
    `  label: "notes.big",`,
    `  factory: async () => {`,
    `    const { big } = await import("lazybig");`,
    `    return { big };`,
    `  },`,
    `});`,
    `export const later = resource({ label: "notes.later", factory: () => import("./later") });`,
  ].join("\n"),
  "cmds/later.ts": `export const later = "${noise.slice(0, 1500)}";\n`,
  "node_modules/split/extra.js": `export const extra = "${noise.slice(0, 5000)}";\n`,
  "node_modules/tiny2/extra.js": `export const extra = "extra";\n`,
  "node_modules/topbig/tail.js": `export const tail = "tail";\n`,
};

const ranOf = (out: string) => out.split("\n").find((line) => line.startsWith("ran:"));

test(
  "a page under the default 170 KB names its start size on the ran line",
  { timeout: 60_000 },
  () => {
    const folder = appOf({ "cmds/main.js": `document.body.append("hi");\n` });

    const { code, out } = main(["check", folder], "/");

    expect(ranOf(out)).toMatch(/^ran: rules \(0 files\), budget \(cmds\/index\.html 0\.\d KB\)$/);
    expect(code).toBe(2);
    expect(out).toMatch(
      /\nstart cmds\/index\.html 0\.\d KB gzip of 170 KB\n {2}\(app\) \d+\.\d KB\ntinker check: not done\./,
    );
  },
);

test(
  "the facts say where each package is used and who loads each lazy one, and fail nothing",
  { timeout: 60_000 },
  () => {
    const folder = appOf(notesFiles, notesPackages);

    const { code, out } = main(["check", folder, "--write"], "/");
    const lines = out.split("\n");
    const block = lines.slice(
      lines.findIndex((line) => line.startsWith("start ")),
      -3,
    );

    expect(code).toBe(1);
    expect(lines[0]).toMatch(/^cmds\/index\.html:1 tinker\/budget start /);
    expect(block.filter((line) => !line.startsWith("  (app) "))).toEqual([
      expect.stringMatching(/^start cmds\/index\.html \d+\.\d KB gzip of 10 KB$/),
      expect.stringMatching(/^ {2}topbig \d+\.\d KB, top level in 3 files: stays$/),
      expect.stringMatching(/^ {2}effectbig \d+\.\d KB, top level: stays$/),
      expect.stringMatching(/^ {2}rebig \d+\.\d KB, top level: stays$/),
      expect.stringMatching(/^ {2}compbig \d+\.\d KB, in components: stays$/),
      expect.stringMatching(
        /^ {2}unitbig \d+\.\d KB, in alert, jobs\.sink, notes\.archive, 3 more: can be lazy$/,
      ),
      expect.stringMatching(/^ {2}router \d+\.\d KB, top level: stays$/),
      expect.stringMatching(/^ {2}outer \d+\.\d KB, top level: stays$/),
      expect.stringMatching(/^ {2}inner \d+\.\d KB, with another package: stays$/),
      expect.stringMatching(/^ {2}spare \d+\.\d KB, top level: stays$/),
      expect.stringMatching(/^ {2}store \d+\.\d KB, in notes\.stock, with another package: stays$/),
      expect.stringMatching(/^ {2}4 more under 4 KB: 0\.\d KB$/),
      "lazy cmds/index.html",
      expect.stringMatching(/^ {2}lazybig \d+\.\d KB, by cmds\/main\.ts:22, notes\.big$/),
      expect.stringMatching(/^ {2}split \d+\.\d KB, by cmds\/main\.ts:20: also at start$/),
      expect.stringMatching(/^ {2}lazyinner 0\.\d KB, by loader: small$/),
      expect.stringMatching(/^ {2}tiny2 0\.\d KB, by cmds\/main\.ts:21: small, also at start$/),
    ]);
    expect(block.filter((line) => line.startsWith("  (app) "))).toHaveLength(2);
    expect(lines.slice(-3)).toEqual([
      "tinker check: budget failed.",
      "Next: fix each finding, then run `tinker check` again.",
      "",
    ]);
  },
);

test("--json gives the same facts as data", { timeout: 60_000 }, () => {
  const folder = appOf(
    {
      "cmds/index.html": page,
      "cmds/main.ts": [
        `import { top } from "topbig";`,
        `document.body.append(top);`,
        `document.addEventListener("click", () => import("./later"));`,
      ].join("\n"),
      "cmds/later.ts": `export const later = "later";\n`,
    },
    { topbig: `export const top = "${noise.slice(0, 8000)}";\n` },
  );

  const { code, out } = main(["check", folder, "--json"], "/");

  expect(code).toBe(2);
  expect(JSON.parse(out).facts).toEqual([
    {
      entry: "cmds/index.html",
      bytes: expect.any(Number),
      unit: "gzip",
      limit: "170 KB",
      start: [
        { name: "topbig", bytes: expect.any(Number), where: "top level", word: "stays" },
        { name: "(app)", bytes: expect.any(Number) },
      ],
      lazy: [{ name: "(app)", bytes: expect.any(Number), by: [], small: true, atStart: true }],
    },
  ]);
});

test(
  "a page over its limit fails the budget stage with its size and its biggest package",
  { timeout: 60_000 },
  () => {
    const folder = appOf({
      "tinker.json": limited("cmds/index.html", "10 KB"),
      "cmds/main.js": `import { heavy } from "./heavy.js";\ndocument.body.append(heavy);\n`,
      "cmds/heavy.js": heavy,
    });

    const { code, out } = main(["check", folder], "/");

    expect(code).toBe(1);
    expect(out.split("\n")[0]).toMatch(
      /^cmds\/index\.html:1 tinker\/budget start \d+\.\d KB gzip, over 10 KB; most \(raw\): \(app\) \d+\.\d KB$/,
    );
    expect(ranOf(out)).toMatch(/budget \(cmds\/index\.html \d+\.\d KB, 1 finding\)$/);
    expect(out).toContain("\ntinker check: budget failed.\n");
  },
);

test("a chunk that only an import() reaches is not start code", { timeout: 60_000 }, () => {
  const folder = appOf({
    "tinker.json": limited("cmds/index.html", "10 KB"),
    "cmds/main.js": `document.onclick = () => import("./heavy.js").then(({ heavy }) => heavy);\n`,
    "cmds/heavy.js": heavy,
  });

  const { out } = main(["check", folder], "/");

  expect(ranOf(out)).toMatch(/budget \(cmds\/index\.html \d\.\d KB\)$/);
});

test("a listed cmd counts each package it bundles, minified", { timeout: 60_000 }, () => {
  const folder = appOf({
    "tinker.json": limited("cmds/tool.ts", "1 KB"),
    "cmds/main.js": `document.body.append("hi");\n`,
    "cmds/tool.ts": `import { z } from "zod";\nconsole.log(z.string().parse(process.argv[2]));\n`,
  });

  const { code, out } = main(["check", folder], "/");

  expect(code).toBe(1);
  expect(out.split("\n")[0]).toMatch(
    /^cmds\/tool\.ts:1 tinker\/budget start \d+\.\d KB min, over 1 KB; most \(raw\): zod /,
  );
});

test("a budget for a file that is not there, or a limit not in KB, is a bad config", () => {
  const missing = appOf({ "tinker.json": limited("cmds/gone.ts", "10 KB") });
  const unit = appOf({ "tinker.json": limited("cmds/index.html", "170kb") });

  const gone = main(["check", missing], "/");
  const bad = main(["check", unit], "/");

  expect(gone).toEqual({
    code: 2,
    out: "",
    err: "tinker.json: budgets names cmds/gone.ts, which is not there\n",
  });
  expect(bad.code).toBe(2);
  expect(bad.err).toMatch(/^tinker\.json: `budgets` maps/);
});
