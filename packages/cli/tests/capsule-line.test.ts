import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { createScope, remoteData, rpc, withRemoteDataServer } from "@tinkered/core";
import { afterAll, expect, test } from "vitest";

import { main } from "@/index";

/** This package's folder: an app links its `node_modules`, with Core and zod. */
const at = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url));

const folders: string[] = [];

afterAll(() => {
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});

/** Capsules in each form ADR 0187 names: a governing one, one that sees all, a bare one, one
 * whose exports are an rpc and a remoteData, one whose options hold a spread, and a remoteData
 * of a cell whose mode is not written as a string. */
const units = [
  `import { capsule, data, keyedData, operation, remoteData, rpc, tag } from "@tinkered/core";`,
  `import { z } from "zod";`,
  ``,
  `const charge = operation({ label: "pay.charge", run: () => 1 });`,
  `const ledger = data({ label: "pay.ledger", initial: 0 });`,
  `const send = operation({ label: "audit.send", run: () => 0 });`,
  `const waitAtMost = tag<number>({ label: "audit.waitAtMost", default: 5 });`,
  ``,
  `export const audit = capsule({`,
  `  label: "audit",`,
  `  exports: { send },`,
  `  govern: { charge, ledger },`,
  `  config: { waitAtMost },`,
  `  hooks: { run: (event) => event.next(), write: (event) => event.next() },`,
  `});`,
  ``,
  `export const devtools = capsule({`,
  `  label: "devtools",`,
  `  governance: true,`,
  `  hooks: { run: (event) => event.next() },`,
  `});`,
  ``,
  `export const quiet = capsule({ label: "quiet", hooks: { start: ({ next }) => next() } });`,
  ``,
  `const todos = keyedData({ label: "todo.list", key: (t: { id: string }) => ({ id: t.id }) });`,
  `const count = data({ label: "todo.count", initial: 0 });`,
  `const api = rpc({ "todo.add": { input: z.string(), output: z.null() } }, { label: "todo" });`,
  ``,
  `export const mail = capsule({ label: "mail", exports: { api, board: remoteData({ todos, count }) } });`,
  ``,
  `const extra = { hooks: {} };`,
  `const named = { label: "far" };`,
  `const far = rpc({ "far.ask": { input: z.string(), output: z.null() } }, { ...named });`,
  `export const wide = capsule({ label: "wide", config: { waitAtMost }, ...extra, exports: { send, far } });`,
  ``,
  `const mode = "keyed" as const;`,
  `const odd = data({ label: "todo.odd", mode, key: (t: { id: string }) => ({ id: t.id }) });`,
  `export const loose = capsule({ label: "loose", exports: { board: remoteData({ odd, count }) } });`,
].join("\n");

const tsconfig = JSON.stringify({
  extends: at("base/tsconfig.json"),
  compilerOptions: { target: "esnext", module: "esnext", moduleResolution: "bundler" },
  include: ["src"],
});

let printed: string | undefined;

/** The line of the capsule with this name, from one graph of the app. */
function lineOf(name: string) {
  if (printed === undefined) {
    const folder = mkdtempSync(join(tmpdir(), "tinker-capsule-line-"));
    folders.push(folder);
    symlinkSync(at("node_modules"), join(folder, "node_modules"));
    for (const [path, text] of Object.entries({
      "tsconfig.json": tsconfig,
      "src/units.ts": units,
    })) {
      mkdirSync(dirname(join(folder, path)), { recursive: true });
      writeFileSync(join(folder, path), text);
    }
    printed = main(["graph", folder], "/").out;
  }
  return printed.split("\n").find((line) => line.startsWith(`capsule ${name} `));
}

/** The config and hooks parts of the lines of Core's `rpc` capsule. */
const rpcTail =
  "governs{} config{implement,onError,onFinish,onStart,onSuccess,remote,retry} hooks{run,start}";

test(
  "a capsule line names its exports by unit label, the keys of govern and config, and its hooks",
  { timeout: 60_000 },
  () => {
    const line = lineOf("audit");

    expect(line).toBe(
      "capsule audit exports{send=audit.send} governs{charge,ledger} config{waitAtMost} hooks{run,write}",
    );
  },
);

test("a capsule with governance: true governs{*}", { timeout: 60_000 }, () => {
  const line = lineOf("devtools");

  expect(line).toBe("capsule devtools exports{} governs{*} config{} hooks{run}");
});

test("a capsule with no exports still has its line", { timeout: 60_000 }, () => {
  const line = lineOf("quiet");

  expect(line).toBe("capsule quiet exports{} governs{} config{} hooks{start}");
});

test(
  "each capsule an rpc or remoteData export makes has its own line, named by the export's path",
  { timeout: 60_000 },
  () => {
    const lines = ["mail", "mail.api", "mail.board", "mail.board.wire"].map(lineOf);

    expect(lines).toEqual([
      "capsule mail exports{api=mail.api,board=mail.board} governs{} config{} hooks{}",
      "capsule mail.api exports{answer=todo.answer,plainRuns=todo.plainRuns,stream=todo.stream," +
        `todo.add=mail.api/todo.add} ${rpcTail}`,
      "capsule mail.board exports{count=todo.count,drop=remoteData.drop,faults=remoteData.faults," +
        "invalidate=remoteData.invalidate,states=remoteData.states,todos=todo.list} " +
        "governs{count,todos} config{initial,load,read,refetchInterval,serve} hooks{session,start,write}",
      "capsule mail.board.wire exports{answer=remoteData.answer," +
        "count=mail.board.wire/count,plainRuns=remoteData.plainRuns,stream=remoteData.stream," +
        `todos.ask=mail.board.wire/todos.ask,todos=mail.board.wire/todos} ${rpcTail}`,
    ]);
  },
);

test(
  "a spread in the options gives ? for each part the literal does not write after it",
  { timeout: 60_000 },
  () => {
    const lines = ["wide", "wide.far"].map(lineOf);

    expect(lines).toEqual([
      "capsule wide exports{far=wide.far,send=audit.send} governs{?} config{?} hooks{?}",
      `capsule wide.far exports{answer=?,far.ask=wide.far/far.ask,plainRuns=?,stream=?} ${rpcTail}`,
    ]);
  },
);

test(
  "a cell whose mode the graph cannot read gives ? on the wire, never a guess at plain",
  { timeout: 60_000 },
  () => {
    const line = lineOf("loose.board.wire");

    expect(line).toBe(
      "capsule loose.board.wire exports{?,answer=remoteData.answer," +
        "count=loose.board.wire/count,odd=loose.board.wire/odd," +
        `plainRuns=remoteData.plainRuns,stream=remoteData.stream} ${rpcTail}`,
    );
  },
);

test(
  "the rpc and remoteData lines name the exports, config keys and hooks Core's own capsules hold",
  { timeout: 60_000 },
  async () => {
    const api = rpc({});
    const board = remoteData({});
    const scope = createScope({
      capsules: [api({ implement: {} }), board({ serve: withRemoteDataServer() })],
    });
    const [served, wire, cells] = scope.capsules.map(({ exports, config }) => [
      [...exports].sort().join(","),
      Object.keys(config).sort().join(","),
    ]);
    await scope.close();

    const said = (name: string, own: string[]) => {
      const parts = / exports\{([^}]*)\} governs\{[^}]*\} config\{([^}]*)\} hooks\{([^}]*)\}$/;
      const [, exports = "", config, hooks] = parts.exec(lineOf(name) ?? "") ?? [];
      const keys = exports.split(",").map((item) => item.split("=")[0]);
      return [keys.filter((key) => !own.includes(key)).join(","), config, hooks];
    };
    const hooksOf = (handle: { hooks: object }) => Object.keys(handle.hooks).sort().join(",");

    expect(said("mail.api", ["todo.add"])).toEqual([...served, hooksOf(api)]);
    expect(said("mail.board.wire", ["count", "todos", "todos.ask"])).toEqual([
      ...wire,
      hooksOf(api),
    ]);
    expect(said("mail.board", ["count", "todos"])).toEqual([...cells, hooksOf(board)]);
  },
);
