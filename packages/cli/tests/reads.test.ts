import { AsyncResource } from "node:async_hooks";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { capsule, createScope, operation, rpc, transport } from "@tinkered/core";
import { makeTestRandom, memory } from "@tinkered/core/testing";
import { afterAll, expect, test } from "vite-plus/test";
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
  "card.get\tfound",
  "card.get\tmissing",
  "card.load\tfound",
  "card.open\tfound",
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
  ].join("\n"),
  "tests.mjs": [
    `import { appendFileSync, readFileSync } from "node:fs";`,
    `for (const line of ${JSON.stringify(reached)}) appendFileSync(process.env.TINKER_EXITS, line + "\\n");`,
    `appendFileSync(process.env.TINKER_READS, readFileSync(new URL("reads.tsv", import.meta.url)));`,
  ].join("\n"),
  "tinker.graph": [
    "# tinker.graph 3",
    "card.clear exits{value} faults{} reads{} writes{} calls{} uses{}",
    "card.count exits{value} faults{} reads{} writes{} calls{} uses{}",
    "card.echo.do exits{value} faults{} reads{} writes{} calls{} uses{}",
    "card.get exits{found,missing} faults{} reads{} writes{} calls{} uses{}",
    "card.load exits{found} faults{} reads{} writes{} calls{} uses{}",
    "card.open exits{found} faults{} reads{} writes{} calls{card.load} uses{}",
    "card.seen exits{value} faults{} reads{} writes{} calls{} uses{}",
    "",
  ].join("\n"),
};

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
    return { code, found: out.split("\n").filter((line) => /^\S+:\d+ /.test(line)) };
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
  hooks: {
    run(event) {
      const label = "label" in event.op ? event.op.label : undefined;
      if (label !== "memory.serve") return event.next();
      return outside.runInAsyncScope(() => Promise.resolve().then(event.next));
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

    expect(check()).toEqual({ code: 0, found: [] });
  },
);

test("`await` alone is no read: one finding, with the test line", { timeout: 60_000 }, async () => {
  const check = since();
  const scope = createScope({ capsules: [exits()] });

  await scope.run(get, { input: "await only" });
  await scope.close();

  expect(check()).toEqual({
    code: 1,
    found: [
      `src/ops.ts:4 tinker/exit \`card.get\` answers \`found\`, and no test reads the answer (tests/reads.test.ts:${lineOf('"await only"')})`,
    ],
  });
});

test("`toBeDefined()` alone is no read: one finding", { timeout: 60_000 }, async () => {
  const check = since();
  const scope = createScope({ capsules: [exits()] });

  expect(await scope.run(get, { input: "only defined" })).toBeDefined();
  await scope.close();

  expect(check()).toEqual({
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

  expect(check()).toEqual({ code: 0, found: [] });
});

test("a void or a boolean answer is not judged", { timeout: 60_000 }, async () => {
  const check = since();
  const scope = createScope({ capsules: [exits()] });

  await scope.run(count);
  await scope.run(clear);
  await scope.close();

  expect(check()).toEqual({ code: 0, found: [] });
});

test(
  "a run inside another operation is not judged: only its caller gives a finding",
  { timeout: 60_000 },
  async () => {
    const check = since();
    const scope = createScope({ capsules: [exits()] });

    await scope.run(open);
    await scope.close();

    expect(check()).toEqual({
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

    expect(check()).toEqual({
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

    expect(check()).toEqual({
      code: 1,
      found: [
        `src/ops.ts:28 tinker/exit \`card.echo.do\` returns, and no test reads the answer (tests/reads.test.ts:${lineOf('"socket" }')})`,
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
        api({ implement: { "card.echo": echo } }),
        memory.server({ services: [api] }),
      ],
    }).ready;
    const tab = await createScope({
      random: makeTestRandom({ seed: 1 }),
      capsules: [exits(), memory.client({ peer: server }), api({ remote: memory.client })],
    }).ready;
    const twin = await createScope({
      random: makeTestRandom({ seed: 1 }),
      capsules: [exits(), memory.client({ peer: server }), api({ remote: memory.client })],
    }).ready;

    expect((await tab.run(api["card.echo"], { input: "seeded read" })).title).toBe("seeded read");
    await twin.run(api["card.echo"], { input: "seeded await" });
    await Promise.all([tab.close(), twin.close()]);
    await server.close();

    expect(check()).toEqual({ code: 0, found: [] });
  },
);

test(
  "of two exits a test reaches, only the one no test reads gives a finding",
  { timeout: 60_000 },
  async () => {
    const check = since();
    const scope = createScope({ capsules: [exits()] });

    expect((await scope.run(get, { input: "found in two" })).kind).toBe("found");
    await scope.run(get, { input: "gone in two" });
    await scope.close();

    expect(check()).toEqual({
      code: 1,
      found: [
        `src/ops.ts:4 tinker/exit \`card.get\` answers \`missing\`, and no test reads the answer (tests/reads.test.ts:${lineOf('"gone in two"')})`,
      ],
    });
  },
);
