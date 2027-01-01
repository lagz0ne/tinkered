import { execFileSync } from "node:child_process";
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

const configs = {
  "package.json": JSON.stringify({ name: "app", private: true, type: "module" }),
  "tsconfig.json": JSON.stringify({
    extends: at("base/tsconfig.json"),
    compilerOptions: { target: "esnext", module: "esnext", moduleResolution: "bundler" },
    include: ["src"],
  }),
};

const key = `key: (x: { id: string }) => ({ id: x.id })`;

/** Each file before the codemod, and after it: the same text where nothing is to do. */
const files: Record<string, { what: string; before: string[]; after?: string[] }> = {
  "src/board.ts": {
    what: "Core's own calls and options move; names go to the main entry's import",
    before: [
      `import { memory } from "@tinkered/core/testing";`,
      `import { createScope, data, remoteData } from "@tinkered/core";`,
      ``,
      `export const items = data({ label: "items", mode: "keyed", ${key} });`,
      `export const board = remoteData({ items });`,
      `export const scope = createScope({ capsules: [board({ serve: true }), memory], observe: { history: 50 } });`,
    ],
    after: [
      `import { memory } from "@tinkered/core/testing";`,
      `import { createScope, data, remoteData, keyedData, withRemoteDataServer, withTrace } from "@tinkered/core";`,
      ``,
      `export const items = keyedData({ label: "items", ${key} });`,
      `export const board = remoteData({ items });`,
      `export const scope = createScope({ capsules: [board({ serve: withRemoteDataServer() }), memory], observe: withTrace({ history: 50 }) });`,
    ],
  },
  "src/plain.ts": {
    what: "a serve and an observe that no Core API owns stay, in a file that imports Core",
    before: [
      `import { createScope } from "@tinkered/core";`,
      ``,
      `const listen = (options: { serve: boolean; observe: { port: number } }) => options;`,
      `export const server = { serve: true, observe: { port: 1 } };`,
      `export const both = [listen({ serve: true, observe: { port: 2 } }), createScope()];`,
    ],
  },
  "src/names.ts": {
    what: "a local name the import would take gets a free alias, used at each call",
    before: [
      `import { createScope, data } from "@tinkered/core";`,
      ``,
      `const keyedData = "mine";`,
      `const withTrace = (n: number) => n;`,
      `export const items = data({ label: "names", mode: "keyed", ${key} });`,
      `export const scope = createScope({ observe: { history: 1 } });`,
      `export const mine = [keyedData, withTrace(1)];`,
    ],
    after: [
      `import { createScope, data, keyedData as keyedData2, withTrace as withTrace2 } from "@tinkered/core";`,
      ``,
      `const keyedData = "mine";`,
      `const withTrace = (n: number) => n;`,
      `export const items = keyedData2({ label: "names", ${key} });`,
      `export const scope = createScope({ observe: withTrace2({ history: 1 }) });`,
      `export const mine = [keyedData, withTrace(1)];`,
    ],
  },
  "src/alias.ts": {
    what: "an alias of a Core import is read, and a wrapped observe stays",
    before: [
      `import { createScope as make, data as cell, withTrace as traced } from "@tinkered/core";`,
      ``,
      `export const items = cell({ label: "alias", mode: "keyed", ${key} });`,
      `export const a = make({ observe: { history: 1 } });`,
      `export const b = make({ observe: traced({ history: 2 }) });`,
    ],
    after: [
      `import { createScope as make, data as cell, withTrace as traced, keyedData } from "@tinkered/core";`,
      ``,
      `export const items = keyedData({ label: "alias", ${key} });`,
      `export const a = make({ observe: traced({ history: 1 }) });`,
      `export const b = make({ observe: traced({ history: 2 }) });`,
    ],
  },
  "src/shadow.ts": {
    what: "a local that shadows a Core name is no Core call",
    before: [
      `import { data } from "@tinkered/core";`,
      ``,
      `export const own = (data: (options: object) => object) => data({ mode: "keyed" });`,
      `export const cells = [data];`,
    ],
  },
  "src/space.ts": {
    what: "a Core namespace keeps its calls; a type-only import takes no value name",
    before: [
      `import type { Scope } from "@tinkered/core";`,
      `import * as core from "@tinkered/core";`,
      ``,
      `export const items = core.data({ label: "space", mode: "keyed", ${key} });`,
      `export const scope = core.createScope({ observe: { history: 1 } });`,
      `export type Root = Scope.Handle;`,
    ],
    after: [
      `import type { Scope } from "@tinkered/core";`,
      `import * as core from "@tinkered/core";`,
      `import { withTrace } from "@tinkered/core";`,
      ``,
      `export const items = core.keyedData({ label: "space", ${key} });`,
      `export const scope = core.createScope({ observe: withTrace({ history: 1 }) });`,
      `export type Root = Scope.Handle;`,
    ],
  },
  "src/shapes.ts": {
    what: "a shorthand or a plain variable is wrapped; a wrapped one stays; an unknown one is left",
    before: [
      `import { createScope, withTrace } from "@tinkered/core";`,
      ``,
      `const observe = { history: 1 };`,
      `const traced = withTrace({ history: 2 });`,
      `declare const anything: any;`,
      `const options = { observe: { history: 3 } };`,
      `export const a = createScope({ observe });`,
      `export const b = createScope({ observe: traced });`,
      `export const c = createScope({ observe: anything });`,
      `export const d = createScope(options);`,
    ],
    after: [
      `import { createScope, withTrace } from "@tinkered/core";`,
      ``,
      `const observe = { history: 1 };`,
      `const traced = withTrace({ history: 2 });`,
      `declare const anything: any;`,
      `const options = { observe: { history: 3 } };`,
      `export const a = createScope({ observe: withTrace(observe) });`,
      `export const b = createScope({ observe: traced });`,
      `export const c = createScope({ observe: anything });`,
      `export const d = createScope(options);`,
    ],
  },
  "src/install.ts": {
    what: "a board from another file is still Core's; a serve flag is left",
    before: [
      `import { board } from "./board";`,
      ``,
      `declare const flag: boolean;`,
      `export const served = [board({ serve: true }), board({ serve: flag })];`,
    ],
    after: [
      `import { board } from "./board";`,
      `import { withRemoteDataServer } from "@tinkered/core";`,
      ``,
      `declare const flag: boolean;`,
      `export const served = [board({ serve: withRemoteDataServer() }), board({ serve: flag })];`,
    ],
  },
  "src/runs.ts": {
    what: "an inline run on a Core scope is left; a run of the app's own is not",
    before: [
      `import { createScope } from "@tinkered/core";`,
      ``,
      `const runner = { run: (job: { run: () => number }) => job.run() };`,
      `export const scope = createScope();`,
      `export const mine = runner.run({ run: () => 1 });`,
      `export const theirs = scope.run({ depends: {}, run: () => 1 });`,
    ],
  },
};

/** What the writer does at each place left: the CLI says it after the place. */
const observe = "wrap observe in withTrace(...)";
const serve = "set serve: withRemoteDataServer() where serve is true";
const run = "declare the run with operation({ label, ... })";

const left = [
  `src/shapes.ts:9 size-split: rewrite by hand: ${observe}`,
  `src/shapes.ts:10 size-split: rewrite by hand: ${observe}`,
  `src/install.ts:4 size-split: rewrite by hand: ${serve}`,
  `src/runs.ts:6 size-split: rewrite by hand: ${run}`,
];

/** The same places after the first run: its import line moves the flag of `install.ts` down. */
const leftAgain = left.map((place) => place.replace("src/install.ts:4", "src/install.ts:5"));

/** A fresh app with every file before the codemod. */
function appOf() {
  const folder = mkdtempSync(join(tmpdir(), "tinker-size-split-"));
  folders.push(folder);
  symlinkSync(at("node_modules"), join(folder, "node_modules"));

  const before = Object.entries(files).map(([path, { before }]) => [path, before.join("\n")]);
  for (const [path, text] of [...Object.entries(configs), ...before]) {
    mkdirSync(dirname(join(folder, path!)), { recursive: true });
    writeFileSync(join(folder, path!), text!);
  }
  return folder;
}

/** A run of the 0.64.0 CLI: no notice, no registry, the test's own `PATH`. */
const self = { version: "0.64.0", env: { PATH: process.env.PATH }, registry: "data:,", now: 0 };

const textsOf = (folder: string) =>
  Object.fromEntries(
    Object.keys(files).map((path) => [path, readFileSync(join(folder, path), "utf8")]),
  );

const wanted = Object.fromEntries(
  Object.entries(files).map(([path, { before, after }]) => [path, (after ?? before).join("\n")]),
);

/** The places the run left, sorted, and its count line. */
const linesOf = (out: string) =>
  out
    .split("\n")
    .filter((line) => line !== "")
    .sort();

const said = (changed: number, places: readonly string[]) =>
  [
    ...places,
    `codemod 0.64.0 size-split: ${changed} file${changed === 1 ? "" : "s"}, 4 places to rewrite by hand`,
    "Next: run `tinker check --write`, then read the diff.",
  ].sort();

test(
  "upgrade --from 0.62.0 rewrites only what Core owns, and leaves each unsure place",
  { timeout: 60_000 },
  () => {
    const folder = appOf();

    const { code, out } = main(["upgrade", folder, "--from", "0.62.0"], "/", self);

    expect(textsOf(folder)).toEqual(wanted);
    expect(linesOf(out)).toEqual(said(6, left));
    expect(code).toBe(0);
  },
);

test("a second upgrade --from 0.62.0 changes nothing", { timeout: 60_000 }, () => {
  const folder = appOf();
  main(["upgrade", folder, "--from", "0.62.0"], "/", self);

  const { out } = main(["upgrade", folder, "--from", "0.62.0"], "/", self);

  expect(textsOf(folder)).toEqual(wanted);
  expect(linesOf(out)).toEqual(said(0, leftAgain));
});

test("a CLI before 0.64.0 runs no size-split", { timeout: 60_000 }, () => {
  const folder = appOf();

  const { out } = main(["upgrade", folder, "--from", "0.62.0"], "/", {
    ...self,
    version: "0.63.0",
  });

  expect(out).toBe(
    "no codemod is past 0.62.0\nNext: run `tinker check --write`, then read the diff.\n",
  );
});

/** A 0.62 app's `build`: what `tinker dev` reads, and the two keys only `tinker build` read. */
const oldBuild = {
  page: "cmds/index.html",
  server: ["cmds/host.ts"],
  plugins: ["./scripts/runtime.ts"],
  aot: true,
};

/** Commits all of the app, as the guide asks before an upgrade. A hook's `GIT_` values are dropped. */
function commitAll(folder: string) {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !name.startsWith("GIT_")),
  );
  const git = (...args: string[]) => execFileSync("git", args, { cwd: folder, env });
  git("init", "-q");
  git("add", "-A");
  git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "app");
}

test(
  "a 0.62 app with build.plugins or build.aot stops the upgrade before any rewrite",
  { timeout: 60_000 },
  () => {
    const folder = appOf();
    writeFileSync(join(folder, "tinker.json"), JSON.stringify({ build: oldBuild }));
    commitAll(folder);

    const result = main(["upgrade", folder, "--from", "0.62.0"], "/", self);

    expect(result).toEqual({
      code: 2,
      out: "",
      err: "tinker.json: `build.plugins` is gone with `tinker build` in 0.64.0: give each plugin to `Bun.build` in your own build script, and take the key out\n",
    });
    expect(textsOf(folder)).toEqual(
      Object.fromEntries(
        Object.entries(files).map(([path, { before }]) => [path, before.join("\n")]),
      ),
    );
  },
);

test(
  "the guide's order: keys out, keeping server and page, a commit, then the upgrade",
  { timeout: 60_000 },
  () => {
    const folder = appOf();
    const { page, server } = oldBuild;
    writeFileSync(join(folder, "tinker.json"), JSON.stringify({ build: { page, server } }));
    commitAll(folder);

    const { code, out } = main(["upgrade", folder, "--from", "0.62.0"], "/", self);

    expect(textsOf(folder)).toEqual(wanted);
    expect(linesOf(out)).toEqual(said(6, left));
    expect(code).toBe(0);
  },
);
