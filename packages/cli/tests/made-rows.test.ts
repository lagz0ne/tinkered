import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterAll, expect, test } from "vitest";

import { main } from "@/index";

/** This package's folder: an app links its `node_modules`, with TypeScript and Core. */
const at = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url));

const folder = mkdtempSync(join(tmpdir(), "tinker-made-rows-"));

afterAll(() => rmSync(folder, { recursive: true, force: true }));

/** Cells and contracts in each way a call can write them; the graph names what it can read. */
const units = [
  `import { capsule, data, remoteData, rpc } from "@tinkered/core";`,
  ``,
  `const shared = { mode: "keyed" as const };`,
  `const mode = "keyed" as const;`,
  `const key = (row: { id: string }) => ({ id: row.id });`,
  `const rows = data({ label: "rows", mode: "keyed", key });`,
  `const total = data({ label: "total", initial: 0 });`,
  `const plain = data({ label: "plain", mode: "plain", initial: 0 });`,
  `const spread = data({ label: "spread", key, ...shared });`,
  `const named = data({ label: "named", key, mode });`,
  `const short = data({ mode: "plain", key, label: "short", mode: "keyed" });`,
  `const bare = data();`,
  `const held = data(shared);`,
  `const pick = () => rows;`,
  `const more = { rows };`,
  ``,
  `const call = { input: {}, output: {} };`,
  `const calls = { "a.b": call, c: call };`,
  `const options = { label: "own" };`,
  `const label = "own";`,
  ``,
  `export const app = capsule({`,
  `  label: "app",`,
  `  exports: {`,
  `    board: remoteData({ rows, sum: total, plain }),`,
  `    unread: remoteData({ spread, named, picked: pick() }),`,
  `    last: remoteData({ short, bare, held }),`,
  `    rest: remoteData({ total, ...more }),`,
  `    given: remoteData(more),`,
  `    api: rpc({ "a.b": call, c: call }),`,
  `    labelled: rpc({ c: call }, { retry: undefined, label: "own" }),`,
  `    unlabelled: rpc({ c: call }, { retry: undefined }),`,
  `    byName: rpc({ c: call }, { label }),`,
  `    held: rpc({ c: call }, options),`,
  `    after: rpc({ c: call }, { label: "own", ...options }),`,
  `    before: rpc({ c: call }, { ...options, label: "own" }),`,
  `    outside: rpc(calls),`,
  `    text: "none",`,
  `  },`,
  `});`,
];

const files = {
  "package.json": JSON.stringify({ name: "app", private: true, type: "module" }),
  "tsconfig.json": JSON.stringify({
    extends: at("base/tsconfig.json"),
    compilerOptions: { target: "esnext", module: "esnext", moduleResolution: "bundler" },
    include: ["src"],
  }),
  "src/units.ts": units.join("\n"),
};

for (const [path, text] of Object.entries(files)) {
  mkdirSync(dirname(join(folder, path)), { recursive: true });
  writeFileSync(join(folder, path), text);
}

symlinkSync(at("node_modules"), join(folder, "node_modules"));

/** The parts of each capsule line, by the capsule's name: `exports`, `governs`, `config`, `hooks`. */
const made = new Map(
  main(["graph", folder], "/")
    .out.split("\n")
    .filter((line) => line.startsWith("capsule "))
    .map((line) => {
      const parts = [...line.matchAll(/(\w+)\{([^}]*)\}/g)].map(([, part, list]) => [part, list]);
      return [line.split(" ")[1], Object.fromEntries(parts)];
    }),
);

/** What Core gives each remote board past its cells (`remote-data.ts`). */
const board = {
  exports:
    "drop=remoteData.drop,faults=remoteData.faults,invalidate=remoteData.invalidate,states=remoteData.states",
  config: "initial,load,read,refetchInterval,serve",
  hooks: "session,start,write",
};

const listOf = (text: string) => text.split(",").sort();

test.each([
  ["cells, by label", "board", "plain=plain,rows=rows,sum=total", "plain,rows,sum"],
  ["a cell made by a call", "unread", "named=named,picked=?,spread=spread", "named,picked,spread"],
  ["cells with no label", "last", "bare=?,held=?,short=short", "bare,held,short"],
  ["a spread", "rest", "?,total=total", "?,total"],
  ["a record not written in place", "given", "?", "?"],
])("a remote board exports and governs its cells: %s", (_name, key, cells, governs) => {
  const { exports, ...rest } = made.get(`app.${key}`) ?? {};

  expect(listOf(exports)).toEqual(listOf(`${cells},${board.exports}`));
  expect(rest).toEqual({ governs, config: board.config, hooks: board.hooks });
});

/** What Core gives each rpc past its calls (`rpc.ts`), under the label it has. */
const served = (label: string) =>
  `answer=${label}answer,plainRuns=${label}plainRuns,stream=${label}stream`;

const rpcRest = {
  governs: "",
  config: "implement,onError,onFinish,onStart,onSuccess,remote,retry",
  hooks: "run,start",
};

test.each([
  ["a plain cell has one call, a keyed one its `ask` too", "board", "plain,rows,rows.ask,sum"],
  ["a mode the call does not say may be keyed", "unread", "?,named,picked,spread"],
  ["the last mode written counts", "last", "?,bare,held,short,short.ask"],
  ["a spread may hold any cell", "rest", "?,total"],
  ["so may a record not written in place", "given", "?"],
])("a remote board has a wire: %s", (_name, key, calls) => {
  const name = `app.${key}.wire`;
  const { exports, ...rest } = made.get(name) ?? {};

  const named = calls.split(",").map((call) => (call === "?" ? call : `${call}=${name}/${call}`));
  expect(listOf(exports)).toEqual([...named, ...listOf(served("remoteData."))].sort());
  expect(rest).toEqual(rpcRest);
});

test.each([
  ["no options", "api", "a.b=app.api/a.b,c=app.api/c", "rpc."],
  ["a label", "labelled", "c=app.labelled/c", "own."],
  ["options with no label", "unlabelled", "c=app.unlabelled/c", "rpc."],
  ["a label not written as text", "byName", "c=app.byName/c", "?"],
  ["options not written in place", "held", "c=app.held/c", "?"],
  ["a spread after the label, which may change it", "after", "c=app.after/c", "?"],
  ["a spread before the label", "before", "c=app.before/c", "own."],
  ["calls not written in place", "outside", "?", "rpc."],
])("an rpc exports its calls and its own ops, by its label: %s", (_name, key, calls, label) => {
  const { exports, ...rest } = made.get(`app.${key}`) ?? {};

  const own = label === "?" ? "answer=?,plainRuns=?,stream=?" : served(label);
  expect(listOf(exports)).toEqual(listOf(`${calls},${own}`));
  expect(rest).toEqual(rpcRest);
});

test("an export that is no call of rpc or remoteData makes no capsule", () => {
  expect(made.has("app.text")).toBe(false);
});
