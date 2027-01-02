import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterAll, expect, test } from "vitest";

import { main } from "@/index";

/** This package's folder: an app links its `node_modules`, with `tsc`, `vp`, Core and React. */
const at = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url));

const folders: string[] = [];

afterAll(() => {
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});

/** The issue move of the template: early returns, a ternary, a write at the end. */
const moveOf = (name: string, label: string, depends: string) => [
  `export const ${name} = operation({`,
  `  label: "${label}",`,
  `  depends: ${depends},`,
  `  run: ({ list, ok }, { random }) => {`,
  `    const now = ok.run() ? list.of({ id: "a" }).get() : undefined;`,
  `    if (!now) return { kind: "gone" as const };`,
  `    if (list.where({}).get().length > random.next()) return { kind: "stale" as const };`,
  ``,
  `    list.set({ ...now, version: now.version + 1 });`,
  `    return { kind: "moved" as const };`,
  `  },`,
  `});`,
];

/** Operations that name their cells, tags and calls in each way a `run` can. */
const ops = [
  `import { operation, transport } from "@tinkered/core";`,
  ``,
  `import { api, box, cells, count, flags, inTeam, issues, shelf } from "./units";`,
  ``,
  `const moveDeps = { list: issues.controller, ok: inTeam };`,
  ``,
  ...moveOf("move", "issue.move.do", "{ list: issues.controller, ok: inTeam }"),
  ``,
  ...moveOf("moveShared", "issue.move.shared", "moveDeps"),
  ``,
  ...moveOf("moveSpread", "issue.move.spread", "{ ...moveDeps }"),
  ``,
  `export const guard = operation({`,
  `  label: "guard",`,
  `  input: transport.hook.start,`,
  `  depends: { inTeam, list: issues.controller, on: flags.required },`,
  `  run: (deps, { input }) =>`,
  `    deps.list.get().length > 0 && deps.on.get("open")`,
  `      ? deps.inTeam.run()`,
  `      : input.refuse({}),`,
  `});`,
  ``,
  `export const tick = operation({`,
  `  label: "count.tick",`,
  `  depends: { total: count.controller, open: issues.where({}) },`,
  `  run({ total, open }) {`,
  `    if (open.get().length === total.get()) return;`,
  `    total.update((n) => n + 1);`,
  `  },`,
  `});`,
  ``,
  `export const look = operation({`,
  `  label: "issue.look",`,
  `  depends: { one: issues.of({ id: "a" }), list: issues.controller, all: issues },`,
  `  run({ one, list, all }) {`,
  `    const found = one.get();`,
  `    if (found || all.length === 0) {`,
  `      return;`,
  `    } else {`,
  `      list.delete({ id: String(found) });`,
  `      throw new Error("no issue a");`,
  `    }`,
  `  },`,
  `});`,
  ``,
  `export const clear = operation({`,
  `  label: "issue.clear.do",`,
  `  depends: { list: issues.controller, ok: inTeam },`,
  `  run: ({ list, ok }) => {`,
  `    const pick = ok.settle().status === "success" ? "drop" : "keep";`,
  `    switch (pick) {`,
  `      case "drop":`,
  `        list.delete({ id: "a" });`,
  `        return { kind: "cleared" as const };`,
  `      case "keep":`,
  `        return { kind: "kept" as const };`,
  `    }`,
  `  },`,
  `});`,
  ``,
  `export const again = operation({ label: "issues.inTeam.again", run: inTeam.run });`,
  ``,
  `export const moveAgain = operation({`,
  `  label: "issue.move.again",`,
  `  depends: moveDeps,`,
  `  run: move.run,`,
  `});`,
  ``,
  `export const hand = operation({`,
  `  label: "issue.hand",`,
  `  depends: moveDeps,`,
  `  run: (deps) => {`,
  `    const { list, ok: check } = deps;`,
  `    const all = [list];`,
  `    return check.run() ? all.length : 0;`,
  `  },`,
  `});`,
  ``,
  `export const pass = operation({`,
  `  label: "issue.pass",`,
  `  depends: moveDeps,`,
  `  run: (deps) => [deps].length,`,
  `});`,
  ``,
  `export const ping = operation({`,
  `  label: "issue.ping",`,
  `  depends: { ping: api.ping },`,
  `  run: ({ ping }) => ping.run(),`,
  `});`,
  ``,
  `export const raw = operation({`,
  `  label: "issue.raw",`,
  `  depends: { list: cells.list.controller },`,
  `  run: ({ list }) => list.set({ id: "r", version: 1 }),`,
  `});`,
  ``,
  `export const peek = operation({`,
  `  label: "issue.peek",`,
  `  depends: { some: cells.list.where({}) },`,
  `  run: ({ some }) => some.get().length,`,
  `});`,
  ``,
  `export const rename = operation({`,
  `  label: "issue.rename",`,
  `  depends: moveDeps,`,
  `  run: (deps) => {`,
  `    const all = deps;`,
  `    return Object.keys(all).length;`,
  `  },`,
  `});`,
  ``,
  `export const boxed = operation({`,
  `  label: "issue.boxed",`,
  `  depends: { inBox: box.required },`,
  `  run: ({ inBox }) => inBox.run(),`,
  `});`,
  ``,
  `export const pingAgain = operation({`,
  `  label: "issue.ping.again",`,
  `  depends: { ping: api.ping },`,
  `  run: ping.run,`,
  `});`,
  ``,
  `export const quoted = operation({`,
  `  label: "issue.quoted",`,
  `  depends: { "the-list": issues.controller },`,
  `  run: (deps) => {`,
  `    const { "the-list": list } = deps;`,
  `    return list.get().length;`,
  `  },`,
  `});`,
  ``,
  `export const late = operation({`,
  `  label: "issue.late",`,
  `  depends: { list: issues.controller },`,
  `  run: async (deps) => {`,
  `    const size = Promise.resolve().then(() => list.get().length);`,
  `    const { list } = deps;`,
  `    return size;`,
  `  },`,
  `});`,
  ``,
  `export const boxes = operation({`,
  `  label: "issue.boxes",`,
  `  depends: { every: box.all },`,
  `  run: ({ every }) => every.length,`,
  `});`,
  ``,
  `export const maybe = operation({`,
  `  label: "issue.maybe",`,
  `  depends: { held: box.optional },`,
  `  run: ({ held }) => held.present,`,
  `});`,
  ``,
  `export const shelved = operation({`,
  `  label: "issue.shelved",`,
  `  depends: { held: shelf.required },`,
  `  run: ({ held }) => held.length,`,
  `});`,
].join("\n");

/** What `look` touches: its bare `all` reads the cell's value. */
const looked =
  "issue.look exits{value} faults{} reads{issues.list.get,issues.list.of} " +
  "writes{issues.list.delete} calls{} uses{} needs{} tables{} tree{|| if else} own{3} depth{1} reach{0} weight{3}";

/** What each move touches, however its deps are written. */
const moved =
  "exits{gone,moved,stale} faults{} reads{issues.list.of,issues.list.where} writes{issues.list.set} " +
  "calls{issues.inTeam} uses{} needs{random} tables{} tree{issues.inTeam ?: if if} own{3} depth{1} reach{1} weight{3}";

/** The outside line of each app here: its `vite.config.ts`, 9 lines of code (ADR 0186). */
const rooted = "outside . files{1} lines{9}\n";

/** A graph as `tinker.graph` holds it: the format line first. */
const filed = (lines: string) => `# tinker.graph 8\n${lines}`;

/** The graph of `ops`: each name is a label, never the local name. */
const golden = [
  "count.tick exits{value} faults{} reads{count.get,issues.list.where} writes{count.update} calls{} uses{} needs{} tables{} tree{if .update} own{1} depth{1} reach{0} weight{1}",
  "guard exits{refused,value} faults{} reads{issues.list.get} writes{} calls{issues.inTeam} uses{} needs{} tables{} tree{&& ?:(issues.inTeam)} own{2} depth{1} reach{1} weight{3}",
  "issue.boxed exits{value} faults{?} reads{} writes{} calls{slot:box} uses{} needs{} tables{} tree{slot:box} own{0} depth{0} reach{1} weight{0}",
  "issue.boxes exits{value} faults{?} reads{} writes{} calls{slot:box} uses{} needs{} tables{} tree{} own{0} depth{0} reach{0} weight{0}",
  "issue.clear.do exits{cleared,kept} faults{} reads{} writes{issues.list.delete} " +
    "calls{issues.inTeam} uses{} needs{} tables{} tree{issues.inTeam ?: switch(case case)} own{2} depth{1} reach{1} weight{2}",
  "issue.hand exits{value} faults{} reads{?} writes{?} calls{issues.inTeam} uses{} needs{} tables{} tree{issues.inTeam ?:} own{1} depth{1} reach{1} weight{1}",
  "issue.late exits{value} faults{} reads{issues.list.get} writes{} calls{} uses{} needs{await} tables{} tree{.then} own{0} depth{1} reach{0} weight{0}",
  looked,
  "issue.maybe exits{value} faults{?} reads{} writes{} calls{slot:box} uses{} needs{} tables{} tree{} own{0} depth{0} reach{0} weight{0}",
  "issue.move.again exits{gone,moved,stale} faults{?} reads{?} writes{?} calls{?} uses{} needs{?} tables{put:?,read:?} tree{?} own{?} depth{?} reach{?} weight{?}",
  `issue.move.do ${moved}`,
  `issue.move.shared ${moved}`,
  `issue.move.spread ${moved}`,
  "issue.pass exits{value} faults{?} reads{?} writes{?} calls{?} uses{} needs{} tables{} tree{} own{0} depth{0} reach{0} weight{0}",
  "issue.peek exits{value} faults{} reads{?} writes{} calls{} uses{} needs{tag:?} tables{} tree{} own{0} depth{0} reach{0} weight{0}",
  "issue.ping exits{value} faults{?} reads{} writes{} calls{?} uses{} needs{} tables{} tree{?} own{0} depth{0} reach{0} weight{0}",
  "issue.ping.again exits{value} faults{?} reads{?} writes{?} calls{?} uses{} needs{?} tables{put:?,read:?} tree{?} own{?} depth{?} reach{?} weight{?}",
  "issue.quoted exits{value} faults{} reads{issues.list.get} writes{} calls{} uses{} needs{} tables{} tree{} own{0} depth{0} reach{0} weight{0}",
  "issue.raw exits{value} faults{} reads{?} writes{?} calls{} uses{} needs{tag:?} tables{} tree{} own{0} depth{0} reach{0} weight{0}",
  "issue.rename exits{value} faults{?} reads{?} writes{?} calls{?} uses{} needs{} tables{} tree{} own{0} depth{0} reach{0} weight{0}",
  "issue.shelved exits{value} faults{} reads{?} writes{?} calls{} uses{} needs{} tables{} tree{} own{0} depth{0} reach{0} weight{0}",
  "issues.inTeam exits{value} faults{} reads{} writes{} calls{} uses{} needs{random} tables{} tree{} own{0} depth{0} reach{0} weight{0}",
  "issues.inTeam.again exits{value} faults{} reads{} writes{} calls{} uses{} needs{?} tables{put:?,read:?} tree{?} own{?} depth{?} reach{?} weight{?}",
  "same PnR32M8m src/ops.ts#move src/ops.ts#moveShared src/ops.ts#moveSpread",
  rooted.trimEnd(),
  "",
].join("\n");

const configs = {
  "package.json": JSON.stringify({ name: "app", private: true, type: "module" }),
  "tsconfig.json": JSON.stringify({
    extends: at("base/tsconfig.json"),
    compilerOptions: { target: "esnext", module: "esnext", moduleResolution: "bundler" },
    include: ["src"],
  }),
  "vite.config.ts": [
    `import { defineConfig } from "vite-plus";`,
    ``,
    `import { gates } from "${at("src/config.ts")}";`,
    ``,
    `export default defineConfig({`,
    `  lint: {`,
    `    ignorePatterns: ["node_modules/**"],`,
    `    options: { typeAware: true },`,
    `    overrides: [{ files: ["src/**"], rules: gates }],`,
    `  },`,
    `});`,
  ].join("\n"),
  "src/units.ts": [
    `import { data, keyedData, operation, tag } from "@tinkered/core";`,
    ``,
    `type Issue = { id: string; version: number };`,
    ``,
    `export const issues = keyedData({`,
    `  label: "issues.list",`,
    `  `,
    `  key: (issue: Issue) => ({ id: issue.id }),`,
    `});`,
    ``,
    `export const count = data({ label: "count", initial: 0 });`,
    ``,
    `export const flags = tag<Map<string, boolean>>({ label: "flags" });`,
    ``,
    `export const shelf = tag<typeof issues>({ label: "shelf" });`,
    ``,
    `export const inTeam = operation({`,
    `  label: "issues.inTeam",`,
    `  run: (_, { random }) => random.next() < 0.5,`,
    `});`,
    ``,
    `export const api = { ping: inTeam };`,
    ``,
    `export const box = tag<typeof inTeam>({ label: "box" });`,
    ``,
    `export const cells = { list: issues };`,
  ].join("\n"),
};

/** A fresh app with these files over the configs. */
function appOf(files: Record<string, string>) {
  const folder = mkdtempSync(join(tmpdir(), "tinker-graph-app-"));
  folders.push(folder);
  symlinkSync(at("node_modules"), join(folder, "node_modules"));

  for (const [path, text] of Object.entries({ ...configs, ...files })) {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), text);
  }
  return folder;
}

/** The head of each finding: path, line, rule id and what is there. */
const findings = (out: string) => out.split("\n").filter((line) => /^\S+:\d+ /.test(line));

test(
  "`tinker graph` prints each operation's exits and all its run touches, by label",
  { timeout: 60_000 },
  () => {
    const folder = appOf({ "src/ops.ts": ops });

    const { code, out } = main(["graph", folder], "/");

    expect(code).toBe(0);
    expect(out).toBe(golden);
  },
);

test(
  "with types: tsrs, the app's tsrs reads the same graph (ADR 0190)",
  { timeout: 60_000 },
  () => {
    const folder = appOf({ "src/ops.ts": ops, "tinker.json": `{ "types": "tsrs" }` });

    const { code, out } = main(["graph", folder], "/");

    expect(code).toBe(0);
    expect(out).toBe(golden);
  },
);

test(
  "code that matches its tinker.graph passes, with Windows line ends too",
  { timeout: 60_000 },
  () => {
    const folder = appOf({
      "src/ops.ts": ops,
      "tinker.graph": filed(golden).replaceAll("\n", "\r\n"),
    });

    const { code, out } = main(["check", folder], "/");

    expect(code).toBe(0);
    expect(out.split("\n")).toEqual([
      "ran: bun check, lint, rules (2 files), graph (23 operations, 0 views)",
      "warnings: 1 (they do not fail the check)",
      "src/ops.ts:10 tinker/same 3 functions have the same code, over 2: " +
        "src/ops.ts#move, src/ops.ts#moveShared, src/ops.ts#moveSpread",
      "  fix: keep one of them, and use it in each place",
      "tinker check: OK",
      "",
    ]);
  },
);

test("a write the file does not list is one finding at the operation", { timeout: 60_000 }, () => {
  const file = golden.replace(
    `issue.move.do ${moved}`,
    `issue.move.do ${moved.replace("writes{issues.list.set}", "writes{}")}`,
  );
  const folder = appOf({ "src/ops.ts": ops, "tinker.graph": filed(file) });

  const { code, out } = main(["check", folder], "/");

  expect(code).toBe(1);
  expect(findings(out)).toEqual([
    "src/ops.ts:7 tinker/graph issue.move.do: writes{issues.list.set}, tinker.graph says writes{}",
  ]);
  expect(out).toContain(
    "\nran: bun check, lint, rules (2 files), graph (23 operations, 0 views, 1 finding)\ntinker check: graph failed.\n",
  );
});

test(
  "a line that lacks one part is one finding for that part, not for each later part (#68)",
  { timeout: 60_000 },
  () => {
    const lacking = moved.replace("faults{} ", "");
    const file = golden.replace(`issue.move.do ${moved}`, `issue.move.do ${lacking} extra{x}`);
    const folder = appOf({ "src/ops.ts": ops, "tinker.graph": filed(file) });

    const { code, out } = main(["check", folder], "/");

    expect(code).toBe(1);
    expect(findings(out)).toEqual([
      "src/ops.ts:7 tinker/graph issue.move.do: faults{}, tinker.graph says nothing; " +
        "no extra, tinker.graph says extra{x}",
    ]);
  },
);

test(
  "an operation the file lacks and a line the code lacks are findings",
  { timeout: 60_000 },
  () => {
    const look = `${looked}\n`;
    const file = `${golden.replace(look, "")}issue.old.do exits{gone} faults{} reads{} writes{} calls{}\n`;
    const folder = appOf({ "src/ops.ts": ops, "tinker.graph": filed(file) });

    const { code, out } = main(["check", folder], "/");

    expect(code).toBe(1);
    expect(findings(out)).toEqual([
      "src/ops.ts:65 tinker/graph issue.look: not in tinker.graph",
      "tinker.graph:26 tinker/graph issue.old.do: in tinker.graph, not in the code",
    ]);
  },
);

test("an op labelled view keeps its one-word key in the file", { timeout: 60_000 }, () => {
  const op = [
    `import { operation } from "@tinkered/core";`,
    ``,
    `export const view = operation({ label: "view", run: () => 1 });`,
  ].join("\n");
  const graph = [
    "# tinker.graph 8",
    "issues.inTeam exits{value} faults{} reads{} writes{} calls{} uses{} needs{random} tables{} tree{} own{0} depth{0} reach{0} weight{0}",
    "view exits{value} faults{} reads{} writes{} calls{} uses{} needs{} tables{} tree{} own{0} depth{0} reach{0} weight{0}",
    rooted.trimEnd(),
    "",
  ].join("\n");
  const folder = appOf({ "src/ops.ts": op, "tinker.graph": graph });

  const { code, out } = main(["check", folder], "/");

  expect(findings(out)).toEqual([]);
  expect(code).toBe(0);
});

/** A mail capsule of the capsule skill: `send` hands a letter to the op its slot holds. */
const mailUnits = [
  `import { capsule, data, operation, tag, type Operation } from "@tinkered/core";`,
  ``,
  `const backend = tag<Operation.Handle<void, string>>({ label: "mail.backend" });`,
  ``,
  `const send = operation({`,
  `  label: "mail.send",`,
  `  depends: { backend },`,
  `  run: ({ backend }, { input }: { input: string }) => backend.run({ input }),`,
  `});`,
  ``,
  `const sent = data({ label: "mail.sent", initial: 0 });`,
  ``,
  `export const mail = capsule({`,
  `  label: "mail",`,
  `  config: { backend: backend.required },`,
  `  exports: { send, sent },`,
  `});`,
].join("\n");

test(
  "an op a capsule exports is named through the capsule; an op slot is named by its tag (#69)",
  { timeout: 60_000 },
  () => {
    const welcome = [
      `import { operation } from "@tinkered/core";`,
      ``,
      `import { mail } from "./units";`,
      ``,
      `export const welcome = operation({`,
      `  label: "mail.welcome",`,
      `  depends: { send: mail.send, count: mail.sent.controller },`,
      `  run: ({ send, count }) => {`,
      `    count.set(count.get() + 1);`,
      `    return send.run({ input: "You are in." });`,
      `  },`,
      `});`,
    ].join("\n");
    const folder = appOf({ "src/units.ts": mailUnits, "src/ops.ts": welcome });

    const { code, out } = main(["graph", folder], "/");

    expect(out).toBe(
      "mail.send exits{value} faults{?} reads{} writes{} calls{slot:mail.backend} uses{} needs{} tables{} tree{slot:mail.backend} own{0} depth{0} reach{1} weight{0}\n" +
        "mail.welcome exits{value} faults{} reads{mail.sent.get} writes{mail.sent.set} " +
        "calls{mail.send} uses{} needs{} tables{} tree{mail.send} own{0} depth{0} reach{2} weight{0}\n" +
        "capsule mail exports{send=mail.send,sent=mail.sent} governs{} config{backend} hooks{}\n" +
        rooted,
    );
    expect(code).toBe(0);
  },
);

test("a loop over a list slot names the slot, not `?` (#71)", { timeout: 60_000 }, () => {
  const units = [
    `import { operation, tag, type Operation } from "@tinkered/core";`,
    ``,
    `const listener = tag<Operation.Handle<unknown, string>>({ label: "signup.on" });`,
    ``,
    `export const join = operation({`,
    `  label: "signup.join",`,
    `  depends: { on: listener.all },`,
    `  run: async ({ on }, { input }: { input: string }) => {`,
    `    for (const each of on) await each.run({ input });`,
    `  },`,
    `});`,
  ].join("\n");
  const folder = appOf({ "src/units.ts": units, "src/ops.ts": "export {};\n" });

  const { code, out } = main(["graph", folder], "/");

  expect(out).toBe(
    "signup.join exits{value} faults{?} reads{} writes{} calls{slot:signup.on} uses{} needs{await} tables{} tree{for} own{1} depth{1} reach{0} weight{1}\n" +
      rooted,
  );
  expect(code).toBe(0);
});

/**
 * Capsules whose hooks run ops, wrap one, write a cell or hand `run` on, and one whose hook
 * touches nothing.
 */
const hooked = [
  `import { capsule, data, isEventFor, operation, resource, type Operation, type Scope } from "@tinkered/core";`,
  ``,
  `const seen = data<string[]>({ label: "tap.seen", initial: [] });`,
  ``,
  `const kept = { role: "state", explain: "Each letter the tap saw" } as const;`,
  ``,
  `const pumps = { role: "handler", explain: "Sends one letter per tick" } as const;`,
  ``,
  `export const send = operation({`,
  `  label: "mail.send",`,
  `  run: (_, { input }: { input: string }) => input,`,
  `});`,
  ``,
  `export const pump = operation({ label: "dispatch.pump", run: () => undefined });`,
  ``,
  `export const tap = capsule({`,
  `  label: "tap",`,
  `  exports: { seen },`,
  `  hooks: {`,
  `    run(event) {`,
  `      if (isEventFor(event, send)) {`,
  `        const letter = event.input;`,
  `        event.load(seen, kept).update((list) => [...list, letter]);`,
  `      }`,
  `      return event.next();`,
  `    },`,
  `  },`,
  `});`,
  ``,
  `export const dispatch = capsule({`,
  `  label: "dispatch",`,
  `  hooks: {`,
  `    async start({ next, run }) {`,
  `      await next();`,
  `      void run(pump, {}, pumps);`,
  `    },`,
  `  },`,
  `});`,
  ``,
  `export const relay = capsule({`,
  `  label: "relay",`,
  `  hooks: {`,
  `    async start({ next, run }) {`,
  `      await next();`,
  `      return (op: Operation.Handle<unknown, string>) => run(op, { input: "a" }, pumps);`,
  `    },`,
  `  },`,
  `});`,
  ``,
  `export const quiet = capsule({`,
  `  label: "quiet",`,
  `  hooks: {`,
  `    async start({ next }) {`,
  `      await next();`,
  `    },`,
  `  },`,
  `});`,
  ``,
  `export const keep = capsule({`,
  `  label: "keep",`,
  `  hooks: {`,
  `    async start({ next, run, load }) {`,
  `      await next();`,
  `      const list = load(seen, kept);`,
  `      return { run, list };`,
  `    },`,
  `  },`,
  `});`,
  ``,
  `export const routes = capsule({`,
  `  label: "routes",`,
  `  hooks: {`,
  `    async start({ next }) {`,
  `      await next();`,
  `      return (scope: Scope.Handle) => scope.run(send, { input: "a" });`,
  `    },`,
  `  },`,
  `});`,
  ``,
  `const pool = resource({ label: "mail.pool", factory: () => 2 });`,
  ``,
  `export const warm = capsule({`,
  `  label: "warm",`,
  `  hooks: {`,
  `    async start({ load, next }) {`,
  `      await load(pool, pumps);`,
  `      await next();`,
  `    },`,
  `  },`,
  `});`,
].join("\n");

/**
 * The hook lines of `hooked`: an op the graph cannot name is `?`, and so is each unit a
 * `run` or a `load` handed on may touch. A scope a callback gets runs ops too. A loaded
 * resource is a use, as in an op's `depends`.
 */
const hookLines = [
  "hook dispatch#start reads{} writes{} runs{dispatch.pump} wraps{} uses{}",
  "hook keep#start reads{?} writes{?} runs{?} wraps{} uses{}",
  "hook relay#start reads{} writes{} runs{?} wraps{} uses{}",
  "hook routes#start reads{} writes{} runs{mail.send} wraps{} uses{}",
  "hook tap#run reads{} writes{tap.seen.update} runs{} wraps{mail.send} uses{}",
  "hook warm#start reads{} writes{} runs{} wraps{} uses{mail.pool}",
];

test(
  "a capsule hook gets a hook line: what it reads, writes, runs and wraps (#72)",
  { timeout: 60_000 },
  () => {
    const folder = appOf({ "src/units.ts": hooked, "src/ops.ts": "export {};\n" });

    const { code, out } = main(["graph", folder], "/");

    expect(out.split("\n").filter((line) => line.startsWith("hook "))).toEqual(hookLines);
    expect(code).toBe(0);
  },
);

/** A hook that asks `isEventFor` about a cell, and about an op it got as a value. */
const picks = [
  hooked,
  ``,
  `const picked: Operation.Handle<unknown, string>[] = [send];`,
  ``,
  `export const pick = capsule({`,
  `  label: "pick",`,
  `  hooks: {`,
  `    run(event) {`,
  `      for (const op of picked) if (isEventFor(event, op)) return event.next();`,
  `      return event.next();`,
  `    },`,
  `    write(event) {`,
  `      if (isEventFor(event, seen)) void event.run(send, { input: "a" }, pumps);`,
  `      event.next();`,
  `    },`,
  `  },`,
  `});`,
].join("\n");

test("isEventFor of a cell wraps nothing (ADR 0187)", { timeout: 60_000 }, () => {
  const folder = appOf({ "src/units.ts": picks, "src/ops.ts": "export {};\n" });

  const { out } = main(["graph", folder], "/");

  expect(out.split("\n").filter((line) => line.startsWith("hook pick#write"))).toEqual([
    "hook pick#write reads{} writes{} runs{mail.send} wraps{} uses{}",
  ]);
});

test("isEventFor of an op the graph cannot name wraps ? (ADR 0187)", { timeout: 60_000 }, () => {
  const folder = appOf({ "src/units.ts": picks, "src/ops.ts": "export {};\n" });

  const { out } = main(["graph", folder], "/");

  expect(out.split("\n").filter((line) => line.startsWith("hook pick#run"))).toEqual([
    "hook pick#run reads{} writes{} runs{} wraps{?} uses{}",
  ]);
});

test(
  "a hook line the file lacks or says wrong is a finding at the hook (#72)",
  { timeout: 60_000 },
  () => {
    const folder = appOf({ "src/units.ts": hooked, "src/ops.ts": "export {};\n" });
    main(["graph", folder, "--write"], "/");
    const path = join(folder, "tinker.graph");
    const text = readFileSync(path, "utf8");
    writeFileSync(path, text.replace("wraps{mail.send}", "wraps{}").replace(/hook relay.*\n/, ""));

    const { code, out } = main(["check", folder], "/");

    expect(code).toBe(1);
    expect(findings(out)).toEqual([
      "src/units.ts:20 tinker/graph hook tap#run: wraps{mail.send}, tinker.graph says wraps{}",
      "src/units.ts:43 tinker/graph hook relay#start: not in tinker.graph",
    ]);
  },
);

test("no tinker.graph is one finding that says to write it", { timeout: 60_000 }, () => {
  const folder = appOf({ "src/ops.ts": ops });

  const { code, out } = main(["check", folder], "/");

  expect(code).toBe(1);
  expect(findings(out)).toEqual([
    "tinker.graph:1 tinker/graph there is no tinker.graph: " +
      "run `tinker graph --write` and commit it",
  ]);
});

test(
  "a tinker.graph an older CLI wrote is one finding that says to write it again (#68)",
  { timeout: 60_000 },
  () => {
    const old = golden.replaceAll(" uses{}", "");
    const folder = appOf({ "src/ops.ts": ops, "tinker.graph": old });

    const { code, out } = main(["check", folder], "/");

    expect(code).toBe(1);
    expect(findings(out)).toEqual([
      "tinker.graph:1 tinker/graph tinker.graph has format 1; this CLI writes format 8: " +
        "run `tinker graph --write`, read the diff, and commit it",
    ]);
  },
);

test(
  "a tinker.graph of format 3 is one finding that says to write it again (ADR 0186)",
  { timeout: 60_000 },
  () => {
    const old = `# tinker.graph 3\n${golden.replace(rooted, "")}`;
    const folder = appOf({ "src/ops.ts": ops, "tinker.graph": old });

    const { code, out } = main(["check", folder], "/");

    expect(code).toBe(1);
    expect(findings(out)).toEqual([
      "tinker.graph:1 tinker/graph tinker.graph has format 3; this CLI writes format 8: " +
        "run `tinker graph --write`, read the diff, and commit it",
    ]);
  },
);

/** An op, so the app has a graph: the outside lines end it. */
const oneOp = `import { operation } from "@tinkered/core";\n\nexport const one = operation({ label: "one", run: () => 1 });\n`;

test(
  "the graph ends with a line per top folder of code outside src, cmds and tinker: its files and code lines (ADR 0186)",
  { timeout: 60_000 },
  () => {
    const folder = appOf({
      "src/ops.ts": oneOp,
      "lib/a.ts": [
        `/** A doc that spans`,
        ` * two lines. */`,
        `export const url = "http://x"; // a comment after code`,
        ``,
        `// a line comment`,
        `   `,
        `/* a block`,
        `   comment */`,
        `export const page = \`a`,
        ``,
        `b\`;`,
      ].join("\n"),
      "lib/types.d.ts": "export type A = string;\n",
      "scripts/b.mjs": `#!/usr/bin/env node\nconsole.log("// not a comment");\n`,
      "ui/note.tsx": [
        `/* a comment */ const slashes = /\\/\\/ \\/\\*/;`,
        `const text = \`\${slashes}`,
        `// no comment \${slashes} // none`,
        `/* none \${slashes}`,
        `// none\`; /* a comment`,
        `that ends */ export const note = (`,
        `  <p>`,
        `    // no comment`,
        ``,
        `    {/* a comment */}`,
        `    {text}`,
        `  </p>`,
        `);`,
      ].join("\n"),
      "tinker/x.ts": "export const x = 1;\n",
      "cmds/y.ts": "export const y = 1;\n",
      ".cache/z.js": "export const z = 1;\n",
      "notes.md": "# notes\n",
    });

    const { code, out } = main(["graph", folder], "/");

    expect(out.split("\n").filter((line) => line.startsWith("outside "))).toEqual([
      "outside . files{1} lines{9}",
      "outside lib files{1} lines{3}",
      "outside scripts files{1} lines{1}",
      "outside ui files{1} lines{12}",
    ]);
    expect(code).toBe(0);
  },
);

test(
  "an app with no op still gets its outside lines, so it needs a tinker.graph (ADR 0186)",
  { timeout: 60_000 },
  () => {
    const folder = appOf({
      "src/units.ts": "export const x = 1;\n",
      "lib/a.ts": "export const a = 1;\n",
    });

    const { code, out } = main(["graph", folder], "/");
    const checked = main(["check", folder, "--no-tests"], "/");

    expect(out.split("\n").filter(Boolean)).toEqual([
      "outside . files{1} lines{9}",
      "outside lib files{1} lines{1}",
    ]);
    expect(code).toBe(0);
    expect(findings(checked.out)).toEqual([
      "tinker.graph:1 tinker/graph there is no tinker.graph: run `tinker graph --write` and commit it",
    ]);
  },
);

test(
  "in a git repo, the outside lines count only the files git shows: an ignored dist adds nothing",
  { timeout: 60_000 },
  () => {
    const folder = appOf({
      "src/ops.ts": oneOp,
      ".gitignore": "node_modules\ndist/\n",
      "dist/x.js": "export const x = 1;\n",
      "lib/a.ts": "export const a = 1;\n",
    });
    execFileSync("git", ["init", "-q"], { cwd: folder, env: { PATH: process.env.PATH } });

    const { code, out } = main(["graph", folder], "/");

    expect(out.split("\n").filter((line) => line.startsWith("outside "))).toEqual([
      "outside . files{1} lines{9}",
      "outside lib files{1} lines{1}",
    ]);
    expect(code).toBe(0);
  },
);

/** The ops of ADR 0186's example: `order.place` calls three ops, one with an `if` of its own. */
const shop = [
  `import { operation } from "@tinkered/core";`,
  ``,
  `export const capture = operation({ label: "order.capture", run: () => 1 });`,
  ``,
  `export const hold = operation({ label: "cart.hold", run: () => 1 });`,
  ``,
  `export const reorder = operation({`,
  `  label: "stock.reorder",`,
  `  run: (_, { random }) => {`,
  `    if (random.next() < 0.5) return 1;`,
  `    return 0;`,
  `  },`,
  `});`,
  ``,
  `export const place = operation({`,
  `  label: "order.place",`,
  `  depends: { capture, reorder, hold },`,
  `  run: ({ capture, reorder, hold }, { random }) => {`,
  `    if (random.next() < 0.5) {`,
  `      capture.run();`,
  `      if (random.next() < 0.1) reorder.run();`,
  `    } else {`,
  `      hold.run();`,
  `    }`,
  `  },`,
  `});`,
].join("\n");

test(
  "an op line ends with its tree, its own weight, and its depth and weight through its calls (ADR 0186)",
  { timeout: 60_000 },
  () => {
    const folder = appOf({ "src/ops.ts": shop });

    const { code, out } = main(["graph", folder], "/");

    const lines = out.split("\n");
    expect(lines.find((line) => line.startsWith("order.place "))).toMatch(
      / tree\{if\(order\.capture if\(stock\.reorder\)\) else\(cart\.hold\)\} own\{4\} depth\{3\} reach\{3\} weight\{11\}$/,
    );
    expect(lines.find((line) => line.startsWith("stock.reorder "))).toMatch(
      / tree\{if\} own\{1\} depth\{1\} reach\{0\} weight\{1\}$/,
    );
    expect(code).toBe(0);
  },
);

test(
  "a callback is named by the method that takes it, with a dot, and adds depth but no point (ADR 0186)",
  { timeout: 60_000 },
  () => {
    const ops = [
      `import { operation } from "@tinkered/core";`,
      ``,
      `export const r = operation({ label: "stock.r", run: (_, { input }: { input: number }) => input });`,
      ``,
      `export const all = operation({`,
      `  label: "stock.all",`,
      `  depends: { r },`,
      `  run: (deps) => [1, 2].map((x) => deps.r.run({ input: x })),`,
      `});`,
    ].join("\n");
    const folder = appOf({ "src/ops.ts": ops });

    const { code, out } = main(["graph", folder], "/");

    expect(out.split("\n").find((line) => line.startsWith("stock.all "))).toMatch(
      / tree\{\.map\(stock\.r\)\} own\{0\} depth\{1\} reach\{1\} weight\{1\}$/,
    );
    expect(code).toBe(0);
  },
);

test(
  "each tree rule: ??, else if, a catch block, while, do, a jump to a label, fn, .catch and a mixed logical run (ADR 0186)",
  { timeout: 60_000 },
  () => {
    const ops = [
      `import { operation } from "@tinkered/core";`,
      ``,
      `const leaf = operation({ label: "k.leaf", run: () => 1 });`,
      ``,
      `export const rules = operation({`,
      `  label: "k.rules",`,
      `  depends: { leaf },`,
      `  run: ({ leaf }, { random }) => {`,
      `    const n = random.next();`,
      `    const pick = n ?? 0;`,
      `    if (n < 0.1) leaf.run();`,
      `    else if (n < 0.2) leaf.run();`,
      `    else leaf.run();`,
      `    try {`,
      `      leaf.run();`,
      `    } catch {`,
      `      leaf.run();`,
      `    }`,
      `    let i = 0;`,
      `    while (i < 2) i += 1;`,
      `    do i -= 1;`,
      `    while (i > 0);`,
      `    outer: for (const a of [1, 2]) {`,
      `      for (const b of [1, 2]) {`,
      `        if (a === b) continue outer;`,
      `        if (b > a) break outer;`,
      `      }`,
      `    }`,
      `    const f = () => leaf.run();`,
      `    void Promise.resolve(f()).catch(() => leaf.run());`,
      `    return (n > 0 && pick > 0) || n < 1;`,
      `  },`,
      `});`,
    ].join("\n");
    const folder = appOf({ "src/ops.ts": ops });

    const { code, out } = main(["graph", folder], "/");

    const line = out.split("\n").find((each) => each.startsWith("k.rules ")) ?? "";
    expect(line.slice(line.indexOf(" tree{"))).toBe(
      " tree{?? if(k.leaf) else(k.leaf) else(k.leaf) k.leaf catch(k.leaf) while while" +
        " for(for(if(continue) if(break))) fn(k.leaf) .catch(k.leaf) && ||} own{19} depth{3} reach{1} weight{19}",
    );
    expect(code).toBe(0);
  },
);

test(
  "a callback a function takes is named by it, a held one is fn, and Object.freeze(v) reads as v (ADR 0186)",
  { timeout: 60_000 },
  () => {
    const ops = [
      `import { operation } from "@tinkered/core";`,
      ``,
      `export const r = operation({ label: "stock.r", run: (_, { input }: { input: number }) => input });`,
      ``,
      `export const all = operation({`,
      `  label: "stock.all",`,
      `  depends: { r },`,
      `  run: (deps) => {`,
      `    const f = Object.freeze(() => deps.r.run({ input: 1 }));`,
      `    setTimeout(() => deps.r.run({ input: 2 }));`,
      `    return Promise.resolve(f()).catch(() => deps.r.run({ input: 3 }));`,
      `  },`,
      `});`,
    ].join("\n");
    const folder = appOf({ "src/ops.ts": ops });

    const { code, out } = main(["graph", folder], "/");

    expect(out.split("\n").find((line) => line.startsWith("stock.all "))).toMatch(
      / tree\{fn\(stock\.r\) setTimeout\(stock\.r\) \.catch\(stock\.r\)\} own\{0\} depth\{1\} reach\{1\} weight\{1\}$/,
    );
    expect(code).toBe(0);
  },
);

test(
  "an op in a call cycle adds 1, and the walk stops at an op it has reached (ADR 0186)",
  { timeout: 60_000 },
  () => {
    const ping = [
      `import { operation } from "@tinkered/core";`,
      ``,
      `import { pong } from "./pong";`,
      ``,
      `export const ping = operation({`,
      `  label: "game.ping",`,
      `  depends: { pong },`,
      `  run: ({ pong }, { random }) => (random.next() < 0.5 ? pong.run() : 0),`,
      `});`,
    ].join("\n");
    const pong = ping
      .replace(`import { pong } from "./pong";`, `import { ping } from "./ping";`)
      .replaceAll("pong", "ping")
      .replace("export const ping", "export const pong")
      .replace("game.ping", "game.pong");
    const folder = appOf({ "src/ping.ts": ping, "src/pong.ts": pong });

    const { code, out } = main(["graph", folder], "/");

    expect(out.split("\n").filter((line) => line.startsWith("game."))).toEqual([
      expect.stringMatching(
        /^game\.ping .* tree\{\?:\(game\.pong\)\} own\{2\} depth\{2\} reach\{1\} weight\{8\}$/,
      ),
      expect.stringMatching(
        /^game\.pong .* tree\{\?:\(game\.ping\)\} own\{2\} depth\{2\} reach\{1\} weight\{8\}$/,
      ),
    ]);
    expect(code).toBe(0);
  },
);

test(
  "an op reached through two calls counts once, at the shallowest depth it is reached (ADR 0186)",
  { timeout: 60_000 },
  () => {
    const ops = [
      `import { operation } from "@tinkered/core";`,
      ``,
      `const c = operation({`,
      `  label: "k.c",`,
      `  run: (_, { random }) => {`,
      `    if (random.next() < 0.5) return 1;`,
      `    return 0;`,
      `  },`,
      `});`,
      ``,
      `const a = operation({`,
      `  label: "k.a",`,
      `  depends: { c },`,
      `  run: ({ c }, { random }) => {`,
      `    if (random.next() < 0.5) c.run();`,
      `  },`,
      `});`,
      ``,
      `const b = operation({`,
      `  label: "k.b",`,
      `  depends: { c },`,
      `  run: ({ c }) => {`,
      `    for (const _ of [1]) c.run();`,
      `  },`,
      `});`,
      ``,
      `export const top = operation({`,
      `  label: "k.top",`,
      `  depends: { a, b },`,
      `  run: ({ a, b }) => {`,
      `    a.run();`,
      `    b.run();`,
      `  },`,
      `});`,
    ].join("\n");
    const folder = appOf({ "src/ops.ts": ops });

    const { code, out } = main(["graph", folder], "/");

    expect(out.split("\n").find((line) => line.startsWith("k.top "))).toMatch(
      / tree\{k\.a k\.b\} own\{0\} depth\{2\} reach\{3\} weight\{5\}$/,
    );
    expect(code).toBe(0);
  },
);

test(
  "in a call cycle, an op's weight does not hang on the order of its calls (ADR 0186)",
  { timeout: 60_000 },
  () => {
    const b = [
      `import { operation } from "@tinkered/core";`,
      ``,
      `import { c } from "./c";`,
      ``,
      `export const b = operation({`,
      `  label: "k.b",`,
      `  depends: { c },`,
      `  run: ({ c }, { random }) => {`,
      `    if (random.next() < 0.5) c.run();`,
      `  },`,
      `});`,
    ].join("\n");
    const c = [
      `import { operation } from "@tinkered/core";`,
      ``,
      `import { b } from "./b";`,
      ``,
      `export const c = operation({ label: "k.c", depends: { b }, run: ({ b }) => b.run() });`,
    ].join("\n");
    const x = [
      `import { operation } from "@tinkered/core";`,
      ``,
      `import { b } from "./b";`,
      `import { c } from "./c";`,
      ``,
      `export const x1 = operation({`,
      `  label: "k.x1",`,
      `  depends: { b, c },`,
      `  run: ({ b, c }) => {`,
      `    b.run();`,
      `    c.run();`,
      `  },`,
      `});`,
      ``,
      `export const x2 = operation({`,
      `  label: "k.x2",`,
      `  depends: { b, c },`,
      `  run: ({ b, c }) => {`,
      `    c.run();`,
      `    b.run();`,
      `  },`,
      `});`,
    ].join("\n");
    const folder = appOf({ "src/b.ts": b, "src/c.ts": c, "src/x.ts": x });

    const { code, out } = main(["graph", folder], "/");

    expect(out.split("\n").filter((line) => line.startsWith("k.x"))).toEqual([
      expect.stringMatching(
        /^k\.x1 .* tree\{k\.b k\.c\} own\{0\} depth\{1\} reach\{2\} weight\{3\}$/,
      ),
      expect.stringMatching(
        /^k\.x2 .* tree\{k\.c k\.b\} own\{0\} depth\{1\} reach\{2\} weight\{3\}$/,
      ),
    ]);
    expect(code).toBe(0);
  },
);

/** `stock.save`, and ops that call it under a loop and an `if`. */
const saves = [
  `import { operation } from "@tinkered/core";`,
  ``,
  `const save = operation({ label: "stock.save", run: () => 1 });`,
  ``,
  `export const fill = operation({`,
  `  label: "cart.fill",`,
  `  depends: { save },`,
  `  run: ({ save }) => {`,
  `    for (const x of [1, 2]) {`,
  `      if (x > 1) save.run();`,
  `    }`,
  `  },`,
  `});`,
  ``,
  `export const place = operation({`,
  `  label: "order.place",`,
  `  depends: { save },`,
  `  run: ({ save }, { random }) => {`,
  `    if (random.next() < 0.5) save.run();`,
  `    for (const x of [3]) {`,
  `      if (x > 2) save.run();`,
  `    }`,
  `  },`,
  `});`,
  ``,
  `export const once = operation({`,
  `  label: "order.once",`,
  `  depends: { save },`,
  `  run: ({ save }, { random }) => (random.next() < 0.5 ? 0 : save.run()),`,
  `});`,
].join("\n");

/** The copy lines of a graph `tinker graph` printed. */
const copiesIn = (out: string) => out.split("\n").filter((line) => line.startsWith("copy "));

test(
  "a subtree of 3 nodes with an op call, in two ops, is one copy line; one of 2 nodes is none (ADR 0186)",
  { timeout: 60_000 },
  () => {
    const folder = appOf({ "src/ops.ts": saves });

    const { code, out } = main(["graph", folder], "/");

    expect(copiesIn(out)).toEqual(["copy for(if(stock.save)) cart.fill order.place"]);
    expect(code).toBe(0);
  },
);

test(
  "a copy twice in one op names the op twice, and a copy inside a bigger copy is not shown (ADR 0186)",
  { timeout: 60_000 },
  () => {
    const block = [
      `    if (random.next() < 0.5) {`,
      `      for (const x of [1, 2]) {`,
      `        if (x > 1) save.run();`,
      `      }`,
      `    }`,
    ];
    const ops = [
      `import { operation } from "@tinkered/core";`,
      ``,
      `const save = operation({ label: "stock.save", run: () => 1 });`,
      ``,
      `export const twice = operation({`,
      `  label: "order.twice",`,
      `  depends: { save },`,
      `  run: ({ save }, { random }) => {`,
      ...block,
      ...block,
      `  },`,
      `});`,
    ].join("\n");
    const folder = appOf({ "src/ops.ts": ops });

    const { code, out } = main(["graph", folder], "/");

    expect(copiesIn(out)).toEqual(["copy if(for(if(stock.save))) order.twice order.twice"]);
    expect(code).toBe(0);
  },
);

test(
  "a part of two bigger copies shows when no one copy holds all its places (Baxter; ADR 0186)",
  { timeout: 60_000 },
  () => {
    const inner = [`      for (const x of [1, 2]) {`, `        if (x > 1) save.run();`, `      }`];
    const opOf = (label: string, head: string) => [
      `export const ${label.replace("k.", "")} = operation({`,
      `  label: "${label}",`,
      `  depends: { save },`,
      `  run: ({ save }, { random }) => {`,
      `    ${head} (random.next() < 0.5) {`,
      ...inner,
      `    }`,
      `  },`,
      `});`,
    ];
    const ops = [
      `import { operation } from "@tinkered/core";`,
      ``,
      `const save = operation({ label: "stock.save", run: () => 1 });`,
      ...opOf("k.a", "if"),
      ...opOf("k.b", "if"),
      ...opOf("k.c", "while"),
      ...opOf("k.d", "while"),
    ].join("\n");
    const folder = appOf({ "src/ops.ts": ops });

    const { code, out } = main(["graph", folder], "/");

    expect(copiesIn(out)).toEqual([
      "copy for(if(stock.save)) k.a k.b k.c k.d",
      "copy if(for(if(stock.save))) k.a k.b",
      "copy while(for(if(stock.save))) k.c k.d",
    ]);
    expect(code).toBe(0);
  },
);

test(
  "a subtree whose only calls are ? is no copy: a ? is not an op call (ADR 0186)",
  { timeout: 60_000 },
  () => {
    const twice = (label: string) => [
      `export const ${label} = operation({`,
      `  label: "home.${label}",`,
      `  depends: { all: door.user["users.me"] },`,
      `  run: ({ all }, { random }) => {`,
      `    if (random.next() < 0.5) {`,
      `      all.run({ input: null });`,
      `      all.run({ input: null });`,
      `    }`,
      `  },`,
      `});`,
    ];
    const { code, out } = graphWith([...twice("a"), ...twice("b")]);

    const trees = out.split("\n").filter((line) => line.endsWith("weight{3}"));
    expect(trees).toEqual([
      expect.stringMatching(
        /^home\.a .* tree\{if\(\? \?\)\} own\{1\} depth\{1\} reach\{0\} weight\{3\}$/,
      ),
      expect.stringMatching(
        /^home\.b .* tree\{if\(\? \?\)\} own\{1\} depth\{1\} reach\{0\} weight\{3\}$/,
      ),
    ]);
    expect(copiesIn(out)).toEqual([]);
    expect(code).toBe(0);
  },
);

test(
  "a run passed by name prints ? for its tree and sums, and its caller adds the call's depth and no tree (ADR 0186)",
  { timeout: 60_000 },
  () => {
    const ops = [
      `import { operation } from "@tinkered/core";`,
      ``,
      `const base = operation({ label: "stock.base", run: () => 1 });`,
      ``,
      `export const named = operation({ label: "stock.named", run: base.run });`,
      ``,
      `export const caller = operation({`,
      `  label: "stock.caller",`,
      `  depends: { named },`,
      `  run: ({ named }, { random }) => (random.next() < 0.5 ? named.run() : 0),`,
      `});`,
    ].join("\n");
    const folder = appOf({ "src/ops.ts": ops });

    const { code, out } = main(["graph", folder], "/");

    const lines = out.split("\n");
    expect(lines.find((line) => line.startsWith("stock.named "))).toMatch(
      / tree\{\?\} own\{\?\} depth\{\?\} reach\{\?\} weight\{\?\}$/,
    );
    expect(lines.find((line) => line.startsWith("stock.caller "))).toMatch(
      / tree\{\?:\(stock\.named\)\} own\{1\} depth\{1\} reach\{1\} weight\{2\}$/,
    );
    expect(code).toBe(0);
  },
);

test("`tinker graph --write` writes the file the check then passes", { timeout: 60_000 }, () => {
  const folder = appOf({ "src/ops.ts": ops });

  const wrote = main(["graph", folder, "--write"], "/");
  const { code } = main(["check", folder], "/");

  expect(wrote).toEqual({ code: 0, out: "wrote tinker.graph: 23 operations, 0 views\n", err: "" });
  expect(readFileSync(join(folder, "tinker.graph"), "utf8")).toBe(filed(golden));
  expect(code).toBe(0);
});

test(
  "two capsules with one label match by their whole lines, so the check passes after --write",
  { timeout: 60_000 },
  () => {
    const folder = appOf({
      "src/a.ts": `import { capsule } from "@tinkered/core";\nexport const a = capsule({ label: "pool" });\n`,
      "src/b.ts": [
        `import { capsule } from "@tinkered/core";`,
        `export const b = capsule({ label: "pool", hooks: { start: ({ next }) => next() } });`,
      ].join("\n"),
    });

    main(["graph", folder, "--write"], "/");
    const { code, out } = main(["check", folder], "/");

    expect(findings(out)).toEqual([]);
    expect(code).toBe(0);
  },
);

/**
 * A library's door: a capsule that exports an rpc contract, one whose exports are not written
 * in its call, two bare rpcs and two cells.
 */
const access = [
  `import { capsule, data, keyedData, rpc } from "@tinkered/core";`,
  `import { z } from "zod";`,
  ``,
  `const user = rpc({`,
  `  "users.me": { input: z.null(), output: z.string() },`,
  `  list: { input: z.null(), output: z.array(z.string()) },`,
  `});`,
  ``,
  `export const access = capsule({`,
  `  label: "access",`,
  `  exports: {`,
  `    user,`,
  `    admin: user,`,
  `    staff: rpc({ ban: { input: z.string(), output: z.null() } }),`,
  `  },`,
  `});`,
  ``,
  `const doorExports = { user };`,
  ``,
  `export const door = capsule({ label: "door", exports: doorExports });`,
  ``,
  `export const counted = rpc(`,
  `  { "users.count": { input: z.null(), output: z.number() } },`,
  `  { label: "users" },`,
  `);`,
  ``,
  `export const loose = rpc({ "users.all": { input: z.null(), output: z.number() } });`,
  ``,
  `export const logins = data({ label: "access.logins", initial: new Array<string>() });`,
  ``,
  `export const codes = keyedData({`,
  `  label: "access.codes",`,
  `  `,
  `  key: (code: { id: string }) => ({ id: code.id }),`,
  `});`,
].join("\n");

/** The capsule lines of `access`: each rpc it exports is a capsule, named by its path. */
const accessLines = [
  "capsule access exports{admin=access.admin,staff=access.staff,user=access.user} governs{} config{} hooks{}",
  "capsule access.admin exports{answer=rpc.answer,list=access.admin/list,plainRuns=rpc.plainRuns,stream=rpc.stream,users.me=access.admin/users.me} governs{} config{implement,onError,onFinish,onStart,onSuccess,remote,retry} hooks{run,start}",
  "capsule access.staff exports{answer=rpc.answer,ban=access.staff/ban,plainRuns=rpc.plainRuns,stream=rpc.stream} governs{} config{implement,onError,onFinish,onStart,onSuccess,remote,retry} hooks{run,start}",
  "capsule access.user exports{answer=rpc.answer,list=access.user/list,plainRuns=rpc.plainRuns,stream=rpc.stream,users.me=access.user/users.me} governs{} config{implement,onError,onFinish,onStart,onSuccess,remote,retry} hooks{run,start}",
  "capsule door exports{?} governs{} config{} hooks{}",
  "",
].join("\n");

/** Each fault a call of a contract member can end with: Core's `Fault`, in code-unit order. */
const faultSet = "decode,encode,failed,invalid,link,missing,refused";

/** The `faults{}` part of a line whose run calls a contract member. */
const wire = `faults{${faultSet}}`;

/** An app of `access`, in place of the other units, and these operations: its graph. */
function graphWith(ops: string[]) {
  const head = `import { operation } from "@tinkered/core";\n\n`;
  const imports = `import { access, codes, counted, door, logins, loose } from "./units";\n\n`;
  const folder = appOf({ "src/units.ts": access, "src/ops.ts": head + imports + ops.join("\n") });
  return main(["graph", folder], "/");
}

test(
  "a member of an rpc contract that a capsule exports is named capsule.export/key",
  { timeout: 60_000 },
  () => {
    const { code, out } = graphWith([
      `export const whoAmI = operation({`,
      `  label: "home.whoAmI",`,
      `  depends: { me: access.user["users.me"] },`,
      `  run: ({ me }) => me.run({ input: null }),`,
      `});`,
      ``,
      `export const names = operation({`,
      `  label: "home.names",`,
      `  depends: { all: access.user.list.controller },`,
      `  run: ({ all }) => all.settle({ input: null }),`,
      `});`,
      ``,
      `export const ban = operation({`,
      `  label: "home.ban",`,
      `  depends: { ban: access.staff.ban },`,
      `  run: ({ ban }) => ban.run({ input: "a" }),`,
      `});`,
      ``,
      `export const adminNames = operation({`,
      `  label: "home.adminNames",`,
      `  depends: { all: access.admin.list },`,
      `  run: ({ all }) => all.run({ input: null }),`,
      `});`,
    ]);

    expect(code).toBe(0);
    expect(out).toBe(
      `home.adminNames exits{value} ${wire} reads{} writes{} calls{access.admin/list} uses{} needs{} tables{} tree{access.admin/list} own{0} depth{0} reach{1} weight{0}\n` +
        `home.ban exits{value} ${wire} reads{} writes{} calls{access.staff/ban} uses{} needs{} tables{} tree{access.staff/ban} own{0} depth{0} reach{1} weight{0}\n` +
        `home.names exits{error,panic,value} ${wire} reads{} writes{} ` +
        `calls{access.user/list} uses{} needs{} tables{} tree{access.user/list} own{0} depth{0} reach{1} weight{0}\n` +
        `home.whoAmI exits{value} ${wire} reads{} writes{} calls{access.user/users.me} uses{} needs{} tables{} tree{access.user/users.me} own{0} depth{0} reach{1} weight{0}\n` +
        accessLines +
        rooted,
    );
  },
);

test(
  "a member of a bare rpc const, with a label or not, is named by the const's place",
  { timeout: 60_000 },
  () => {
    const { code, out } = graphWith([
      `export const count = operation({`,
      `  label: "home.count",`,
      `  depends: { count: counted["users.count"] },`,
      `  run: ({ count }) => count.run({ input: null }),`,
      `});`,
      ``,
      `export const all = operation({`,
      `  label: "home.all",`,
      `  depends: { all: loose["users.all"] },`,
      `  run: ({ all }) => all.run({ input: null }),`,
      `});`,
    ]);

    expect(code).toBe(0);
    expect(out).toBe(
      `home.all exits{value} ${wire} reads{} writes{} calls{src/units.ts#loose/users.all} uses{} needs{} tables{} tree{src/units.ts#loose/users.all} own{0} depth{0} reach{1} weight{0}\n` +
        `home.count exits{value} ${wire} reads{} writes{} calls{src/units.ts#counted/users.count} uses{} needs{} tables{} tree{src/units.ts#counted/users.count} own{0} depth{0} reach{1} weight{0}\n` +
        accessLines +
        rooted,
    );
  },
);

test(
  "a member through a capsule whose exports are not written in its call keeps calls{?}",
  { timeout: 60_000 },
  () => {
    const { code, out } = graphWith([
      `export const whoAmI = operation({`,
      `  label: "home.whoAmI",`,
      `  depends: { me: door.user["users.me"] },`,
      `  run: ({ me }) => me.run({ input: null }),`,
      `});`,
    ]);

    expect(code).toBe(0);
    expect(out).toBe(
      "home.whoAmI exits{value} faults{?} reads{} writes{} calls{?} uses{} needs{} tables{} tree{?} own{0} depth{0} reach{0} weight{0}\n" +
        accessLines +
        rooted,
    );
  },
);

test("a member under a key not written in the code keeps calls{?}", { timeout: 60_000 }, () => {
  const { code, out } = graphWith([
    `const key = "users.me" as const;`,
    ``,
    `export const whoAmI = operation({`,
    `  label: "home.whoAmI",`,
    `  depends: { me: access.user[key] },`,
    `  run: ({ me }) => me.run({ input: null }),`,
    `});`,
  ]);

  expect(code).toBe(0);
  expect(out).toBe(
    "home.whoAmI exits{value} faults{?} reads{} writes{} calls{?} uses{} needs{} tables{} tree{?} own{0} depth{0} reach{0} weight{0}\n" +
      accessLines +
      rooted,
  );
});

test(
  "a member under a key not in the contract, such as the handle's own answer op, " +
    "is a dep the graph cannot name",
  { timeout: 60_000 },
  () => {
    const { code, out } = graphWith([
      `export const answer = operation({`,
      `  label: "home.answer",`,
      `  depends: { answer: access.user.answer },`,
      `  run: ({ answer }) =>`,
      `    answer.settle({ input: { address: "list", value: null, meta: {} } }),`,
      `});`,
    ]);

    expect(code).toBe(0);
    expect(out).toBe(
      "home.answer exits{error,panic,value} faults{?} reads{} writes{} calls{?} uses{} needs{} tables{} tree{?} own{0} depth{0} reach{0} weight{0}\n" +
        accessLines +
        rooted,
    );
  },
);

test(
  "a call of a contract member gives each fault Core's type says it can end with",
  { timeout: 60_000 },
  () => {
    const { code, out } = graphWith([
      `export const whoAmI = operation({`,
      `  label: "home.whoAmI",`,
      `  depends: { me: access.user["users.me"] },`,
      `  run: ({ me }) => me.run({ input: null }),`,
      `});`,
    ]);

    expect(code).toBe(0);
    expect(out).toBe(
      `home.whoAmI exits{value} ${wire} reads{} writes{} calls{access.user/users.me} uses{} needs{} tables{} tree{access.user/users.me} own{0} depth{0} reach{1} weight{0}\n` +
        accessLines +
        rooted,
    );
  },
);

test("two member calls give one set of faults", { timeout: 60_000 }, () => {
  const { code, out } = graphWith([
    `export const both = operation({`,
    `  label: "home.both",`,
    `  depends: { me: access.user["users.me"], all: access.user.list },`,
    `  run: ({ me, all }) => [me.run({ input: null }), all.run({ input: null })],`,
    `});`,
  ]);

  expect(code).toBe(0);
  expect(out).toBe(
    `home.both exits{value} ${wire} reads{} writes{} ` +
      `calls{access.user/list,access.user/users.me} uses{} needs{} tables{} tree{access.user/users.me access.user/list} own{0} depth{0} reach{2} weight{0}\n` +
      accessLines +
      rooted,
  );
});

test("a call of a plain op gives faults{}", { timeout: 60_000 }, () => {
  const { code, out } = graphWith([
    `const local = operation({ label: "home.local", run: () => 1 });`,
    ``,
    `export const near = operation({`,
    `  label: "home.near",`,
    `  depends: { local },`,
    `  run: ({ local }) => local.run(),`,
    `});`,
  ]);

  expect(code).toBe(0);
  expect(out).toBe(
    "home.local exits{value} faults{} reads{} writes{} calls{} uses{} needs{} tables{} tree{} own{0} depth{0} reach{0} weight{0}\n" +
      "home.near exits{value} faults{} reads{} writes{} calls{home.local} uses{} needs{} tables{} tree{home.local} own{0} depth{0} reach{1} weight{0}\n" +
      accessLines +
      rooted,
  );
});

test(
  "a call the graph cannot name adds ? to faults{}, beside the faults of the member it names",
  { timeout: 60_000 },
  () => {
    const { code, out } = graphWith([
      `export const mixed = operation({`,
      `  label: "home.mixed",`,
      `  depends: { me: access.user["users.me"], all: door.user["users.me"] },`,
      `  run: ({ me, all }) => [me.run({ input: null }), all.run({ input: null })],`,
      `});`,
    ]);

    expect(code).toBe(0);
    expect(out).toBe(
      `home.mixed exits{value} faults{?,${faultSet}} reads{} writes{} ` +
        "calls{?,access.user/users.me} uses{} needs{} tables{} tree{access.user/users.me ?} own{0} depth{0} reach{1} weight{0}\n" +
        accessLines +
        rooted,
    );
  },
);

/**
 * Core as the app sees it, but its `rpc` handle's `fault.is` guards no type: the graph cannot
 * read the faults from it.
 */
const unguarded = [
  `import type { rpc as real } from "../node_modules/@tinkered/core/dist/index.mjs";`,
  ``,
  `export * from "../node_modules/@tinkered/core/dist/index.mjs";`,
  ``,
  `type Contracts = Parameters<typeof real>[0];`,
  ``,
  `export declare function rpc<C extends Contracts>(`,
  `  contracts: C,`,
  `): Omit<ReturnType<typeof real<C>>, "fault"> & { fault: { is(error: unknown): boolean } };`,
].join("\n");

test(
  "a member call whose contract type names no fault set gives faults{?}",
  { timeout: 60_000 },
  () => {
    const tsconfig = JSON.stringify({
      extends: at("base/tsconfig.json"),
      compilerOptions: {
        target: "esnext",
        module: "esnext",
        moduleResolution: "bundler",
        paths: { "@tinkered/core": ["./core/index.d.ts"] },
      },
      include: ["src"],
    });
    const ops = [
      `import { operation } from "@tinkered/core";`,
      ``,
      `import { access } from "./units";`,
      ``,
      `export const whoAmI = operation({`,
      `  label: "home.whoAmI",`,
      `  depends: { me: access.user["users.me"] },`,
      `  run: ({ me }) => me.run({ input: null }),`,
      `});`,
    ].join("\n");
    const folder = appOf({
      "tsconfig.json": tsconfig,
      "core/index.d.ts": unguarded,
      "src/units.ts": access,
      "src/ops.ts": ops,
    });

    const { code, out } = main(["graph", folder], "/");

    expect(code).toBe(0);
    expect(out).toBe(
      "home.whoAmI exits{value} faults{?} reads{} writes{} calls{access.user/users.me} uses{} needs{} tables{} tree{access.user/users.me} own{0} depth{0} reach{1} weight{0}\n" +
        accessLines +
        rooted,
    );
  },
);

test("a setMany on a keyed cell is a write of that cell", { timeout: 60_000 }, () => {
  const { code, out } = graphWith([
    `export const codesPage = operation({`,
    `  label: "home.codesPage",`,
    `  depends: { all: codes.controller },`,
    `  run: ({ all }) => all.setMany([]),`,
    `});`,
  ]);

  expect(code).toBe(0);
  expect(out).toContain(
    "home.codesPage exits{value} faults{} reads{} writes{access.codes.setMany}",
  );
});

test(
  "an atScope or atNamespace controller reads and writes as the cell's controller does",
  { timeout: 60_000 },
  () => {
    const { code, out } = graphWith([
      `export const codesNow = operation({`,
      `  label: "home.codesNow",`,
      `  depends: { seen: logins.atScope.controller, all: codes.atNamespace.controller },`,
      `  run: ({ seen, all }) => {`,
      `    if (seen.get().length === 0) all.delete({ id: "a" });`,
      `    seen.set([]);`,
      `    return all.where({}).get().length;`,
      `  },`,
      `});`,
    ]);

    expect(code).toBe(0);
    expect(out).toBe(
      "home.codesNow exits{value} faults{} reads{access.codes.where,access.logins.get} " +
        "writes{access.codes.delete,access.logins.set} calls{} uses{} needs{} tables{} tree{if} own{1} depth{1} reach{0} weight{1}\n" +
        accessLines +
        rooted,
    );
  },
);

/**
 * Resources an op may use: a plain one, a keyed one, two a capsule exports, and tags that hold
 * them. `odd` and `maker` have a `factory` key but are no resource.
 */
const stores = [
  `import { capsule, keyedResource, resource, tag } from "@tinkered/core";`,
  ``,
  `export const tx = resource({ label: "db.tx", factory: () => ({ rows: 0 }) });`,
  ``,
  `const id = tag<string>({ label: "db.id" });`,
  ``,
  `export const row = keyedResource({`,
  `  label: "db.row",`,
  `  config: { id: id.required },`,
  `  factory: (_, { config }) => config.id,`,
  `});`,
  ``,
  `const pool = resource({ label: "pg.pool", factory: () => 2 });`,
  ``,
  `export const db = capsule({`,
  `  label: "db",`,
  `  exports: { pool, mail: resource({ label: "db.mail", factory: () => "sent" }) },`,
  `});`,
  ``,
  `const name = ["db", "loose"].join(".");`,
  ``,
  `export const loose = resource({ label: name, factory: () => 1 });`,
  ``,
  `export const held = tag<typeof tx>({ label: "db.held" });`,
  ``,
  `export const rowAt = keyedResource({`,
  `  label: name,`,
  `  config: { id: id.required },`,
  `  factory: (_, { config }) => config.id,`,
  `});`,
  ``,
  `export const rows = tag<typeof row>({ label: "db.rows" });`,
  ``,
  `export const odd = capsule({ label: "odd", exports: { factory: pool } });`,
  ``,
  `export const maker = tag<{ factory: () => number }>({ label: "db.maker" });`,
].join("\n");

/** An app of `stores`, in place of the other units, and these operations: its graph. */
function usesGraph(ops: string[]) {
  const head = `import { operation } from "@tinkered/core";\n\n`;
  const names = "db, held, loose, maker, odd, row, rowAt, rows, tx";
  const imports = `import { ${names} } from "./units";\n\n`;
  const folder = appOf({ "src/units.ts": stores, "src/ops.ts": head + imports + ops.join("\n") });
  return main(["graph", folder], "/");
}

test(
  "uses{} names each resource depends names: a const, a keyed read, a capsule export",
  { timeout: 60_000 },
  () => {
    const { code, out } = usesGraph([
      `export const save = operation({`,
      `  label: "home.save",`,
      `  depends: { tx },`,
      `  run: ({ tx }) => tx.rows,`,
      `});`,
      ``,
      `export const sync = operation({`,
      `  label: "home.sync",`,
      `  depends: { one: row({ id: "a" }), pool: db.pool, mail: db["mail"], again: tx },`,
      `  run: ({ pool }) => pool,`,
      `});`,
    ]);

    expect(code).toBe(0);
    expect(out).toBe(
      "home.save exits{value} faults{} reads{} writes{} calls{} uses{db.tx} needs{} tables{} tree{} own{0} depth{0} reach{0} weight{0}\n" +
        "home.sync exits{value} faults{} reads{} writes{} calls{} uses{db.mail,db.row,db.tx,pg.pool} needs{} tables{} tree{} own{0} depth{0} reach{0} weight{0}\n" +
        "capsule db exports{mail=db.mail,pool=pg.pool} governs{} config{} hooks{}\n" +
        "capsule odd exports{factory=pg.pool} governs{} config{} hooks{}\n" +
        rooted,
    );
  },
);

test(
  "a resource with no written label, under a key not written, or in a tag is uses{?}; a whole " +
    "capsule is named by its label; a tag's value with a factory key is no resource",
  { timeout: 60_000 },
  () => {
    const { code, out } = usesGraph([
      `const key = "pool" as const;`,
      ``,
      `export const any = operation({`,
      `  label: "home.any",`,
      `  depends: { any: loose, tx },`,
      `  run: ({ any }) => any,`,
      `});`,
      ``,
      `export const keyed = operation({`,
      `  label: "home.keyed",`,
      `  depends: { pool: db[key] },`,
      `  run: ({ pool }) => pool,`,
      `});`,
      ``,
      `export const boxed = operation({`,
      `  label: "home.boxed",`,
      `  depends: { inBox: held.required },`,
      `  run: ({ inBox }) => inBox,`,
      `});`,
      ``,
      `export const one = operation({`,
      `  label: "home.one",`,
      `  depends: { r: rowAt({ id: "a" }) },`,
      `  run: () => 1,`,
      `});`,
      ``,
      `export const shelf = operation({`,
      `  label: "home.shelf",`,
      `  depends: { all: rows.required },`,
      `  run: ({ all }) => all,`,
      `});`,
      ``,
      `export const plain = operation({`,
      `  label: "home.plain",`,
      `  depends: { odd, make: maker.required },`,
      `  run: ({ make }) => make.factory(),`,
      `});`,
    ]);

    expect(code).toBe(0);
    expect(out).toBe(
      "home.any exits{value} faults{} reads{} writes{} calls{} uses{?,db.tx} needs{} tables{} tree{} own{0} depth{0} reach{0} weight{0}\n" +
        "home.boxed exits{value} faults{} reads{} writes{} calls{} uses{?} needs{} tables{} tree{} own{0} depth{0} reach{0} weight{0}\n" +
        "home.keyed exits{value} faults{} reads{} writes{} calls{} uses{?} needs{} tables{} tree{} own{0} depth{0} reach{0} weight{0}\n" +
        "home.one exits{value} faults{} reads{} writes{} calls{} uses{?} needs{} tables{} tree{} own{0} depth{0} reach{0} weight{0}\n" +
        "home.plain exits{value} faults{} reads{} writes{} calls{} uses{odd} needs{given} tables{} tree{} own{0} depth{0} reach{0} weight{0}\n" +
        "home.shelf exits{value} faults{} reads{} writes{} calls{} uses{?} needs{} tables{} tree{} own{0} depth{0} reach{0} weight{0}\n" +
        "capsule db exports{mail=db.mail,pool=pg.pool} governs{} config{} hooks{}\n" +
        "capsule odd exports{factory=pg.pool} governs{} config{} hooks{}\n" +
        rooted,
    );
  },
);

/** Two ops a view runs: one sets a cell, one asks the door. */
const viewOps = [
  `import { operation } from "@tinkered/core";`,
  ``,
  `import { logins } from "./units";`,
  ``,
  `export const forget = operation({`,
  `  label: "home.forget",`,
  `  depends: { seen: logins.controller },`,
  `  run: ({ seen }) => seen.set([]),`,
  `});`,
  ``,
  `export const again = operation({`,
  `  label: "home.again",`,
  `  depends: { seen: logins.controller },`,
  `  run: ({ seen }) => seen.get().length,`,
  `});`,
].join("\n");

/**
 * Views in each way the graph names them: an aliased `useData`, a nested callback, a `memo`
 * const, a default export, a first argument it cannot name, and a local `useData` that is no
 * hook of React's.
 */
const views = [
  `import { memo } from "react";`,
  `import { useData as read, useRun } from "@tinkered/react";`,
  ``,
  `import { again, forget } from "../ops";`,
  `import { access, codes, counted, logins } from "../units";`,
  ``,
  `const cells = { seen: logins };`,
  ``,
  `export function SignIn() {`,
  `  const seen = read(logins);`,
  `  const some = read(codes.where({}));`,
  `  const me = useRun(access.user["users.me"]);`,
  `  const pick = () => (seen.length ? useRun(forget) : useRun(again));`,
  `  return <p>{some.length > 0 ? me.status : pick().status}</p>;`,
  `}`,
  ``,
  `export const Count = memo(function Count() {`,
  `  const seen = read(logins);`,
  `  const all = read(cells.seen);`,
  `  const count = useRun(counted["users.count"]);`,
  `  return <p>{seen.length + all.length > 0 ? count.status : null}</p>;`,
  `});`,
  ``,
  `function useData(cell: typeof codes) {`,
  `  return cell;`,
  `}`,
  ``,
  `export function Quiet() {`,
  `  return <p>{useData(codes).label}</p>;`,
  `}`,
  ``,
  `export default function () {`,
  `  return <p>{useRun(forget).status}</p>;`,
  `}`,
].join("\n");

/** The graph of `views`: the op lines, then the view lines, sorted by name. */
const viewLines = [
  "home.again exits{value} faults{} reads{access.logins.get} writes{} calls{} uses{} needs{} tables{} tree{} own{0} depth{0} reach{0} weight{0}",
  "home.forget exits{value} faults{} reads{} writes{access.logins.set} calls{} uses{} needs{} tables{} tree{} own{0} depth{0} reach{0} weight{0}",
  "view src/home/home.tsx#Count reads{?,access.logins.get} runs{src/units.ts#counted/users.count}",
  "view src/home/home.tsx#SignIn reads{access.codes.where,access.logins.get} " +
    "runs{access.user/users.me,home.again,home.forget}",
  "view src/home/home.tsx#default reads{} runs{home.forget}",
  accessLines.trimEnd(),
  rooted.trimEnd(),
  "",
].join("\n");

/** One view that keeps every rule of the check: it reads a cell and runs an op. */
const signIn = [
  `import { useData, useRun } from "@tinkered/react";`,
  ``,
  `import { forget } from "../ops";`,
  `import { logins } from "../units";`,
  ``,
  `export function SignIn() {`,
  `  const seen = useData(logins);`,
  `  const { run } = useRun(forget);`,
  `  return <button onClick={() => run()}>{seen.length}</button>;`,
  `}`,
].join("\n");

/** The graph of `signIn`. */
const signInLines = [
  "# tinker.graph 8",
  "home.again exits{value} faults{} reads{access.logins.get} writes{} calls{} uses{} needs{} tables{} tree{} own{0} depth{0} reach{0} weight{0}",
  "home.forget exits{value} faults{} reads{} writes{access.logins.set} calls{} uses{} needs{} tables{} tree{} own{0} depth{0} reach{0} weight{0}",
  "view src/home/home.tsx#SignIn reads{access.logins.get} runs{home.forget}",
  accessLines.trimEnd(),
  rooted.trimEnd(),
  "",
].join("\n");

/** The app's `tsconfig.json`, with JSX on. */
const jsxConfig = JSON.stringify({
  extends: at("base/tsconfig.json"),
  compilerOptions: {
    target: "esnext",
    module: "esnext",
    moduleResolution: "bundler",
    jsx: "react-jsx",
  },
  include: ["src"],
});

/** An app of `access`, `viewOps` and these views, with JSX on. */
function viewApp(files: Record<string, string>) {
  const folder = mkdtempSync(join(tmpdir(), "tinker-graph-views-"));
  folders.push(folder);
  symlinkSync(at("node_modules"), join(folder, "node_modules"));

  const own = { "tsconfig.json": jsxConfig, "src/units.ts": access, "src/ops.ts": viewOps };
  for (const [path, text] of Object.entries({ ...configs, ...own, ...files })) {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), text);
  }
  return folder;
}

test(
  "a view line names each cell a view reads and each op it runs, by React's hooks only",
  { timeout: 60_000 },
  () => {
    const folder = viewApp({ "src/home/home.tsx": views });

    const { code, out } = main(["graph", folder], "/");

    expect(code).toBe(0);
    expect(out).toBe(viewLines);
  },
);

test("a view that matches its tinker.graph line passes the check", { timeout: 60_000 }, () => {
  const folder = viewApp({ "src/home/home.tsx": signIn, "tinker.graph": signInLines });

  const { code, out } = main(["check", folder], "/");

  expect(out).toBe(
    "ran: bun check, lint, rules (3 files), graph (2 operations, 1 view)\ntinker check: OK\n",
  );
  expect(code).toBe(0);
});

test("a changed view line and a view line the code lacks are findings", { timeout: 60_000 }, () => {
  const file =
    signInLines.replace("runs{home.forget}", "runs{}") +
    "view src/home/home.tsx#Gone reads{} runs{}\n";
  const folder = viewApp({ "src/home/home.tsx": signIn, "tinker.graph": file });

  const { code, out } = main(["check", folder], "/");

  expect(code).toBe(1);
  expect(findings(out)).toEqual([
    "src/home/home.tsx:6 tinker/graph view src/home/home.tsx#SignIn: " +
      "runs{home.forget}, tinker.graph says runs{}",
    "tinker.graph:11 tinker/graph view src/home/home.tsx#Gone: in tinker.graph, not in the code",
  ]);
});

/** A remote board, bare and through a capsule's export, and an rpc contract both ways (#101). */
const boardViews = {
  "src/contract.ts": [
    `import { capsule, data, keyedData, remoteData, rpc } from "@tinkered/core";`,
    `import { z } from "zod";`,
    ``,
    `type Todo = { id: string; title: string };`,
    `const todos = keyedData({ label: "todo.list", key: (t: Todo) => ({ id: t.id }) });`,
    `const done = data({ label: "todo.done", initial: 0 });`,
    `export const todoBoard = remoteData({ todos, count: done });`,
    `export const todoApi = rpc({`,
    `  "todo.add": { input: z.object({ title: z.string() }), output: z.void() },`,
    `});`,
    `export const todo = capsule({ label: "todo", exports: { api: todoApi, board: todoBoard } });`,
  ].join("\n"),
  "src/list.tsx": [
    `import { useData, useRun } from "@tinkered/react";`,
    ``,
    `import { todo, todoApi, todoBoard } from "./contract";`,
    ``,
    `export function Bare() {`,
    `  const list = useData(todoBoard.todos.where({}));`,
    `  const count = useData(todoBoard.count);`,
    `  const add = useRun(todoApi["todo.add"]);`,
    `  return <p>{list.length + count}{add.status}</p>;`,
    `}`,
    ``,
    `export function Through() {`,
    `  const list = useData(todo.board.todos.where({}));`,
    `  const add = useRun(todo.api["todo.add"]);`,
    `  return <p>{list.length}{add.status}</p>;`,
    `}`,
  ].join("\n"),
};

test("a view names a remote board's member by its cell, bare or through a capsule; an rpc member both ways (#101)", () => {
  const out = main(["graph", appOf(boardViews)], "/").out;

  expect(out.split("\n").filter((line) => line.startsWith("view "))).toEqual([
    "view src/list.tsx#Bare reads{todo.done.get,todo.list.where} runs{src/contract.ts#todoApi/todo.add}",
    "view src/list.tsx#Through reads{todo.list.where} runs{todo.api/todo.add}",
  ]);
});

/**
 * Grouped reads: a tuple written in place, bare or with a selector, names each of its cells, also
 * under `as const`, parentheses or `satisfies`. A tuple held in a name, or spread into one, is a
 * read the graph cannot name.
 */
const groupViews = [
  `import { useData } from "@tinkered/react";`,
  ``,
  `import { codes, logins } from "../units";`,
  ``,
  `const both = [logins, codes] as const;`,
  ``,
  `export function Pair() {`,
  `  const [seen, some] = useData([logins, codes.where({})]);`,
  `  return <p>{seen.length + some.length}</p>;`,
  `}`,
  ``,
  `export function Picked() {`,
  `  const count = useData([logins, codes], ([seen, all]) => seen.length + all.length);`,
  `  return <p>{count}</p>;`,
  `}`,
  ``,
  `export function Cast() {`,
  `  const [seen] = useData([logins, codes] as const);`,
  `  return <p>{seen.length}</p>;`,
  `}`,
  ``,
  `export function Bracketed() {`,
  `  const [seen] = useData(([logins, codes.where({})]));`,
  `  return <p>{seen.length}</p>;`,
  `}`,
  ``,
  `export function Checked() {`,
  `  const [seen] = useData([logins, codes] satisfies readonly unknown[]);`,
  `  return <p>{seen.length}</p>;`,
  `}`,
  ``,
  `export function Loose() {`,
  `  const [seen] = useData(both);`,
  `  const [first] = useData([logins, ...both]);`,
  `  return <p>{seen.length + first.length}</p>;`,
  `}`,
].join("\n");

test(
  "a grouped useData reads each cell it names; a tuple it cannot name is ?",
  { timeout: 60_000 },
  () => {
    const folder = viewApp({ "src/home/home.tsx": groupViews });

    const out = main(["graph", folder], "/").out;

    expect(out.split("\n").filter((line) => line.startsWith("view "))).toEqual([
      "view src/home/home.tsx#Bracketed reads{access.codes.where,access.logins.get} runs{}",
      "view src/home/home.tsx#Cast reads{access.codes.get,access.logins.get} runs{}",
      "view src/home/home.tsx#Checked reads{access.codes.get,access.logins.get} runs{}",
      "view src/home/home.tsx#Loose reads{?,access.logins.get} runs{}",
      "view src/home/home.tsx#Pair reads{access.codes.where,access.logins.get} runs{}",
      "view src/home/home.tsx#Picked reads{access.codes.get,access.logins.get} runs{}",
    ]);
  },
);

/** A dep's `run` and `settle` handed on to a platform API by name (#80). */
const handed = [
  `import { operation } from "@tinkered/core";`,
  ``,
  `declare const host: { later(work: () => unknown): void };`,
  ``,
  `const flip = operation({ label: "ui.flip", run: () => true });`,
  `const nudge = operation({ label: "ui.nudge", run: () => 1 });`,
  ``,
  `export const toggle = operation({`,
  `  label: "ui.toggle",`,
  `  depends: { flip, nudge },`,
  `  run: ({ flip, nudge }) => {`,
  `    host.later(flip.run);`,
  `    host.later(nudge.settle);`,
  `    return true;`,
  `  },`,
  `});`,
].join("\n");

test("a dep's run or settle handed on by name is a call of its op, not ? (#80)", () => {
  const out = main(["graph", appOf({ "src/ops.ts": handed })], "/").out;

  expect(out).toContain(
    "ui.toggle exits{value} faults{} reads{} writes{} calls{ui.flip,ui.nudge} uses{} needs{given} tables{}",
  );
});
