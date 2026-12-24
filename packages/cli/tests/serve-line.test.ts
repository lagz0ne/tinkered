import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterAll, beforeEach, expect, test } from "vitest";

import { main } from "@/index";

/** This package's folder: an app links its `node_modules`, with Core and zod. */
const at = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url));

const folders: string[] = [];

afterAll(() => {
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});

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
  `hooks.push(ann);`,
  `export const app = createScope({`,
  `  capsules: [`,
  `    api({ implement: apiOps, onStart: [zed, ann], retry: { link: 1 } }),`,
  `    far({ implement: { "far.ask": add }, onStart: hooks }),`,
  `    odd({ implement: oddOps }),`,
  `  ],`,
  `});`,
  `export const beside = createScope({ capsules: [odd({ implement: oddOps })] });`,
].join("\n");

const tsconfig = JSON.stringify({
  extends: at("base/tsconfig.json"),
  compilerOptions: { target: "esnext", module: "esnext", moduleResolution: "bundler" },
  include: ["src", "cmds"],
});

let printed: string[] | undefined;

/** One graph per test, so a planted bug runs only the tests that reach it. */
beforeEach(() => {
  printed = undefined;
});

/** The serve lines of one address, from one graph of the app. */
function linesOf(address: string) {
  if (printed === undefined) {
    const folder = mkdtempSync(join(tmpdir(), "tinker-serve-line-"));
    folders.push(folder);
    symlinkSync(at("node_modules"), join(folder, "node_modules"));
    for (const [path, text] of Object.entries({
      "tsconfig.json": tsconfig,
      "src/contract.ts": contract,
      "src/index.ts": `export * from "./contract";\nexport * from "./ops";\n`,
      "src/ops.ts": ops,
      "cmds/server.ts": server,
    })) {
      mkdirSync(dirname(join(folder, path)), { recursive: true });
      writeFileSync(join(folder, path), text);
    }
    printed = main(["graph", folder], "/").out.split("\n");
  }
  return printed.filter((line) => line.startsWith(`serve cmds/server.ts#${address} `));
}

const lineOf = (address: string) => linesOf(address)[0];

test(
  "a serve line names the address's operation and its hooks in the order they run",
  { timeout: 60_000 },
  () => {
    const line = lineOf("a.add");

    expect(line).toBe(
      "serve cmds/server.ts#a.add runs{a.add.do} onStart{zed,ann} onSuccess{} onError{} onFinish{} retry{link=1}",
    );
  },
);

test("an operation written in place in a spread has its own name", { timeout: 60_000 }, () => {
  const line = lineOf("a.drop");

  expect(line).toContain("#a.drop runs{a.drop.do} onStart{zed,ann} ");
});

test(
  "an entry's hooks run after its capsule's, and its retry stands in for the capsule's",
  { timeout: 60_000 },
  () => {
    const line = lineOf("a.own");

    expect(line).toContain(" runs{a.add.do} onStart{zed,ann,own} ");
    expect(line).toContain(" retry{failed=2}");
  },
);

test("an entry with inherit: false has only its own hooks", { timeout: 60_000 }, () => {
  const line = lineOf("a.alone");

  expect(line).toContain(" runs{a.add.do} onStart{own} ");
  expect(line).toContain(" retry{}");
});

test("a hook list the file changes is `?`, never a guess", { timeout: 60_000 }, () => {
  const line = lineOf("far.ask");

  expect(line).toContain(" runs{a.add.do} onStart{?} onSuccess{} ");
});

test(
  "an address whose value the graph cannot name is `?` in each part",
  { timeout: 60_000 },
  () => {
    const line = lineOf("odd.ask");

    expect(line).toBe(
      "serve cmds/server.ts#odd.ask runs{?} onStart{?} onSuccess{?} onError{?} onFinish{?} retry{?}",
    );
  },
);

test(
  "an address that one file serves twice in the same way has one line",
  { timeout: 60_000 },
  () => {
    const lines = linesOf("odd.ask");

    expect(lines).toHaveLength(1);
  },
);
