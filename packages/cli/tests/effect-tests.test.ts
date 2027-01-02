import { AsyncResource } from "node:async_hooks";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { capsule, createScope, data, operation, rpc, transport } from "@tinkered/core";
import type { Capsule } from "@tinkered/core";
import { makeTestRandom, memory } from "@tinkered/core/testing";
import { afterAll, expect, test } from "vitest";
import { z } from "zod";

import { main } from "@/index";

/** This package's folder: an app links its `node_modules`, so it has `tsc`, `vp` and Core. */
const cli = fileURLToPath(new URL("../", import.meta.url));

const folders: string[] = [];

afterAll(() => {
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});

/** The files this process's capsule writes to, as `tinker check` names them for its tests. */
const run = mkdtempSync(join(tmpdir(), "tinker-sets-run-"));
folders.push(run);
const written = { effects: join(run, "effects.tsv"), reads: join(run, "reads.tsv") };
writeFileSync(written.effects, "");
writeFileSync(written.reads, "");
process.env.TINKER_EFFECTS = written.effects;
process.env.TINKER_READS = written.reads;
/** The capsule reads its env values once, at load (ADR 0173): so the values are set before this. */
const { exits } = await import("@/test");
delete process.env.TINKER_EFFECTS;
delete process.env.TINKER_READS;

/**
 * The plain ops, one for each test that runs one: the capsule writes each line once a file, so
 * no two tests may give one line. Each writes `doors.list` when its input starts with `write`.
 */
const plain = ["open", "latch", "wake", "ring", "stay", "keep", "bell", "post"];

const ops = [
  'import { data, operation, transport } from "@tinkered/core";',
  'import { z } from "zod";',
  "",
  'const doors = data<string[]>({ label: "doors.list", initial: [] });',
  ...plain.flatMap((name) => [
    "",
    `export const ${name} = operation({`,
    `  label: "door.${name}",`,
    "  input: z.string(),",
    "  depends: { doors: doors.controller },",
    "  run: ({ doors }, { input }) => {",
    '    if (input.startsWith("write")) doors.set([input]);',
    "  },",
    "});",
  ]),
  "",
  "export const shut = operation({",
  '  label: "door.shut",',
  "  depends: { latch },",
  "  run: ({ latch }) => {",
  '    latch.run({ input: "write inner" });',
  "  },",
  "});",
  ...["echo", "ping"].flatMap((name) => [
    "",
    `export const ${name} = operation({`,
    `  label: "door.${name}.do",`,
    "  input: z.string(),",
    "  depends: { doors: doors.controller },",
    "  run: ({ doors }, { input }) => {",
    '    if (input.startsWith("write")) doors.set([input]);',
    "    return { title: input };",
    "  },",
    "});",
  ]),
  "",
  ...["knock", "after"].flatMap((name) => [
    `export const ${name} = operation({`,
    `  label: "door.${name}.do",`,
    "  input: z.string(),",
    "  depends: { doors: doors.controller },",
    "  run: ({ doors }, { input }) => {",
    '    if (input.startsWith("write")) doors.set([input]);',
    "    return true;",
    "  },",
    "});",
    "",
  ]),
  "export const stamp = operation({",
  '  label: "door.stamp",',
  "  input: z.object({ execution: z.string() }),",
  "  depends: { doors: doors.controller },",
  "  run: ({ doors }) => {",
  '    doors.set(["stamped"]);',
  "  },",
  "});",
  "",
  "export const relay = operation({",
  '  label: "door.relay.do",',
  "  input: z.string(),",
  "  depends: { stamp },",
  "  run: ({ stamp }) => {",
  '    stamp.run({ input: { execution: "inner" } });',
  "    return true;",
  "  },",
  "});",
  "",
  "",
  "export const seen = operation({",
  '  label: "door.seen",',
  "  input: transport.hook.start,",
  "  depends: { doors: doors.controller },",
  "  run: ({ doors }) => {",
  '    doors.set(["seen"]);',
  "  },",
  "});",
].join("\n");

const reached = [
  ...plain,
  "shut",
  "echo.do",
  "ping.do",
  "knock.do",
  "after.do",
  "relay.do",
  "stamp",
  "seen",
].map((name) => `door.${name}\tvalue`);

/**
 * An app with those ops. Its tests are `node tests.mjs`: the script reaches every exit, and
 * gives the check the lines of `effects.tsv` and `reads.tsv` it holds. Eight of the ops have
 * one `run`, so `copies` is 8: the check prints no warning among the findings.
 */
const configs = {
  "package.json": JSON.stringify({ name: "app", private: true, type: "module" }),
  "tinker.json": JSON.stringify({ tests: "node tests.mjs", limits: { copies: { max: 8 } } }),
  "tsconfig.json": JSON.stringify({
    extends: join(cli, "base/tsconfig.json"),
    compilerOptions: { target: "esnext", module: "esnext", moduleResolution: "bundler" },
    include: ["src"],
  }),
  "vite.config.ts": [
    `import { defineConfig } from "vite-plus";`,
    ``,
    `import { gates } from "${join(cli, "src/config.ts")}";`,
    ``,
    `export default defineConfig({`,
    `  lint: {`,
    `    ignorePatterns: ["node_modules/**"],`,
    `    options: { typeAware: true },`,
    `    overrides: [{ files: ["src/**"], rules: gates }],`,
    `  },`,
    `});`,
  ].join("\n"),
  "src/ops.ts": ops,
  "tests.mjs": [
    `import { appendFileSync, readFileSync } from "node:fs";`,
    `for (const line of ${JSON.stringify(reached)}) appendFileSync(process.env.TINKER_EXITS, line + "\\n");`,
    `appendFileSync(process.env.TINKER_EFFECTS, readFileSync(new URL("effects.tsv", import.meta.url)));`,
    `appendFileSync(process.env.TINKER_READS, readFileSync(new URL("reads.tsv", import.meta.url)));`,
  ].join("\n"),
};

/**
 * `tinker check` on the app, its tests giving these lines of `effects.tsv` and `reads.tsv`,
 * with `filed` in `tinker.effects`. Each finding comes with the lines of its sets.
 */
function checkOf(effects: string, reads: string, filed: readonly string[], flags: string[] = []) {
  const folder = mkdtempSync(join(tmpdir(), "tinker-sets-app-"));
  folders.push(folder);
  symlinkSync(join(cli, "node_modules"), join(folder, "node_modules"));
  const effectsFile = ["# tinker.effects 1", ...filed, ""].join("\n");
  const files = {
    ...configs,
    "effects.tsv": effects,
    "reads.tsv": reads,
    "tinker.effects": effectsFile,
  };
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), text);
  }
  main(["graph", folder, "--write"], "/");

  const { code, out } = main(["check", folder, ...flags], "/");
  const lines = out.split("\n");
  const found = lines.flatMap((line, index) => {
    if (!/^\S+:\d+ /.test(line)) return [];
    const sets = lines.slice(index + 1);
    const end = sets.findIndex((set) => !set.startsWith("  writes{"));
    return [[line, ...sets.slice(0, end < 0 ? sets.length : end)].join("\n")];
  });
  return { code, out, found, filed: readFileSync(join(folder, "tinker.effects"), "utf8") };
}

/**
 * Marks the lines written so far. The check it gives runs on an app whose tests give only the
 * lines written after the mark: so each test is judged on its own runs.
 */
function since() {
  const marks = Object.values(written).map((path) => readFileSync(path, "utf8").length);
  return (filed: readonly string[], flags?: string[]) => {
    const [effects = "", reads = ""] = Object.values(written).map((path, index) =>
      readFileSync(path, "utf8").slice(marks[index]),
    );
    return checkOf(effects, reads, filed, flags);
  };
}

/** The line of `src/ops.ts` that holds the op's `operation(` call: a finding points there. */
const opAt = (label: string) =>
  `src/ops.ts:${ops.split("\n").findIndex((line) => line.includes(`"${label}"`))}`;

/** The test line of this file that first holds `marker`, as a finding names it. */
const lineOf = (marker: string) =>
  `tests/effect-tests.test.ts:${
    readFileSync(fileURLToPath(import.meta.url), "utf8")
      .split("\n")
      .findIndex((line) => line.includes(marker)) + 1
  }`;

const doors = data<string[]>({ label: "doors.list", initial: [] });

/** One of the plain ops, by name, as the app's `src/ops.ts` has it. */
const plainOp = (name: string) =>
  operation({
    label: `door.${name}`,
    input: z.string(),
    depends: { doors: doors.controller },
    run: ({ doors }, { input }) => {
      if (input.startsWith("write")) doors.set([input]);
    },
  });

const open = plainOp("open");
const latch = plainOp("latch");
const wake = plainOp("wake");
const ring = plainOp("ring");
const stay = plainOp("stay");
const keep = plainOp("keep");
const bell = plainOp("bell");
const post = plainOp("post");

const shut = operation({
  label: "door.shut",
  depends: { latch },
  run: ({ latch }) => {
    latch.run({ input: "write inner" });
  },
});

const api = rpc({
  "door.echo": { input: z.string(), output: z.object({ title: z.string() }) },
  "door.ping": { input: z.string(), output: z.object({ title: z.string() }) },
  "door.knock": { input: z.string(), output: z.boolean() },
});

/** The routes of the tests with a call that throws and with a nested execution id. */
const side = rpc({
  "door.fail": { input: z.string(), output: z.boolean() },
  "door.after": { input: z.string(), output: z.boolean() },
  "door.relay": { input: z.string(), output: z.boolean() },
});

/** A server op of one route of `api`, as the app's `src/ops.ts` has it. */
const serverOp = (route: "door.echo" | "door.ping") =>
  operation({
    label: `${route}.do`,
    input: api[route].input,
    depends: { doors: doors.controller },
    run: ({ doors }, { input }) => {
      if (input.startsWith("write")) doors.set([input]);
      return { title: input };
    },
  });

const echo = serverOp("door.echo");
const ping = serverOp("door.ping");

/** A server op whose answer is a plain value: the reads check judges no call of it. */
const flagOp = (label: string) =>
  operation({
    label,
    input: z.string(),
    depends: { doors: doors.controller },
    run: ({ doors }, { input }) => {
      if (input.startsWith("write")) doors.set([input]);
      return true;
    },
  });

const knock = flagOp("door.knock.do");

/** A run whose input holds an execution id of its own, below the server run of a call. */
const stamp = operation({
  label: "door.stamp",
  input: z.object({ execution: z.string() }),
  depends: { doors: doors.controller },
  run: ({ doors }) => {
    doors.set(["stamped"]);
  },
});

const relay = operation({
  label: "door.relay.do",
  input: side["door.relay"].input,
  depends: { stamp },
  run: ({ stamp }) => {
    stamp.run({ input: { execution: "inner" } });
    return true;
  },
});

/** A server op that throws: its call reaches no exit. */
const boom = operation({
  label: "door.fail.do",
  input: side["door.fail"].input,
  run: () => {
    throw new Error("the door is stuck");
  },
});

const sideOps = { "door.fail": boom, "door.after": flagOp("door.after.do"), "door.relay": relay };

/** A lifecycle hook that writes: Core runs it inside each call to `api`. */
const seen = operation({
  label: "door.seen",
  input: transport.hook.start,
  depends: { doors: doors.controller },
  run: ({ doors }) => {
    doors.set(["seen"]);
  },
});

/** The app's own code: a file under the app's root and not a test file, as `src` is. */
const own = join(mkdtempSync(join(process.cwd(), ".tinker-sets-src-")), "app.mjs");
folders.push(dirname(own));

writeFileSync(
  own,
  [
    'const role = { role: "worker", explain: "Opens the door" };',
    'export const starting = (op) => ({ run }) => run(op, { input: "write start" }, role);',
  ].join("\n"),
);

/** A start hook, in the app's code, that runs `op`: its run is no test's call. */
const { starting }: { starting: (op: typeof open) => NonNullable<Capsule.Hooks["start"]> } =
  await import(own);

/** A context made at load: a run started in it has no store of a test's call. */
const outside = new AsyncResource("socket");

/**
 * A backend whose socket breaks the run chain, as a real socket's message event does: the
 * server's `memory.serve` goes on in the socket's own context, a turn later.
 */
const socket = capsule({
  label: "socket",
  govern: { serve: memory.server.serve },
  hooks: {
    run(event) {
      return outside.runInAsyncScope(() => Promise.resolve().then(event.next));
    },
  },
});

test(
  "#117: an exit with two write sets from two test lines names the test of each",
  { timeout: 60_000 },
  async () => {
    const check = since();
    const scope = createScope({ capsules: [exits()] });

    await scope.run(open, { input: "write two" });
    await scope.run(open, { input: "keep two" });
    await scope.close();

    expect(check(["door.open value writes{}"]).found).toEqual([
      [
        `${opAt("door.open")} tinker/effect door.open value: writes{doors.list} or writes{}, file says writes{}`,
        `  writes{doors.list}: ${lineOf('"write two"')}`,
        `  writes{}: ${lineOf('"keep two"')}`,
      ].join("\n"),
    ]);
  },
);

test(
  "a run inside a run names the test line of the call above it",
  { timeout: 60_000 },
  async () => {
    const check = since();
    const scope = createScope({ capsules: [exits()] });

    await scope.run(shut);
    await scope.close();

    expect(
      check(["door.latch value writes{}", "door.shut value writes{doors.list}"]).found,
    ).toEqual([
      [
        `${opAt("door.latch")} tinker/effect door.latch value: writes{doors.list}, file says writes{}`,
        `  writes{doors.list}: ${lineOf("scope.run(shut)")}`,
      ].join("\n"),
    ]);
  },
);

test(
  "over a socket, the call's execution id names the test of the server run",
  { timeout: 60_000 },
  async () => {
    const check = since();
    const server = await createScope({
      capsules: [
        socket,
        exits(),
        api({ implement: { "door.echo": echo, "door.ping": ping, "door.knock": knock } }),
        memory.server({ services: [api] }),
      ],
    }).ready;
    const tab = await createScope({
      capsules: [exits(), memory.client({ peer: server }), api({ remote: memory.client })],
    }).ready;

    const { title } = await tab.run(api["door.echo"], { input: "write socket" });
    await tab.close();
    await server.close();

    expect(title).toBe("write socket");
    expect(check(["door.echo.do value writes{}"]).found).toEqual([
      [
        `${opAt("door.echo.do")} tinker/effect door.echo.do value: writes{doors.list}, file says writes{}`,
        `  writes{doors.list}: ${lineOf('"write socket"')}`,
      ].join("\n"),
    ]);
  },
);

test(
  "over a socket, a call whose answer is a plain value names its test too",
  { timeout: 60_000 },
  async () => {
    const check = since();
    const server = await createScope({
      capsules: [
        socket,
        exits(),
        api({ implement: { "door.echo": echo, "door.ping": ping, "door.knock": knock } }),
        memory.server({ services: [api] }),
      ],
    }).ready;
    const tab = await createScope({
      capsules: [exits(), memory.client({ peer: server }), api({ remote: memory.client })],
    }).ready;

    const knocked = await tab.run(api["door.knock"], { input: "write knock" });
    await tab.close();
    await server.close();

    expect(knocked).toBe(true);
    expect(check(["door.knock.do value writes{}"]).found).toEqual([
      [
        `${opAt("door.knock.do")} tinker/effect door.knock.do value: writes{doors.list}, file says writes{}`,
        `  writes{doors.list}: ${lineOf('"write knock"')}`,
      ].join("\n"),
    ]);
  },
);

test(
  "a server run that starts while two calls hold its execution id names no test",
  { timeout: 60_000 },
  async () => {
    const check = since();
    const server = await createScope({
      capsules: [
        socket,
        exits(),
        api({ implement: { "door.echo": echo, "door.ping": ping, "door.knock": knock } }),
        memory.server({ services: [api] }),
      ],
    }).ready;
    const one = await createScope({
      random: makeTestRandom({ seed: 1 }),
      capsules: [exits(), memory.client({ peer: server }), api({ remote: memory.client })],
    }).ready;
    const two = await createScope({
      random: makeTestRandom({ seed: 1 }),
      capsules: [exits(), memory.client({ peer: server }), api({ remote: memory.client })],
    }).ready;

    const three = await createScope({
      random: makeTestRandom({ seed: 2 }),
      capsules: [exits(), memory.client({ peer: server }), api({ remote: memory.client })],
    }).ready;

    await Promise.all([
      one.run(api["door.ping"], { input: "write side one" }),
      two.run(api["door.ping"], { input: "write side two" }),
    ]);
    const knocked = await three.run(api["door.knock"], { input: "keep own seed" });
    await Promise.all([one.close(), two.close(), three.close()]);
    await server.close();

    expect(knocked).toBe(true);
    const filed = ["door.ping.do value writes{}", "door.knock.do value writes{doors.list}"];
    expect(check(filed).found).toEqual([
      [
        `${opAt("door.ping.do")} tinker/effect door.ping.do value: writes{doors.list}, file says writes{}`,
        "  writes{doors.list}: no test's call",
      ].join("\n"),
      [
        `${opAt("door.knock.do")} tinker/effect door.knock.do value: writes{}, file says writes{doors.list}`,
        `  writes{}: ${lineOf('"keep own seed"')}`,
      ].join("\n"),
    ]);
  },
);

test(
  "a set that only an app's start hook gave says no test's call",
  { timeout: 60_000 },
  async () => {
    const check = since();
    const app = capsule({ label: "app", hooks: { start: starting(wake) } });

    const scope = await createScope({ capsules: [exits(), app()] }).ready;
    await scope.close();

    expect(check(["door.wake value writes{}"]).found).toEqual([
      [
        `${opAt("door.wake")} tinker/effect door.wake value: writes{doors.list}, file says writes{}`,
        "  writes{doors.list}: no test's call",
      ].join("\n"),
    ]);
  },
);

test(
  "a set that a start hook and a test's call both gave names only the test line",
  { timeout: 60_000 },
  async () => {
    const check = since();
    const app = capsule({ label: "app", hooks: { start: starting(ring) } });

    const scope = await createScope({ capsules: [exits(), app()] }).ready;
    scope.run(ring, { input: "write mixed" });
    await scope.close();

    expect(check(["door.ring value writes{}"]).found).toEqual([
      [
        `${opAt("door.ring")} tinker/effect door.ring value: writes{doors.list}, file says writes{}`,
        `  writes{doors.list}: ${lineOf('"write mixed"')}`,
      ].join("\n"),
    ]);
  },
);

test(
  "a lifecycle hook's write set names the test of the call it runs in",
  { timeout: 60_000 },
  async () => {
    const check = since();
    const server = await createScope({
      capsules: [
        exits(),
        api({
          implement: { "door.echo": echo, "door.ping": ping, "door.knock": knock },
          onStart: [seen],
        }),
        memory.server({ services: [api] }),
      ],
    }).ready;
    const tab = await createScope({
      capsules: [exits(), memory.client({ peer: server }), api({ remote: memory.client })],
    }).ready;

    const { title } = await tab.run(api["door.echo"], { input: "keep hook" });
    await tab.close();
    await server.close();

    expect(title).toBe("keep hook");
    expect(check(["door.echo.do value writes{}", "door.seen value writes{}"]).found).toContain(
      [
        `${opAt("door.seen")} tinker/effect door.seen value: writes{doors.list}, file says writes{}`,
        `  writes{doors.list}: ${lineOf('"keep hook"')}`,
      ].join("\n"),
    );
  },
);

test(
  "a set's line shows its first 3 test lines, by path then line number, then how many more",
  { timeout: 60_000 },
  () => {
    const tested = (cells: string, at: string) => `tested\tdoor.open\tvalue\t${cells}\ttests/${at}`;
    const reads = [
      ...[
        "b.test.ts:2",
        "a.test.ts:10",
        "a.test.ts:9",
        "a.test.ts:10",
        "a.test.ts:12",
        "c.test.ts:1",
      ].map((at) => tested("doors.list", at)),
      ...["door.test.ts:41", "lock.test.ts:8", "door.test.ts:12"].map((at) => tested("", at)),
    ];

    const { out, found } = checkOf(
      "door.open\tvalue\tdoors.list\ndoor.open\tvalue\t\n",
      `${reads.join("\n")}\n`,
      ["door.open value writes{}"],
    );

    const block = [
      `${opAt("door.open")} tinker/effect door.open value: writes{doors.list} or writes{}, file says writes{}`,
      "  writes{doors.list}: tests/a.test.ts:9, tests/a.test.ts:10, tests/a.test.ts:12, 2 more",
      "  writes{}: tests/door.test.ts:12, tests/door.test.ts:41, tests/lock.test.ts:8",
    ].join("\n");
    expect(found).toEqual([block]);
    expect(out).toContain(`${block}\n  Right: `);
  },
);

test(
  "#117: a set only the file has gets no line; the set the runs gave names its test",
  { timeout: 60_000 },
  async () => {
    const check = since();
    const scope = createScope({ capsules: [exits()] });

    await scope.run(stay, { input: "keep only" });
    await scope.close();

    const filed = ["door.stay value writes{doors.list}", "door.stay value writes{}"];
    expect(check([...filed, "door.shut value writes{}"]).found).toEqual([
      [
        `${opAt("door.stay")} tinker/effect door.stay value: writes{}, file says writes{doors.list} or writes{}`,
        `  writes{}: ${lineOf('"keep only"')}`,
      ].join("\n"),
      `${opAt("door.shut")} tinker/effect door.shut value: no run, file says writes{}`,
    ]);
  },
);

test(
  "`--write` with the tests named prints no set line, and the file keeps its bytes",
  { timeout: 60_000 },
  async () => {
    const check = since();
    const scope = createScope({ capsules: [exits()] });

    await scope.run(keep, { input: "write file" });
    await scope.run(keep, { input: "keep file" });
    await scope.close();

    const { code, out, filed } = check([], ["--write"]);
    expect(code).toBe(0);
    expect(out).not.toMatch(/^ {2}writes\{/m);
    expect(filed).toBe(
      "# tinker.effects 1\ndoor.keep value writes{doors.list}\ndoor.keep value writes{}\n",
    );
  },
);

test(
  "a held call that throws ends: a later call with its seeded execution id names its own test",
  { timeout: 60_000 },
  async () => {
    const check = since();
    const server = await createScope({
      capsules: [
        socket,
        exits(),
        side({ implement: sideOps }),
        memory.server({ services: [side] }),
      ],
    }).ready;
    const tab = (seed: number) =>
      createScope({
        random: makeTestRandom({ seed }),
        capsules: [exits(), memory.client({ peer: server }), side({ remote: memory.client })],
      }).ready;
    const one = await tab(1);
    const two = await tab(1);

    const failed = await one.run(side["door.fail"], { input: "fail" }).then(
      () => "answered",
      () => "threw",
    );
    const after = await two.run(side["door.after"], { input: "write after throw" });
    await Promise.all([one.close(), two.close()]);
    await server.close();

    expect([failed, after]).toEqual(["threw", true]);
    expect(check(["door.after.do value writes{}"]).found).toEqual([
      [
        `${opAt("door.after.do")} tinker/effect door.after.do value: writes{doors.list}, file says writes{}`,
        `  writes{doors.list}: ${lineOf('"write after throw"')}`,
      ].join("\n"),
    ]);
  },
);

test(
  "a run below a server run names the call's test, though it holds an execution id of its own",
  { timeout: 60_000 },
  async () => {
    const check = since();
    const server = await createScope({
      capsules: [
        socket,
        exits(),
        side({ implement: sideOps }),
        memory.server({ services: [side] }),
      ],
    }).ready;
    const tab = await createScope({
      capsules: [exits(), memory.client({ peer: server }), side({ remote: memory.client })],
    }).ready;

    const relayed = await tab.run(side["door.relay"], { input: "nested relay" });
    await tab.close();
    await server.close();

    expect(relayed).toBe(true);
    const filed = ["door.stamp value writes{}", "door.relay.do value writes{doors.list}"];
    expect(check(filed).found).toEqual([
      [
        `${opAt("door.stamp")} tinker/effect door.stamp value: writes{doors.list}, file says writes{}`,
        `  writes{doors.list}: ${lineOf('"nested relay"')}`,
      ].join("\n"),
    ]);
  },
);

test(
  "a timer that a test's call set names that call's test line",
  { timeout: 60_000 },
  async () => {
    const check = since();
    const scope = createScope({ capsules: [exits()] });
    const timer: { fired: Promise<unknown> } = { fired: Promise.resolve() };
    const arm = operation({
      label: "probe.arm",
      run: () => {
        timer.fired = new Promise((done) => {
          setTimeout(() => done(scope.run(bell, { input: "write timer" })), 0);
        });
      },
    });

    await scope.run(arm);
    await timer.fired;
    await scope.close();

    expect(check(["door.bell value writes{}"]).found).toEqual([
      [
        `${opAt("door.bell")} tinker/effect door.bell value: writes{doors.list}, file says writes{}`,
        `  writes{doors.list}: ${lineOf("scope.run(arm)")}`,
      ].join("\n"),
    ]);
  },
);

test(
  "a request to a server that a test's call started names the line that started it",
  { timeout: 60_000 },
  async () => {
    const check = since();
    const scope = createScope({ capsules: [exits()] });
    const server = { handle: new AsyncResource("idle") };
    const listen = operation({
      label: "probe.listen",
      run: () => {
        server.handle = new AsyncResource("server");
      },
    });

    await scope.run(listen);
    await server.handle.runInAsyncScope(() => scope.run(post, { input: "write request" }));
    await scope.close();

    expect(check(["door.post value writes{}"]).found).toEqual([
      [
        `${opAt("door.post")} tinker/effect door.post value: writes{doors.list}, file says writes{}`,
        `  writes{doors.list}: ${lineOf("scope.run(listen)")}`,
      ].join("\n"),
    ]);
  },
);
