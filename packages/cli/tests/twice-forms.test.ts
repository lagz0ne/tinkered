import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { expect, test } from "vitest";

import { main } from "@/index";

import { shipped, units } from "./forms/works";

/** This package's folder: an app links its `node_modules`, with Core and zod. */
const at = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url));

const read = `db.query("select * from mail").all()`;

/** Work that two operations of one call ask for: its tools, and the code of its run. */
type Work = { tools?: string; go: string; depends?: Record<string, string>; beside?: string };

/** Work that gives the same answer twice, and costs something: a twice line names it. */
const steady: Record<string, Work> = {
  reads: { go: `return ${read};` },
  waits: { go: `await 1; return ${read};` },
  logs: { tools: "log, raise", go: `log.info("a"); if (input) raise("Refused"); return ${read};` },
  parses: { go: `return parse(input);` },
  calls: { depends: { deep: "deep" }, go: `return deep.run();` },
};

/** Work that costs nothing by itself, that may answer in another way, or that writes. */
const others: Record<string, Work> = {
  trims: { go: `return input.trim();` },
  onlyWaits: { tools: "log, raise", go: `log.info("a"); if (input) raise("Refused"); await 1;` },
  clock: { tools: "clock", go: `return [clock.now(), ${read}];` },
  signal: { tools: "signal", go: `return [signal.aborted, ${read}];` },
  defer: { tools: "defer", go: `defer(() => undefined); return ${read};` },
  random: { tools: "random", go: `return [random, ${read}];` },
  obs: { tools: "obs", go: `return [obs, ${read}];` },
  unseen: { tools: "...rest", go: `return [rest, ${read}];` },
  dateNow: { go: `return [Date.now(), ${read}];` },
  mathRandom: { go: `return [Math.random(), ${read}];` },
  page: { go: `return [location.href, ${read}];` },
  node: { go: `return [import("node:fs"), ${read}];` },
  bun: { go: `return [host.openInEditor("a"), ${read}];`, beside: `import * as host from "bun";` },
  given: {
    go: `return [say(input), ${read}];`,
    beside: `declare const say: (a: string) => string;`,
  },
  state: { go: `count += 1; return ${read};`, beside: `let count = 0;` },
  temporal: {
    go: `return [Temporal.Now, ${read}];`,
    beside: `declare const Temporal: { Now: number };`,
  },
  sqlNow: { go: `return db.query("select * from mail where at > unixepoch()").all();` },
  sqlRandom: { go: `return db.query("select random() from mail").all();` },
  tagged: { depends: { viewer: "viewer" }, go: `return [viewer, ${read}];` },
  inserts: { go: `db.query("insert into mail values (1)").run(); return ${read};` },
  updates: { go: `db.query("update mail set a = 1").run(); return ${read};` },
  deletes: { go: `db.query("delete from mail").run(); return ${read};` },
  anyText: { go: `return db.query(input).all();` },
  readsCell: { depends: { limit: "limit" }, go: `return [limit, ${read}];` },
  writesCell: { depends: { edit: "limit.controller" }, go: `edit.set(1); return ${read};` },
  callsWrite: { depends: { deepWrite: "deepWrite" }, go: `deepWrite.run(); return ${read};` },
  callsClock: { depends: { deepClock: "deepClock" }, go: `return [deepClock.run(), ${read}];` },
};

const works = { ...steady, ...others };

const deps = [
  `import { createScope, data, operation, tag } from "@tinkered/core";`,
  ``,
  `import { db } from "./units";`,
  ``,
  `const text = "select * from mail";`,
  `export const limit = data({ label: "limit", initial: 1 });`,
  `export const viewer = tag<string>({ label: "viewer" });`,
  `export const deep = operation({ label: "deep", depends: { db }, run: ({ db }) => db.query(text).all() });`,
  `export const deepWrite = operation({ label: "deepWrite", depends: { db }, run: ({ db }) => db.run("delete from mail") });`,
  `export const deepClock = operation({ label: "deepClock", run: (_, { clock }) => clock.now() });`,
  `const scope = createScope({});`,
  `export const open = (name: string) => scope.createSession({ tags: [viewer(name)] });`,
].join("\n");

/** The work of a form, two operations that ask for it, and the one that a call runs. */
const moduleOf = ([name, { tools = "", go, depends = {}, beside = "" }]: [string, Work]) =>
  [
    `import { operation } from "@tinkered/core";`,
    `import { parse } from "mail-parse";`,
    `import { z } from "zod";`,
    ``,
    `import { deep, deepClock, deepWrite, limit, viewer } from "./deps";`,
    `import { db } from "./units";`,
    beside,
    ``,
    `const input = z.string();`,
    `const work = operation({`,
    `  label: "${name}",`,
    `  input,`,
    `  faults: { Refused: z.void() },`,
    `  depends: { db, ${Object.entries(depends)
      .map(([key, unit]) => `${key}: ${unit}`)
      .join(", ")} },`,
    `  run: async ({ db, ${Object.keys(depends).join(", ")} }, { input, ${tools} }) => { ${go} },`,
    `});`,
    `const own = { input, depends: { work } };`,
    `const left = operation({ label: "${name}.left", ...own, run: ({ work }, { input }) => work.run({ input }) });`,
    `const right = operation({ label: "${name}.right", ...own, run: ({ work }, { input }) => work.run({ input }) });`,
    `export const ask = operation({`,
    `  label: "${name}.ask",`,
    `  input,`,
    `  depends: { left, right },`,
    `  run: ({ left, right }, { input }) => [left.run({ input }), right.run({ input })],`,
    `});`,
  ].join("\n");

const server = [
  `import { createScope, rpc } from "@tinkered/core";`,
  `import { z } from "zod";`,
  ``,
  ...Object.keys(works).map((name) => `import { ask as ${name} } from "../src/${name}";`),
  ``,
  `const word = { input: z.string(), output: z.any() };`,
  `const api = rpc({ ${Object.keys(works)
    .map((name) => `"${name}.at": word`)
    .join(", ")} });`,
  `createScope({ capsules: [api({ implement: { ${Object.keys(works)
    .map((name) => `"${name}.at": ${name}`)
    .join(", ")} } })] });`,
].join("\n");

const files: Record<string, string> = {
  ...shipped,
  "tsconfig.json": JSON.stringify({
    extends: at("base/tsconfig.json"),
    compilerOptions: { target: "esnext", module: "esnext", moduleResolution: "bundler" },
    include: ["src", "cmds"],
  }),
  "src/units.ts": units,
  "src/deps.ts": deps,
  "cmds/server.ts": server,
};

for (const each of Object.entries(works)) files[`src/${each[0]}.ts`] = moduleOf(each);

test(
  "a twice line names work that two operations of a call ask for, that costs something and gives the same answer",
  { timeout: 60_000 },
  () => {
    const folder = mkdtempSync(join(tmpdir(), "tinker-twice-"));
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(folder, path)), { recursive: true });
      writeFileSync(join(folder, path), text);
    }
    for (const name of ["@tinkered", "zod"]) {
      symlinkSync(at(`node_modules/${name}`), join(folder, "node_modules", name));
    }

    const { out } = main(["graph", folder], "/");
    rmSync(folder, { recursive: true });

    const lines = out.split("\n").filter((line) => line.startsWith("twice "));
    const named = Object.keys(steady).map(
      (name) => `twice ${name}.at ${name} by{${name}.left,${name}.right}`,
    );
    expect(lines).toEqual(named.sort());
  },
);
