import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";

import { main } from "@/index";

/** This package's folder: an app links its `node_modules`, with Core and zod. */
const at = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url));

let app = "";

const contract = [
  `import { rpc } from "@tinkered/core";`,
  `import { z } from "zod";`,
  ``,
  `const word = { input: z.string(), output: z.string() };`,
  `export const api = rpc({ "a.add": word, "a.drop": word, "a.own": word, "a.alone": word });`,
  `export const far = rpc({ "far.ask": word }, { label: "far" });`,
  `export const odd = rpc({ "odd.ask": word }, { label: "odd" });`,
].join("\n");

/** Each way an app gives an address its operation: named, spread, in place, and with own hooks. */
const ops = [
  `import { operation, transport } from "@tinkered/core";`,
  `import { z } from "zod";`,
  ``,
  `const word = z.string();`,
  `export const zed = operation({ label: "zed", input: transport.hook.start, run: () => undefined });`,
  `export const ann = operation({ label: "ann", input: transport.hook.start, run: () => undefined });`,
  `export const own = operation({ label: "own", input: transport.hook.start, run: () => undefined });`,
  `export const add = operation({ label: "a.add.do", input: word, run: (_, { input }) => input });`,
  ``,
  `const shared = {`,
  `  "a.drop": operation({ label: "a.drop.do", input: word, run: (_, { input }) => input }),`,
  `};`,
  ``,
  `export const apiOps = {`,
  `  ...shared,`,
  `  "a.add": add,`,
  `  "a.own": { run: add, onStart: [own], retry: { failed: 2 } },`,
  `  "a.alone": { run: add, inherit: false, onStart: [own] },`,
  `} as const;`,
  ``,
  `const pick = () => add;`,
  `export const oddOps = { "odd.ask": pick() };`,
].join("\n");

const server = [
  `import { createScope } from "@tinkered/core";`,
  ``,
  `import { add, ann, api, apiOps, far, odd, oddOps, zed } from "../src/index";`,
  ``,
  `const hooks = [zed];`,
  `export const app = createScope({`,
  `  capsules: [`,
  `    api({ implement: apiOps, onStart: [zed, ann], retry: { link: 1 } }),`,
  `    far({ implement: { "far.ask": add }, onStart: hooks }),`,
  `    odd({ implement: oddOps }),`,
  `  ],`,
  `});`,
].join("\n");

const tsconfig = JSON.stringify({
  extends: at("base/tsconfig.json"),
  compilerOptions: { target: "esnext", module: "esnext", moduleResolution: "bundler" },
  include: ["src", "cmds"],
});

let printed: string[] = [];

beforeAll(() => {
  app = mkdtempSync(join(tmpdir(), "tinker-serve-line-"));
  symlinkSync(at("node_modules"), join(app, "node_modules"));
  for (const [path, text] of Object.entries({
    "tsconfig.json": tsconfig,
    "src/contract.ts": contract,
    "src/index.ts": `export * from "./contract";\nexport * from "./ops";\n`,
    "src/ops.ts": ops,
    "cmds/server.ts": server,
  })) {
    mkdirSync(dirname(join(app, path)), { recursive: true });
    writeFileSync(join(app, path), text);
  }
});

/** Each test reads its own graph, so a mutation run knows which code each test runs. */
beforeEach(() => {
  printed = main(["graph", app], "/").out.split("\n");
}, 60_000);

afterAll(() => rmSync(app, { recursive: true, force: true }));

/** The serve line of one address. */
const lineOf = (address: string) =>
  printed.find((line) => line.startsWith(`serve cmds/server.ts#${address} `));

test("a serve line names the address's operation and its hooks in the order they run", () => {
  const line = lineOf("a.add");

  expect(line).toBe(
    "serve cmds/server.ts#a.add runs{a.add.do} onStart{zed,ann} onSuccess{} onError{} onFinish{} retry{link=1}",
  );
});

test("an operation written in place in a spread has its own name", () => {
  const line = lineOf("a.drop");

  expect(line).toContain("#a.drop runs{a.drop.do} onStart{zed,ann} ");
});

test("an entry's hooks run after its capsule's, and its retry stands in for the capsule's", () => {
  const line = lineOf("a.own");

  expect(line).toContain(" runs{a.add.do} onStart{zed,ann,own} ");
  expect(line).toContain(" retry{failed=2}");
});

test("an entry with inherit: false has only its own hooks", () => {
  const line = lineOf("a.alone");

  expect(line).toContain(" runs{a.add.do} onStart{own} ");
  expect(line).toContain(" retry{}");
});

test("a hook list the call does not write is `?`, never a guess", () => {
  const line = lineOf("far.ask");

  expect(line).toContain(" runs{a.add.do} onStart{?} onSuccess{} ");
});

test("an address whose value the graph cannot name is `?` in each part", () => {
  const line = lineOf("odd.ask");

  expect(line).toBe(
    "serve cmds/server.ts#odd.ask runs{?} onStart{?} onSuccess{?} onError{?} onFinish{?} retry{?}",
  );
});
