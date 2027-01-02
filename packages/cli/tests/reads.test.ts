import { AsyncResource } from "node:async_hooks";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { capsule, createScope, operation, rpc, transport } from "@tinkered/core";
import type { Capsule, Scope } from "@tinkered/core";
import { makeTestClock, makeTestRandom, memory } from "@tinkered/core/testing";
import { afterAll, expect, test } from "vitest";
import { z } from "zod";

import { main } from "@/index";

/** This package's folder: an app links its `node_modules`, so it has `tsc`, `vp` and Core. */
const at = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url));

const folders: string[] = [];

afterAll(() => {
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});

/** The file this process's capsule writes its read lines to: the env value is read at load. */
const written = join(mkdtempSync(join(tmpdir(), "tinker-reads-run-")), "reads.tsv");
folders.push(dirname(written));
writeFileSync(written, "");
process.env.TINKER_READS = written;
/** The capsule reads its env values once, at load (ADR 0173): so the value is set before this. */
const { exits } = await import("@/test");
delete process.env.TINKER_READS;

const reached = [
  "card.clear\tvalue",
  "card.count\tvalue",
  "card.echo.do\tvalue",
  "card.echo.found\tfound",
  "card.get\tfound",
  "card.get\tmissing",
  "card.load\tfound",
  "card.open\tfound",
  "card.ping.do\tvalue",
  "card.seen\tvalue",
];

/**
 * An app with the ops this file runs, by label. Its tests are `node tests.mjs`: the script
 * reaches every exit, and gives the check the read lines this file's runs wrote.
 */
const configs = {
  "package.json": JSON.stringify({ name: "app", private: true, type: "module" }),
  "tinker.json": JSON.stringify({ tests: "node tests.mjs" }),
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
  "src/ops.ts": [
    'import { operation, transport } from "@tinkered/core";',
    'import { z } from "zod";',
    "",
    "export const get = operation({",
    '  label: "card.get",',
    "  input: z.string(),",
    "  run: (_, { input }) =>",
    '    input.startsWith("gone")',
    '      ? { kind: "missing" as const }',
    '      : { kind: "found" as const, title: input },',
    "});",
    "",
    'export const count = operation({ label: "card.count", run: () => true });',
    "",
    'export const clear = operation({ label: "card.clear", run: () => undefined });',
    "",
    'export const load = operation({ label: "card.load", run: () => ({ kind: "found" as const }) });',
    "",
    "export const open = operation({",
    '  label: "card.open",',
    "  depends: { load },",
    "  run: ({ load }) => {",
    "    load.run();",
    '    return { kind: "found" as const, title: "open" };',
    "  },",
    "});",
    "",
    "export const echo = operation({",
    '  label: "card.echo.do",',
    "  input: z.string(),",
    "  run: (_, { input }) => ({ title: input }),",
    "});",
    "",
    "export const seen = operation({",
    '  label: "card.seen",',
    "  input: transport.hook.start,",
    "  run: () => ({ seen: true }),",
    "});",
    "",
    "export const kinded = operation({",
    '  label: "card.echo.found",',
    "  input: z.string(),",
    '  run: (_, { input }) => ({ kind: "found" as const, title: input }),',
    "});",
    "",
    "export const ping = operation({",
    '  label: "card.ping.do",',
    "  input: z.string(),",
    "  run: (_, { input }) => ({ pong: input }),",
    "});",
  ].join("\n"),
  "tests.mjs": [
    `import { appendFileSync, readFileSync } from "node:fs";`,
    `for (const line of ${JSON.stringify(reached)}) appendFileSync(process.env.TINKER_EXITS, line + "\\n");`,
    `appendFileSync(process.env.TINKER_READS, readFileSync(new URL("reads.tsv", import.meta.url)));`,
  ].join("\n"),
  "tinker.graph": [
    "# tinker.graph 8",
    "card.clear exits{value} faults{} reads{} writes{} calls{} uses{} needs{} tables{} tree{} own{0} depth{0} reach{0} weight{0}",
    "card.count exits{value} faults{} reads{} writes{} calls{} uses{} needs{} tables{} tree{} own{0} depth{0} reach{0} weight{0}",
    "card.echo.do exits{value} faults{} reads{} writes{} calls{} uses{} needs{} tables{} tree{} own{0} depth{0} reach{0} weight{0}",
    "card.echo.found exits{found} faults{} reads{} writes{} calls{} uses{} needs{} tables{} tree{} own{0} depth{0} reach{0} weight{0}",
    "card.get exits{found,missing} faults{} reads{} writes{} calls{} uses{} needs{} tables{} tree{?:} own{1} depth{1} reach{0} weight{1}",
    "card.load exits{found} faults{} reads{} writes{} calls{} uses{} needs{} tables{} tree{} own{0} depth{0} reach{0} weight{0}",
    "card.open exits{found} faults{} reads{} writes{} calls{card.load} uses{} needs{} tables{} tree{card.load} own{0} depth{0} reach{1} weight{0}",
    "card.ping.do exits{value} faults{} reads{} writes{} calls{} uses{} needs{} tables{} tree{} own{0} depth{0} reach{0} weight{0}",
    "card.seen exits{value} faults{} reads{} writes{} calls{} uses{} needs{} tables{} tree{} own{0} depth{0} reach{0} weight{0}",
    "outside . files{2} lines{12}",
    "",
  ].join("\n"),
};

/** Library code: a file outside the app, as a package's file in `node_modules` is. */
const library = join(mkdtempSync(join(tmpdir(), "tinker-reads-lib-")), "warm.mjs");
folders.push(dirname(library));

writeFileSync(
  library,
  [
    "export async function warm(scope, op) {",
    "  await null;",
    '  await scope.run(op, { input: "warmed" });',
    "}",
  ].join("\n"),
);

/**
 * A test file that bun runs: vitest's stack drops the `async` mark of a frame that waits, and
 * bun's keeps it, as node's does. It loads the capsule's source as it is on disk. Under Stryker
 * a mutant does not run there: the vitest runner hands it to this process through
 * `ctx.provide`, so the bun child runs the source with no mutant.
 */
const runner = mkdtempSync(join(tmpdir(), "tinker-reads-bun-"));
folders.push(runner);
symlinkSync(at("node_modules"), join(runner, "node_modules"));
mkdirSync(join(runner, "tests"));

writeFileSync(
  join(runner, "tests/warm.test.mjs"),
  [
    'import { createScope, operation } from "@tinkered/core";',
    `import { exits } from ${JSON.stringify(at("src/test.ts"))};`,
    `import { warm } from ${JSON.stringify(library)};`,
    'const get = operation({ label: "card.get", run: () => ({ kind: "found", title: "warm" }) });',
    "async function body() {",
    "  const scope = createScope({ capsules: [exits()] });",
    "  await warm(scope, get);",
    "  await scope.close();",
    "}",
    "await body();",
  ].join("\n"),
);

/** The app's own code: a file under the app's root and not a test file, as `src` is. */
const own = join(mkdtempSync(join(process.cwd(), ".tinker-reads-src-")), "app.mjs");
folders.push(dirname(own));

writeFileSync(
  own,
  [
    'const role = { role: "worker", explain: "Warms the cards" };',
    "export const titleOf = (card) => card.title;",
    'export const starting = (op) => ({ run }) => run(op, { input: "started" }, role);',
    "export const viaApp = (scope, op, input) => scope.run(op, { input });",
  ].join("\n"),
);

/**
 * Marks the read lines written so far. The check it gives runs on an app whose `reads.tsv`
 * holds only the lines written after the mark: so each test is judged on its own runs.
 */
function since() {
  const from = readFileSync(written, "utf8").split("\n").length - 1;
  return () => {
    const reads = readFileSync(written, "utf8").split("\n").slice(from).join("\n");
    const folder = mkdtempSync(join(tmpdir(), "tinker-reads-app-"));
    folders.push(folder);
    symlinkSync(at("node_modules"), join(folder, "node_modules"));

    for (const [path, text] of Object.entries({ ...configs, "reads.tsv": reads })) {
      mkdirSync(dirname(join(folder, path)), { recursive: true });
      writeFileSync(join(folder, path), text);
    }

    const { code, out } = main(["check", folder], "/");
    return { code, found: out.split("\n").filter((line) => /^\S+:\d+ /.test(line)), out };
  };
}

/** The line of this file that first holds `marker`: the test line a finding names. */
const lineOf = (marker: string) =>
  readFileSync(fileURLToPath(import.meta.url), "utf8")
    .split("\n")
    .findIndex((line) => line.includes(marker)) + 1;

const get = operation({
  label: "card.get",
  input: z.string(),
  run: (_, { input }) =>
    input.startsWith("gone")
      ? { kind: "missing" as const }
      : { kind: "found" as const, title: input },
});

const count = operation({ label: "card.count", run: () => true });

const clear = operation({ label: "card.clear", run: () => undefined });

const load = operation({ label: "card.load", run: () => ({ kind: "found" as const }) });

const open = operation({
  label: "card.open",
  depends: { load },
  run: ({ load }) => {
    load.run();
    return { kind: "found" as const, title: "open" };
  },
});

const api = rpc({ "card.echo": { input: z.string(), output: z.object({ title: z.string() }) } });

const echo = operation({
  label: "card.echo.do",
  input: api["card.echo"].input,
  run: (_, { input }) => ({ title: input }),
});

/** A server op that answers a `kind` its route's output drops: its exit is not the call's. */
const kinded = operation({
  label: "card.echo.found",
  input: api["card.echo"].input,
  run: (_, { input }) => ({ kind: "found" as const, title: input }),
});

/** Two routes, so two seeded scopes can call two ops that each leave a finding of its own. */
const cards = rpc({
  "card.echo": { input: z.string(), output: z.object({ title: z.string() }) },
  "card.ping": { input: z.string(), output: z.object({ pong: z.string() }) },
});

const ping = operation({
  label: "card.ping.do",
  input: cards["card.ping"].input,
  run: (_, { input }) => ({ pong: input }),
});

/** The app's code: a get of an answer's `title`, a start hook that runs `op`, and a call. */
const {
  titleOf,
  starting,
  viaApp,
}: {
  titleOf: (card: object) => unknown;
  starting: (op: typeof get) => NonNullable<Capsule.Hooks["start"]>;
  viaApp: (scope: Scope.Handle, op: (typeof cards)["card.ping"], input: string) => Promise<unknown>;
} = await import(own);

/** A start hook that answers an object: Core runs it inside each call to `api`. */
const seen = operation({
  label: "card.seen",
  input: transport.hook.start,
  run: () => ({ seen: true }),
});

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

/**
 * A backend that takes the socket's message in the test's own turn, outside the call's run, as
 * an in-process fetch does: `memory.serve` looks like a test's call, and holds the call's id.
 */
const inline = capsule({
  label: "inline",
  govern: { serve: memory.server.serve },
  hooks: {
    run(event) {
      return outside.runInAsyncScope(() => event.next());
    },
  },
});

test(
  "a get of one field of the answer, by code in a test file, is a read",
  { timeout: 60_000 },
  async () => {
    const check = since();
    const scope = createScope({ capsules: [exits()] });

    const out = await scope.run(get, { input: "field read" });
    expect("title" in out && out.title).toBe("field read");
    await scope.close();

    expect(check()).toMatchObject({ code: 0, found: [] });
  },
);

test("`await` alone is no read: one finding, with the test line", { timeout: 60_000 }, async () => {
  const check = since();
  const scope = createScope({ capsules: [exits()] });

  await scope.run(get, { input: "await only" });
  await scope.close();

  const { out, ...result } = check();
  expect(result).toEqual({
    code: 1,
    found: [
      `src/ops.ts:4 tinker/exit \`card.get\` answers \`found\`, and no test reads the answer (tests/reads.test.ts:${lineOf('"await only"')})`,
    ],
  });
  expect(out).toContain("  Right: assert on the answer the test gets.");
  expect(out).toMatch(/Next: add a test, or read the answer in one, for each finding, then run/);
});

test("`toBeDefined()` alone is no read: one finding", { timeout: 60_000 }, async () => {
  const check = since();
  const scope = createScope({ capsules: [exits()] });

  expect(await scope.run(get, { input: "only defined" })).toBeDefined();
  await scope.close();

  expect(check()).toMatchObject({
    code: 1,
    found: [
      `src/ops.ts:4 tinker/exit \`card.get\` answers \`found\`, and no test reads the answer (tests/reads.test.ts:${lineOf('"only defined"')})`,
    ],
  });
});

test("`kind` alone counts as a read", { timeout: 60_000 }, async () => {
  const check = since();
  const scope = createScope({ capsules: [exits()] });

  expect((await scope.run(get, { input: "only kind" })).kind).toBe("found");
  await scope.close();

  expect(check()).toMatchObject({ code: 0, found: [] });
});

test("a void or a boolean answer is not judged", { timeout: 60_000 }, async () => {
  const check = since();
  const scope = createScope({ capsules: [exits()] });

  await scope.run(count);
  await scope.run(clear);
  await scope.close();

  expect(check()).toMatchObject({ code: 0, found: [] });
});

test(
  "a run inside another operation is not judged: only its caller gives a finding",
  { timeout: 60_000 },
  async () => {
    const check = since();
    const scope = createScope({ capsules: [exits()] });

    await scope.run(open);
    await scope.close();

    expect(check()).toMatchObject({
      code: 1,
      found: [
        `src/ops.ts:19 tinker/exit \`card.open\` answers \`found\`, and no test reads the answer (tests/reads.test.ts:${lineOf("scope.run(open)")})`,
      ],
    });
  },
);

test(
  "a lifecycle hook (`onStart`) is not judged: only the server run of the call is",
  { timeout: 60_000 },
  async () => {
    const check = since();
    const server = await createScope({
      capsules: [
        exits(),
        api({ implement: { "card.echo": echo }, onStart: [seen] }),
        memory.server({ services: [api] }),
      ],
    }).ready;
    const tab = await createScope({
      capsules: [exits(), memory.client({ peer: server }), api({ remote: memory.client })],
    }).ready;

    await tab.run(api["card.echo"], { input: "hook" });
    await tab.close();
    await server.close();

    expect(check()).toMatchObject({
      code: 1,
      found: [
        `src/ops.ts:28 tinker/exit \`card.echo.do\` returns, and no test reads the answer (tests/reads.test.ts:${lineOf('"hook"')})`,
      ],
    });
  },
);

test(
  "where a socket breaks the run chain, the call's execution id links the server run",
  { timeout: 60_000 },
  async () => {
    const check = since();
    const server = await createScope({
      capsules: [
        socket,
        exits(),
        api({ implement: { "card.echo": echo } }),
        memory.server({ services: [api] }),
      ],
    }).ready;
    const tab = await createScope({
      capsules: [exits(), memory.client({ peer: server }), api({ remote: memory.client })],
    }).ready;

    await tab.run(api["card.echo"], { input: "socket" });
    await tab.close();
    await server.close();

    expect(check()).toMatchObject({
      code: 1,
      found: [
        `src/ops.ts:28 tinker/exit \`card.echo.do\` returns, and no test reads the answer (tests/reads.test.ts:${lineOf('"socket" }')})`,
      ],
    });
  },
);

test(
  "a run with the call's execution id and no judged answer is no test's call: the server run links to the call",
  { timeout: 60_000 },
  async () => {
    const check = since();
    const server = await createScope({
      capsules: [
        inline,
        exits(),
        api({ implement: { "card.echo": echo } }),
        memory.server({ services: [api] }),
      ],
    }).ready;
    const tab = await createScope({
      capsules: [exits(), memory.client({ peer: server }), api({ remote: memory.client })],
    }).ready;

    await tab.run(api["card.echo"], { input: "inline" });
    await tab.close();
    await server.close();

    expect(check()).toMatchObject({
      code: 1,
      found: [
        `src/ops.ts:28 tinker/exit \`card.echo.do\` returns, and no test reads the answer (tests/reads.test.ts:${lineOf('"inline" }')})`,
      ],
    });
  },
);

test(
  "two calls with one seeded execution id: each server run links to the call open when it starts",
  { timeout: 60_000 },
  async () => {
    const check = since();
    const server = await createScope({
      capsules: [
        socket,
        exits(),
        cards({ implement: { "card.echo": echo, "card.ping": ping } }),
        memory.server({ services: [cards] }),
      ],
    }).ready;
    const one = await createScope({
      random: makeTestRandom({ seed: 1 }),
      capsules: [exits(), memory.client({ peer: server }), cards({ remote: memory.client })],
    }).ready;
    const two = await createScope({
      random: makeTestRandom({ seed: 1 }),
      capsules: [exits(), memory.client({ peer: server }), cards({ remote: memory.client })],
    }).ready;

    expect((await one.run(cards["card.echo"], { input: "seeded read" })).title).toBe("seeded read");
    await two.run(cards["card.ping"], { input: "seeded unread" });
    await Promise.all([one.close(), two.close()]);
    await server.close();

    expect(check()).toMatchObject({
      code: 1,
      found: [
        `src/ops.ts:46 tinker/exit \`card.ping.do\` returns, and no test reads the answer (tests/reads.test.ts:${lineOf('"seeded unread"')})`,
      ],
    });
  },
);

test(
  "a server run links to no call that has ended, though that call holds its execution id",
  { timeout: 60_000 },
  async () => {
    const check = since();
    const server = await createScope({
      capsules: [
        socket,
        exits(),
        cards({ implement: { "card.echo": echo, "card.ping": ping } }),
        memory.server({ services: [cards] }),
      ],
    }).ready;
    const one = await createScope({
      random: makeTestRandom({ seed: 1 }),
      capsules: [exits(), memory.client({ peer: server }), cards({ remote: memory.client })],
    }).ready;
    const two = await createScope({
      random: makeTestRandom({ seed: 1 }),
      capsules: [exits(), memory.client({ peer: server }), cards({ remote: memory.client })],
    }).ready;

    await one.run(cards["card.echo"], { input: "ended unread" });
    await viaApp(two, cards["card.ping"], "app ping");
    await Promise.all([one.close(), two.close()]);
    await server.close();

    expect(check()).toMatchObject({
      code: 1,
      found: [
        `src/ops.ts:28 tinker/exit \`card.echo.do\` returns, and no test reads the answer (tests/reads.test.ts:${lineOf('"ended unread"')})`,
      ],
    });
  },
);

test(
  "two seeded calls side by side: a server run that starts while both are open links to neither",
  { timeout: 60_000 },
  async () => {
    const check = since();
    const server = await createScope({
      capsules: [
        socket,
        exits(),
        cards({ implement: { "card.echo": echo, "card.ping": ping } }),
        memory.server({ services: [cards] }),
      ],
    }).ready;
    const one = await createScope({
      random: makeTestRandom({ seed: 1 }),
      capsules: [exits(), memory.client({ peer: server }), cards({ remote: memory.client })],
    }).ready;
    const two = await createScope({
      random: makeTestRandom({ seed: 1 }),
      capsules: [exits(), memory.client({ peer: server }), cards({ remote: memory.client })],
    }).ready;

    const [, pong] = await Promise.all([
      one.run(cards["card.echo"], { input: "side unread" }),
      two.run(cards["card.ping"], { input: "side read" }),
    ]);
    expect(pong.pong).toBe("side read");
    await Promise.all([one.close(), two.close()]);
    await server.close();

    expect(check()).toMatchObject({ code: 0, found: [] });
  },
);

test(
  "a server run whose exit is not its call's exit is not judged",
  { timeout: 60_000 },
  async () => {
    const check = since();
    const server = await createScope({
      capsules: [
        exits(),
        api({ implement: { "card.echo": kinded } }),
        memory.server({ services: [api] }),
      ],
    }).ready;
    const tab = await createScope({
      capsules: [exits(), memory.client({ peer: server }), api({ remote: memory.client })],
    }).ready;

    await tab.run(api["card.echo"], { input: "kind dropped" });
    await tab.close();
    await server.close();

    expect(check()).toMatchObject({ code: 0, found: [] });
  },
);

test(
  "of two test lines that call one exit, the finding names the first in the file",
  { timeout: 60_000 },
  async () => {
    const check = since();
    const server = await createScope({
      capsules: [
        exits(),
        api({ implement: { "card.echo": echo } }),
        memory.server({ services: [api] }),
      ],
    }).ready;
    const tab = await createScope({
      capsules: [exits(), memory.client({ peer: server }), api({ remote: memory.client })],
    }).ready;

    await tab.run(api["card.echo"], { input: "first line" });
    server.run(echo, { input: "second line" });
    await tab.close();
    await server.close();

    expect(check()).toMatchObject({
      code: 1,
      found: [
        `src/ops.ts:28 tinker/exit \`card.echo.do\` returns, and no test reads the answer (tests/reads.test.ts:${lineOf('"first line"')})`,
      ],
    });
  },
);

test(
  "a run that library code starts after an `await` is no test's call: the test only waits",
  { timeout: 60_000 },
  () => {
    const check = since();

    const env = { ...process.env, TINKER_READS: written };
    execFileSync("bun", ["tests/warm.test.mjs"], { cwd: runner, env });

    expect(check()).toMatchObject({ code: 0, found: [] });
  },
);

test("a get of a field by the app's own code is no read", { timeout: 60_000 }, async () => {
  const check = since();
  const scope = createScope({ capsules: [exits()] });

  expect(titleOf(await scope.run(get, { input: "own get" }))).toBe("own get");
  await scope.close();

  expect(check()).toMatchObject({
    code: 1,
    found: [
      `src/ops.ts:4 tinker/exit \`card.get\` answers \`found\`, and no test reads the answer (tests/reads.test.ts:${lineOf('"own get"')})`,
    ],
  });
});

test("the reads check adds no sleep to a scope's clock", { timeout: 60_000 }, async () => {
  const base = makeTestClock();
  const sleeps: number[] = [];
  const clock = {
    ...base,
    sleep(ms: number, signal?: AbortSignal) {
      sleeps.push(ms);
      return base.sleep(ms, signal);
    },
  };

  const scope = await createScope({ clock, capsules: [exits()] }).ready;
  await scope.close();

  expect(sleeps).toEqual([]);
});

test("a run an app's start hook makes is no test's call", { timeout: 60_000 }, async () => {
  const check = since();
  const app = capsule({ label: "app", hooks: { start: starting(get) } });

  const scope = await createScope({ capsules: [exits(), app()] }).ready;
  await scope.close();

  expect(check()).toMatchObject({ code: 0, found: [] });
});

test("a run a start hook in a test file makes is no test's call", { timeout: 60_000 }, async () => {
  const check = since();
  const role = { role: "worker", explain: "Warms the cards" } as const;
  const app = capsule({
    label: "app",
    hooks: { start: ({ run }) => run(get, { input: "started here" }, role) },
  });

  const scope = await createScope({ capsules: [exits(), app()] }).ready;
  await scope.close();

  expect(check()).toMatchObject({ code: 0, found: [] });
});

test(
  "of two exits a test reaches, only the one no test reads gives a finding",
  { timeout: 60_000 },
  async () => {
    const check = since();
    const scope = createScope({ capsules: [exits()] });

    expect((await scope.run(get, { input: "found in two" })).kind).toBe("found");
    await scope.run(get, { input: "gone in two" });
    await scope.close();

    expect(check()).toMatchObject({
      code: 1,
      found: [
        `src/ops.ts:4 tinker/exit \`card.get\` answers \`missing\`, and no test reads the answer (tests/reads.test.ts:${lineOf('"gone in two"')})`,
      ],
    });
  },
);
