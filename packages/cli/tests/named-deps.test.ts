import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterAll, beforeAll, expect, test } from "vitest";

import { main } from "@/index";

/** This package's folder: an app links its `node_modules`, with Core and zod. */
const at = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url));

let app = "";

const units = [
  `import { capsule, data, operation, remoteData, rpc } from "@tinkered/core";`,
  `import { z } from "zod";`,
  ``,
  `const todos = data({ label: "todo.list", initial: 0 });`,
  `const part = { "todo.add": { input: z.string(), output: z.null() } };`,
  `export const api = rpc({ ...part });`,
  `export const board = remoteData({ todos });`,
  `export const todo = capsule({ label: "todo", exports: { board } });`,
  ``,
  `export const vault = capsule({`,
  `  label: "vault",`,
  `  hooks: {`,
  `    async start({ next }) {`,
  `      await next();`,
  `      return { get: (name: string) => name, set: (name: string) => name };`,
  `    },`,
  `  },`,
  `});`,
  ``,
  `export const high = operation({ label: "high", input: z.string(), run: (_, { input }) => input });`,
  `export const low = operation({ label: "low", input: z.string(), run: (_, { input }) => input });`,
].join("\n");

/** An operation a package ships: types only, in its `.d.ts`. */
const shipped = {
  "node_modules/@door/kit/package.json": `{ "name": "@door/kit", "types": "index.d.ts" }`,
  "node_modules/@door/kit/index.d.ts": [
    `import type { Operation } from "@tinkered/core";`,
    `export declare const door: { client: { reset: Operation.Handle<void, void> } };`,
  ].join("\n"),
};

const ops = [
  `import { operation } from "@tinkered/core";`,
  `import { door } from "@door/kit";`,
  `import { z } from "zod";`,
  ``,
  `import { api, board, high, low, todo, vault } from "./units";`,
  ``,
  `export const spread = operation({`,
  `  label: "at.spread",`,
  `  depends: { add: api["todo.add"].controller },`,
  `  run: ({ add }) => add.run({ input: "a" }),`,
  `});`,
  ``,
  `export const again = operation({`,
  `  label: "at.board",`,
  `  depends: { bare: board.invalidate, own: todo.board.invalidate.controller, all: board.states },`,
  `  run: async ({ bare, own }) => {`,
  `    await bare.run({ input: { todos: {} } });`,
  `    await own.run({ input: { todos: {} } });`,
  `  },`,
  `});`,
  ``,
  `export const token = operation({`,
  `  label: "at.vault",`,
  `  depends: { vault },`,
  `  run: ({ vault }) => vault.set(vault.get("a")),`,
  `});`,
  ``,
  `export const choice = operation({`,
  `  label: "at.choice",`,
  `  input: z.boolean(),`,
  `  depends: { high, low },`,
  `  run: ({ high, low }, { input }) => {`,
  `    const list = new Array<ReturnType<typeof high.run>>();`,
  `    list.push((input ? high : low).run({ input: "a" }));`,
  `    return list;`,
  `  },`,
  `});`,
  ``,
  `export const reset = operation({`,
  `  label: "at.package",`,
  `  depends: { reset: door.client.reset.controller },`,
  `  run: ({ reset }) => reset.run(),`,
  `});`,
].join("\n");

const tsconfig = JSON.stringify({
  extends: at("base/tsconfig.json"),
  compilerOptions: { target: "esnext", module: "esnext", moduleResolution: "bundler" },
  include: ["src"],
});

beforeAll(() => {
  app = mkdtempSync(join(tmpdir(), "tinker-named-"));
  const files = { "tsconfig.json": tsconfig, "src/units.ts": units, "src/ops.ts": ops, ...shipped };
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(app, path)), { recursive: true });
    writeFileSync(join(app, path), text);
  }
  for (const name of ["@tinkered", "zod"]) {
    symlinkSync(at(`node_modules/${name}`), join(app, "node_modules", name));
  }
});

afterAll(() => rmSync(app, { recursive: true, force: true }));

/** The parts of one operation's line that say what it touches. */
function touched(label: string) {
  const line = main(["graph", app], "/")
    .out.split("\n")
    .find((each) => each.startsWith(`${label} `));
  return line?.slice(line.indexOf("reads{"), line.indexOf(" own{"));
}

test("a member of a contract built by a spread is named by the contract's place", () => {
  expect(touched("at.spread")).toBe(
    "reads{} writes{} calls{src/units.ts#api/todo.add} uses{} needs{} tables{} tree{src/units.ts#api/todo.add}",
  );
});

test("a board's own operation is named by the board: its place, or the capsule that exports it", () => {
  expect(touched("at.board")).toBe(
    "reads{src/units.ts#board/states.get} writes{} " +
      "calls{src/units.ts#board/invalidate,todo.board/invalidate} uses{} needs{await} tables{} " +
      "tree{src/units.ts#board/invalidate todo.board/invalidate}",
  );
});

test("a capsule's start value with get and set is a use of the capsule, not a hidden read or write", () => {
  expect(touched("at.vault")).toBe("reads{} writes{} calls{} uses{vault} needs{} tables{} tree{}");
});

test("a run on a choice of two operations may call each; a name in a type calls none", () => {
  expect(touched("at.choice")).toBe(
    "reads{} writes{} calls{high,low} uses{} needs{} tables{} tree{?:(high low)}",
  );
});

test("an operation a package ships is named by the package and its path there", () => {
  expect(touched("at.package")).toBe(
    "reads{} writes{} calls{@door/kit#door.client.reset} uses{} needs{} tables{} tree{@door/kit#door.client.reset}",
  );
});
