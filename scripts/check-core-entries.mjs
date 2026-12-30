import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";

const requireCore = createRequire(new URL("../packages/core/package.json", import.meta.url));
const requireJev = createRequire(new URL("../tools/jev/package.json", import.meta.url));
const { parseSync } = requireJev("oxc-parser");
const mainPath = requireCore.resolve("@tinkered/core");
const testingPath = requireCore.resolve("@tinkered/core/testing");
const mainUrl = pathToFileURL(mainPath);
const testingUrl = pathToFileURL(testingPath);
const main = await import(mainUrl.href);
const testing = await import(testingUrl.href);

assert.equal(typeof main.createScope, "function");

for (const name of ["makeTestClock", "makeTestRandom", "preset"]) {
  assert.equal(name in main, false, `${name} must stay out of the main entry`);
  assert.equal(typeof testing[name], "function", `${name} must be in the testing entry`);
}

const visited = new Set();

function checkRuntime(url) {
  if (visited.has(url.href)) return;
  visited.add(url.href);
  assert.notEqual(url.href, testingUrl.href, "the main entry must not load testing");

  const file = fileURLToPath(url);
  const code = readFileSync(file, "utf8");
  const { program } = parseSync(file, code);

  for (const statement of program.body) {
    if (
      statement.type !== "ImportDeclaration" &&
      statement.type !== "ExportNamedDeclaration" &&
      statement.type !== "ExportAllDeclaration"
    ) {
      continue;
    }
    if (!statement.source) continue;
    const source = statement.source.value;
    assert.ok(source.startsWith("./"), `core runtime import must stay in its package: ${source}`);
    checkRuntime(new URL(source, url));
  }
}

checkRuntime(mainUrl);

// A chunk's file name carries a hash of its content, and the entry names the rpc chunk: an rpc
// change moved the core size by 3 B with no core byte changed (#82). So each hashed name is read
// as its plain name: the size counts code, not hashes.
const plainNames = (code) => code.replace(/-[\w-]{8}\.mjs/g, ".mjs");
const gzipOf = (url) => gzipSync(plainNames(readFileSync(new URL(url), "utf8"))).length;
const runtimeSize = [...visited].reduce((size, url) => size + gzipOf(url), 0);

// ADR 0130: rpc, remoteData, withRemoteDataServer and the protocol joined Core in their own chunk. The package says it
// has no side effects, so an app that uses neither drops that chunk: the core cap stays as it was.
const corePkg = JSON.parse(readFileSync(new URL("../packages/core/package.json", import.meta.url)));

assert.equal(
  corePkg.sideEffects,
  false,
  "core must say it has no side effects, so rpc tree-shakes",
);

const rpcChunks = [...visited].filter((url) => /\/(?:rpc|remote-data)-[\w-]+\.mjs$/.test(url));
assert.equal(rpcChunks.length, 2, "rpc and remoteData must sit in their own split chunks");

const coreSize = runtimeSize - rpcChunks.reduce((sum, url) => sum + gzipOf(url), 0);
// Keyed data (ADR 0135 to 0138) raised the core cap by 1 KiB: a second mode of `data`.
// derived (ADR 0150) raised it by 1 KiB more (Duke 2026-11-13).
// A slot that arrives as its value (ADR 0151) raised it by 320 B (Duke 2026-11-13: "Can increase a little bit"; the last 64 B keep the slot check off the paths that name no slot).
// A window in a keyed read (ADR 0139 2) raised it by 192 B (Duke 2026-11-14: "Can do").
// A keyed resource (ADR 0157: a span per build, `defer`) raised it by 128 B.
// `session.id` and `tinker.exit` on spans (ADR 0162) raised it by 64 B (Duke 2026-11-16 07:49).
// Bugs 9 and 13 of the statechart work (a leaked session handle; a refused plain key) raised it by
// 24 B (Duke 2026-11-20 03:12: option A; 1-2 B of it is the hashed rpc chunk name).
// A status watch that holds its part (ADR 0164; its watcher hears `pending`) raised it by 16 B
// (Duke 2026-11-20 09:45: "Raise the no-rpc cap by 16 B too, for the status fix").
// ADR 0165 (settled is the twin of ready; the first cause wins; settled() is idle()) raised it by
// 168 B (Duke 2026-11-21 14:27 UTC: option A, via the project lead), then by 1 B more once its two
// new consts moved below the hot helpers for their one-byte V8 slots (Duke 2026-11-21 23:19 UTC: A).
// ADR 0169 (a stream call keeps its signal and tags for its stream) raised it by 6 B for the
// stream-key marker (Duke 2026-11-22 22:57 UTC: option A).
// The keyed watch's open check on a closed scope (core/keyed-watch-closed-scope) raised it by
// 10 B (Duke 2026-11-24 card).
// A live run's settle in a graceful close (#81, bound to its scope) and a graceful close hook's
// run before next() (#78) raised it by 93 B (Duke 2026-11-28 09:50 UTC card: option A).
// A call whose only option is a signal writes where its caller writes and runs no session hook
// (#86, ADR 0182): raised it by 60 B (Duke 2026-11-30 13:36 UTC card: option A).
// The plain-name count (#82) reads the same code 20 B smaller than the hashed names did: the cap
// moved down with it, 23610 to 23590, so it gives no new room.
// A private unit's span takes its parent's capsule, or the capsule whose hook runs it (#79,
// ADR 0189): +43 B (Duke 2026-12-01 13:35 UTC card: option A, +45 B asked).
// A capsule names what it governs (ADR 0187: govern, isEventFor, labels with an index, start and
// close spans, the capsules attribute) raised it by 801 B, measured after the rebase on #79
// (807 B approved, Duke 2026-12-01 13:21 UTC).
// Two installs of one capsule, told apart by a namespace (#73, ADR 0191: config, cells, start and
// close hooks, run and write hooks routed by namespace) raised it by 358 B (Duke 2026-12-02
// 02:19 UTC: 24719 B with 7 merged copies; 03:27 UTC: drop the merge, its speed and slots are
// not measured, so 24792 B).
// 0.37.0 removes the run event's `op` and `is` and the write event's `cell` (ADR 0187): 30 B
// less, so the cap moved down by as much, 24792 to 24762.
// One defer drain at close in place of two (triage three, 2026-12-03) read 78 B less: 24762 to
// 24684.
// A build that fails in its resolve gives back its holds (bug 19, card core/resource-cycle-twice,
// ADR 0063): +78 B on a main of 24677 B, so the cap goes 24684 to 24755 (Duke 2026-12-21 08:54
// UTC card: option A).
// A release before the first hold unlinks the late instance (bug 20, card
// core/release-before-first-hold): +29 B, so the cap goes 24755 to 24784 (Duke 2026-12-21 12:38
// UTC card: "Raise caps by 29 B").
// Bugs 21 to 29 of docs/states/code-models (the order of ends, writes after the seal, watchers that
// join or leave in a batch, a value a watcher puts back): +384 B, so the cap goes 24784 to 25168
// (Duke 2026-12-22 12:08 UTC card: "Fix all 8, raise both caps", at most 25171).
// `setMany` on a keyed cell (ADR 0211, decision 9: "the size caps of Core go up by what `setMany`
// costs, and no more"; Duke 2026-12-15, option B): +106 B, so the cap goes 25168 to 25274.
// A keyed cell has one map (ADR 0227): a write takes it over in place of a copy, and a `where`
// reader does the one edit to its last answer: +201 B, so the cap goes 25274 to 25475 (Duke
// 2026-12-24 10:54 UTC card: "Yes, raise both by 206 B").
const coreCap = 25800;
// Keyed remote data raised the full cap by 2 KiB: k03 (parts, asks, rooting) and k05 (load).
// The run event's `is` and `input` (ADR 0142) found it 1 byte under, and raised it by 1 KiB.
// derived (ADR 0150) raised this cap by 1 KiB too.
// A window in a keyed read (ADR 0139 2) raised this cap by 256 B.
// Bugs 9 and 12 of the statechart work (a leaked session handle; await invalidate on a refused
// part) raised this cap by 64 B (Duke 2026-11-20 07:23: option A).
// A status watch that holds its part (ADR 0164) raised it by 96 B (Duke 2026-11-20 08:46: "Raise
// the rpc size cap by 96 B for the status fix").
// The plain-name count (#82) read 44 B less: the cap moved down by as much, 35232 to 35188.
// ADR 0187 with #79 raised it by 114 B, measured after the rebase on #79 (Duke 2026-12-01 13:21
// UTC: +77 B; 14:46 UTC: 35302 B).
// ADR 0191 moved it by the same Core code: +343 B (with Duke's 24792 B no-rpc cap, 2026-12-02).
// The removal of `op`, `cell` and `is` (ADR 0187) read 29 B less: 35645 to 35616.
// One defer drain at close in place of two read 78 B less: 35616 to 35538.
// readStart lost a guard that could not fire (triage three, 2026-12-03): 35538 to 35513.
// `batch` (ADR 0207 d12) costs 30 B on e61783fb, 35501 to 35531; the cap goes 35513 to 35531
// (Duke 2026-12-15: option B).
// The bug 19 fix moved it by the same Core code: +78 B on a main of 35504 B, so the cap goes
// 35531 to 35582 (Duke 2026-12-21 08:54 UTC card: option A).
// The bug 20 fix moved it by the same Core code: +29 B, 35582 to 35611 (Duke 2026-12-21 12:38
// UTC card: "Raise caps by 29 B").
// The fixes of bugs 21 to 29, with a stream that ends at its caller's stop: +408 B, 35611 to 36019
// (Duke 2026-12-22 12:08 UTC card: "Fix all 8, raise both caps", at most 36020).
// `setMany` moved it by the same Core code and by its keys in a served cell's write (ADR 0211,
// decision 9): +108 B, so the cap goes 36019 to 36127.
// The plain runs an rpc tells its server of, for a call in one run (ADR 0218, 0220): +101 B,
// after the check of an answer once took 26 B (0.51.3). So the cap goes 36127 to 36254 (Duke
// 2026-12-23 06:32 UTC card: "The server and the page", at most 130 B).
// The one map of a keyed cell moved it by the same Core code: +201 B, 36254 to 36455 (ADR 0227,
// the same card).
const runtimeCap = 37850;
assert.ok(coreSize <= coreCap, `core runtime without rpc exceeds ${coreCap} B gzip: ${coreSize} B`);
assert.ok(runtimeSize <= runtimeCap, `core runtime exceeds ${runtimeCap} B gzip: ${runtimeSize} B`);
console.log(`core runtime size: ${coreSize} B gzip without rpc (cap ${coreCap} B)`);
console.log(`core runtime size: ${runtimeSize} B gzip with rpc (cap ${runtimeCap} B)`);

const clock = testing.makeTestClock({ now: 42 });
const cell = main.data({ label: "entry-cell", initial: 0 });

const read = main.operation({
  label: "entry-read",
  depends: { cell },
  run: ({ cell: value }, ctx) => ({ value, time: ctx.clock.currentTimeMillis() }),
});

const scope = main.createScope({ clock, presets: [testing.preset(cell, 7)] });
assert.deepEqual(scope.run(read), { value: 7, time: 42 });
await scope.close();

const step = main.operation({ label: "entry-span", run: () => 1 });
const ids = [];

for (let i = 0; i < 2; i++) {
  const spans = [];
  const root = main.createScope({
    random: testing.makeTestRandom({ seed: 42 }),
    observe: main.withTrace({ export: (span) => spans.push([span.traceId, span.spanId]) }),
  });
  root.run(step);
  await root.close();
  ids.push(spans);
}

assert.equal(ids[0].length, 1, "the operation must export its span");
assert.deepEqual(ids[0], ids[1], "both entries must share seeded trace state");
console.log("core entries: main loads no testing; all three testing helpers work across entries");

// A package that exports an `rpc()` or a `remoteData()` value builds its own types. Each type
// those values name needs a name in the entry, or the declaration build fails with TS2883
// ("cannot be named without a reference to 'Answer'"). So a small package of such exports builds
// its types against Core as npm ships it: the built `.d.mts` files, by Core's TypeScript 7.
const consumerCode = `import { bytes, capsule, channel, data, keyedData, operation, remoteData, withRemoteDataServer, rpc } from "@tinkered/core";
import type { RpcBody } from "@tinkered/core";
import { z } from "zod";

const note = z.object({ id: z.string(), thread: z.string(), text: z.string() });
type Note = z.infer<typeof note>;

export const list = keyedData({
  label: "notes.list",
  parse: note,
  key: (n: Note) => ({ thread: n.thread, id: n.id }),
});
export const count = data({ label: "notes.count", initial: 0 });
export const board = remoteData({ list, count });

export const api = rpc({
  "notes.add": {
    input: z.object({ thread: z.string(), text: z.string() }),
    output: z.object({ id: z.string() }),
  },
  "notes.ticks": { mode: "stream", input: z.object({ to: z.number() }), output: z.number() },
});

const add = operation({ label: "notes.add.do", input: api["notes.add"].input, run: () => ({ id: "1" }) });
const ticks = operation({
  label: "notes.ticks.do",
  input: api["notes.ticks"].input,
  depends: { out: channel.required },
  run: ({ out }, { input }) => {
    for (let n = 1; n <= input.to; n++) out.send(n);
  },
});

type ApiConfig = NonNullable<Parameters<typeof api>[0]>;
type BoardConfig = NonNullable<Parameters<typeof board>[0]>;
export type Via = NonNullable<BoardConfig["read"]> & NonNullable<ApiConfig["remote"]>;
export type Guards = NonNullable<ApiConfig["onStart"]>;

export const browser = (options: { via: Via }) =>
  [board({ read: options.via }), api({ remote: options.via })] as const;
export const server = (options: { guard: Guards }) =>
  [
    board({ serve: withRemoteDataServer(), onStart: options.guard }),
    api({
      implement: { "notes.add": { run: add, onStart: options.guard }, "notes.ticks": ticks },
    }),
  ] as const;

// A bytes field's type names only its schema: a private mark in it gave TS4023.
export const file = bytes(z.custom<RpcBody>(), { max: 64 });
export const uploads = rpc({ attach: { input: z.object({ file }), output: z.string() } });

export const status = board.status(board.list.where({ thread: "a" }));
export const notes = capsule({ label: "notes", exports: { board, api, browser, server } });
`;

const consumer = mkdtempSync(join(tmpdir(), "core-types-"));

try {
  const home = join(consumer, "node_modules", "@tinkered", "core");
  const dist = dirname(mainPath);
  mkdirSync(join(home, "dist"), { recursive: true });
  writeFileSync(
    join(home, "package.json"),
    JSON.stringify({ ...corePkg, types: corePkg.publishConfig.types }),
  );
  for (const name of readdirSync(dist).filter((name) => name.endsWith(".d.mts"))) {
    copyFileSync(join(dist, name), join(home, "dist", name));
  }
  const coreModules = fileURLToPath(new URL("../packages/core/node_modules/", import.meta.url));
  symlinkSync(realpathSync(join(coreModules, "zod")), join(consumer, "node_modules", "zod"), "dir");

  mkdirSync(join(consumer, "src"));
  writeFileSync(join(consumer, "src", "notes.ts"), consumerCode);
  const compilerOptions = {
    target: "esnext",
    module: "esnext",
    moduleResolution: "bundler",
    strict: true,
    declaration: true,
    emitDeclarationOnly: true,
    rootDir: "src",
    outDir: "out",
    skipLibCheck: true,
    types: [],
  };
  writeFileSync(
    join(consumer, "tsconfig.json"),
    JSON.stringify({ compilerOptions, files: ["src/notes.ts"] }),
  );

  const typescript = realpathSync(join(coreModules, "typescript"));
  const tsc = join(typescript, JSON.parse(readFileSync(join(typescript, "package.json"))).bin.tsc);
  const build = spawnSync(process.execPath, [tsc, "-p", consumer, "--pretty", "false"], {
    encoding: "utf8",
  });
  assert.equal(
    build.status,
    0,
    `a package that exports rpc(), bytes() and remoteData() must build its types:\n${build.stdout}${build.stderr}`,
  );
  console.log(
    "core types: a package that exports rpc(), bytes() and remoteData() builds its types",
  );
} finally {
  rmSync(consumer, { recursive: true, force: true });
}
