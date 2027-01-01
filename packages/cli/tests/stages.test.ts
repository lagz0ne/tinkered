import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir, totalmem } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterAll, expect, test } from "vitest";

import { main } from "@/index";

/** This package's folder: an app links its `node_modules`, so it has `tsc` and `vp`. */
const at = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url));

const folders: string[] = [];

afterAll(() => {
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});

/**
 * The base config of ADR 0156 decision 7, as an app extends and imports it. Its
 * `vite.config.ts` is code outside `src/`, so the app commits a `tinker.graph` with that line
 * (ADR 0186).
 */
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
    `    rules: { curly: "error" },`,
    `    overrides: [{ files: ["src/**"], rules: gates }],`,
    `  },`,
    `});`,
  ].join("\n"),
  "tinker.graph": "# tinker.graph 6\noutside . files{1} lines{10}\n",
};

/** A fresh app with the base config and these files; `tools: false` leaves out `tsc` and `vp`. */
function appOf(files: Record<string, string[]>, tools = true) {
  const folder = mkdtempSync(join(tmpdir(), "tinker-stages-"));
  folders.push(folder);
  if (tools) symlinkSync(at("node_modules"), join(folder, "node_modules"));

  const all = {
    ...configs,
    ...Object.fromEntries(Object.entries(files).map(([path, lines]) => [path, lines.join("\n")])),
  };
  for (const [path, text] of Object.entries(all)) {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), text);
  }
  return folder;
}

const answer = [
  `export type Answer = { kind: "moved"; version: number } | { kind: "stale" } | { kind: "gone" };`,
  ``,
];

/** The head of each finding: path, line and rule id. */
const heads = (out: string) =>
  out
    .split("\n")
    .filter((line) => /^\S+:\d+ /.test(line))
    .map((line) => line.split(" ").slice(0, 2).join(" "));

test("a kind with no case fails the types stage once, by name", { timeout: 60_000 }, () => {
  const folder = appOf({
    "src/view.ts": [
      ...answer,
      `export const view = (out: Answer) => {`,
      `  switch (out.kind) {`,
      `    case "moved":`,
      `      return "moved";`,
      `    case "stale":`,
      `      return "stale";`,
      `  }`,
      `};`,
    ],
  });

  const { code, out } = main(["check", folder], "/");

  expect(code).toBe(1);
  expect(out.split("\n")[0]).toBe('src/view.ts:4 tinker/kind kind "gone" has no case');
  expect(heads(out)).toEqual(["src/view.ts:4 tinker/kind"]);
  expect(out).toContain(
    "\nran: types (1 finding)\nskipped: rules, graph\ntinker check: types failed.\n",
  );
  expect(out).toMatch(/Next: fix each finding, then run `tinker check` again\.\n$/);
});

test(
  "a `default` fails the kind gate: it neither stands in for a kind nor sits beside all of them",
  {
    timeout: 60_000,
  },
  () => {
    const folder = appOf({
      "src/view.ts": [
        ...answer,
        `export const short = (out: Answer) => {`,
        `  switch (out.kind) {`,
        `    case "moved":`,
        `      return "moved";`,
        `    default:`,
        `      return "other";`,
        `  }`,
        `};`,
        `export const full = (out: Answer) => {`,
        `  switch (out.kind) {`,
        `    case "moved":`,
        `    case "stale":`,
        `    case "gone":`,
        `      return out.kind;`,
        `    default:`,
        `      return "other";`,
        `  }`,
        `};`,
      ],
    });

    const lines = main(["check", folder], "/").out.split("\n");

    expect(lines.filter((line) => /^\S+:\d+ /.test(line))).toEqual([
      'src/view.ts:4 tinker/kind kind "gone" | "stale" has no case',
      "src/view.ts:17 tinker/kind a `default` beside a case for every kind",
    ]);
  },
);

test(
  "a cast, a `!` and an `any` fail the cast gate; `as const` passes",
  { timeout: 60_000 },
  () => {
    const folder = appOf({
      "src/read.ts": [
        `export const read = (value: unknown, name?: string) => {`,
        `  const text = value as string;`,
        `  const wide: any = value;`,
        `  const fixed = { k: 1 } as const;`,
        `  return [text, wide, fixed, name!];`,
        `};`,
      ],
    });

    const { out } = main(["check", folder], "/");

    expect(out.split("\n").filter((line) => /^\S+:\d+ /.test(line))).toEqual([
      "src/read.ts:2 tinker/cast `value as string` hides the type",
      "src/read.ts:3 tinker/cast `any` hides the type",
      "src/read.ts:5 tinker/cast `name!` hides the type",
    ]);
  },
);

test("a type error prints with its TS code; rules wait for types", { timeout: 60_000 }, () => {
  const folder = appOf({
    "src/view.ts": [
      ...answer,
      `export function view(out: Answer) {`,
      `  if (out.kind === "gone") return out.version;`,
      `  return 0;`,
      `}`,
    ],
  });

  const { out } = main(["check", folder], "/");

  expect(heads(out)).toEqual(["src/view.ts:4 TS2339"]);
  expect(out.split("\n")[0]).toMatch(/^src\/view\.ts:4 TS2339 Property 'version' does not exist/);
});

test(
  "clean types run the rules: Tinker's rules and the app's other lint",
  { timeout: 60_000 },
  () => {
    const folder = appOf({
      "src/view.ts": [`export function shout(on: boolean) {`, `  return on ? 1 : 0;`, `}`],
      "src/other.ts": [
        `export const two = (on: boolean) => {`,
        `  if (on) return 2`,
        `  return 0;`,
        `};`,
      ],
    });

    const { code, out } = main(["check", folder, "--json"], "/");
    const report: unknown = JSON.parse(out);

    expect(code).toBe(1);
    expect(report).toMatchObject({
      kind: "failed",
      stage: "rules",
      findings: [
        { path: "src/other.ts", line: 1, rule: "tinker/plain" },
        {
          path: "src/other.ts",
          line: 2,
          rule: "eslint/curly",
          fix: [expect.stringMatching(/^help: /)],
        },
        { path: "src/view.ts", line: 1, rule: "tinker/plain" },
      ],
    });
  },
);

test("a clean app prints what ran, then OK, and exits 0", { timeout: 60_000 }, () => {
  const folder = appOf({ "src/view.ts": [...answer, `export const one = 1;`] });

  expect(main(["check", folder], "/")).toEqual({
    code: 0,
    out: "ran: bun check, lint, rules (1 files), graph (0 operations, 0 views)\ntinker check: OK\n",
    err: "",
  });
});

test("a clean app with a page prints its start facts just above OK", { timeout: 60_000 }, () => {
  const folder = appOf({
    "src/view.ts": [...answer, `export const one = 1;`],
    "cmds/index.html": [`<script type="module" src="../src/view.ts"></script>`],
  });

  const { code, out } = main(["check", folder], "/");

  expect(code).toBe(0);
  expect(out).toMatch(
    /\nstart cmds\/index\.html \d+\.\d KB gzip of 170 KB\n {2}\(app\) \d+\.\d KB\ntinker check: OK\n$/,
  );
});

test("bun check, tsc and tsrs give the same findings", { timeout: 60_000 }, () => {
  const view = [
    ...answer,
    `export function view(out: Answer) {`,
    `  if (out.kind === "gone") return out.version;`,
    `  return 0;`,
    `}`,
  ];
  const by = (types: string) =>
    appOf({ "src/view.ts": view, "tinker.json": [JSON.stringify({ types })] });
  const byNone = appOf({ "src/view.ts": view });

  const none = main(["check", byNone, "--json"], "/");
  const [bun, tsc, tsrs] = ["bun", "tsc", "tsrs"].map((types) =>
    main(["check", by(types), "--json"], "/"),
  );

  expect([bun, tsc, tsrs]).toEqual([none, none, none]);
  expect(heads(main(["check", byNone], "/").out)).toEqual(["src/view.ts:4 TS2339"]);
});

test.each(["tsc", "tsrs"])("a clean app has the types tool on the ran line: %s", (types) => {
  const folder = appOf({
    "src/view.ts": [...answer, `export const one = 1;`],
    "tinker.json": [JSON.stringify({ types })],
  });

  expect(main(["check", folder], "/")).toEqual({
    code: 0,
    out: `ran: ${types}, lint, rules (1 files), graph (0 operations, 0 views)\ntinker check: OK\n`,
    err: "",
  });
});

/** An app whose own Bun is this script, and whose lint finds nothing. */
function withBun(lines: string[], files: Record<string, string[]> = {}) {
  const tools = {
    "node_modules/.bin/bun": ["#!/bin/sh", ...lines],
    "node_modules/.bin/vp": [
      "#!/bin/sh",
      `[ "$2" = "--print-config" ] && printf '{\\n}\\n' || echo '{ "diagnostics": [] }'`,
    ],
  };
  const folder = appOf({ "src/a.ts": [`export const one = 1;`], ...tools, ...files }, false);
  for (const path of Object.keys(tools)) chmodSync(join(folder, path), 0o755);

  return folder;
}

test.each([
  ["echo 1.4.5", "this Bun is 1.4.5"],
  ["echo 0.9.1", "this Bun is 0.9.1"],
  ["exit 1", "there is no Bun here"],
])("a Bun with no `bun check` stops the run, and says both ways out: %s", (line, found) => {
  const folder = withBun([line]);

  expect(main(["check", folder], "/")).toEqual({
    code: 2,
    out: "",
    err: `tinker check: no Bun 1.5: ${found}, and the types stage runs \`bun check\`; run \`bun upgrade\`, or set "types": "tsc" in tinker.json\n`,
  });
});

test.each(["1.5.0", "1.12.3", "2.0.0-canary.4"])(
  "Bun %s runs the types stage with no script of the app, and with each error",
  (version) => {
    const folder = withBun(
      [
        `[ "$1" = "--version" ] && echo ${version} && exit`,
        `echo "$@" > asked`,
        `echo "src/a.ts(1,2): error TS1: wrong"; exit 1`,
      ],
      { "tinker.json": [`{ "runExternalCode": true }`] },
    );

    const { code, out } = liveCheck(folder);

    expect({ code, heads: heads(out) }).toEqual({ code: 1, heads: ["src/a.ts:1 TS1"] });
    expect(readFileSync(join(folder, "asked"), "utf8")).toBe(
      "check --no-script --all --noEmit --pretty false --runExternalCode\n",
    );
  },
);

test(
  "types: tsrs runs the type-aware lint on the app's tsrs-lint (ADR 0190)",
  { timeout: 60_000 },
  () => {
    const lint = configs["vite.config.ts"].replace(
      `rules: { curly: "error" }`,
      `rules: { curly: "error", "typescript/no-meaningless-void-operator": "error" }`,
    );
    const code = [`let count = 0;`, `void count++;`, `export const total = count;`];
    const byTsc = appOf({ "src/a.ts": code, "vite.config.ts": [lint] });
    const byTsrs = appOf({
      "src/a.ts": code,
      "vite.config.ts": [lint],
      "tinker.json": [`{ "types": "tsrs" }`],
    });

    const tsc = main(["check", byTsc], "/");
    const tsrs = main(["check", byTsrs], "/");

    expect({ tsc: heads(tsc.out), tsrs: heads(tsrs.out) }).toEqual({
      tsc: [],
      tsrs: ["src/a.ts:2 typescript/no-meaningless-void-operator"],
    });
  },
);

test("bun check follows `references`; tsc would check no file, so it stops", () => {
  const solution = {
    "tsconfig.json": [`{ "files": [], "references": [{ "path": "./parts" }] }`],
    "parts/tsconfig.json": [
      `{ "compilerOptions": { "composite": true, "strict": true, "rootDir": "../src" }, "include": ["../src"] }`,
    ],
    "src/a.ts": [`export const one: string = 1;`],
  };
  const byTsc = appOf({ ...solution, "tinker.json": [`{ "types": "tsc" }`] });

  expect(heads(main(["check", appOf(solution)], "/").out)).toEqual(["src/a.ts:1 TS2322"]);
  expect(main(["check", byTsc], "/")).toEqual({
    code: 2,
    out: "",
    err: 'tsconfig.json: it lists `references`, so `tsc --noEmit` checks no file; set "types": "bun" in tinker.json, which follows them\n',
  });
});

test("a types tool other than bun, tsc or tsrs stops the run as a bad config", () => {
  const folder = appOf({
    "src/a.ts": [`export const one = 1;`],
    "tinker.json": [`{ "types": "tsgo" }`],
  });

  expect(main(["check", folder], "/")).toEqual({
    code: 2,
    out: "",
    err: 'tinker.json: `types` is "bun", "tsc" or "tsrs"\n',
  });
});

test("types: tsrs with no tsrs installed exits 2 and names the key", () => {
  const folder = appOf(
    { "src/a.ts": [`export const one = 1;`], "tinker.json": [`{ "types": "tsrs" }`] },
    false,
  );

  expect(main(["check", folder], "/")).toEqual({
    code: 2,
    out: "",
    err: "tinker check: no tsrs: `types` in tinker.json names it; add its package\n",
  });
});

test("a config with no tool to run it exits 2 with what to add", () => {
  const folder = appOf(
    { "src/a.ts": [`export const one = 1;`], "tinker.json": [`{ "types": "tsc" }`] },
    false,
  );

  expect(main(["check", folder], "/")).toEqual({
    code: 2,
    out: "",
    err: 'tinker check: no tsc: `types` in tinker.json is "tsc"; add typescript\n',
  });
});

test(
  "TS7030 of another function stays: only the head around the switch goes",
  {
    timeout: 60_000,
  },
  () => {
    const folder = appOf({
      "src/view.ts": [
        ...answer,
        `export function one(on: boolean) {`,
        `  if (on) return 1;`,
        `}`,
        `export function two(out: Answer) {`,
        `  switch (out.kind) {`,
        `    case "moved":`,
        `      return;`,
        `  }`,
        `}`,
      ],
    });

    expect(heads(main(["check", folder], "/").out)).toEqual([
      "src/view.ts:3 TS7030",
      "src/view.ts:7 tinker/kind",
    ]);
  },
);

test("two casts on one line are two findings", { timeout: 60_000 }, () => {
  const folder = appOf({
    "src/read.ts": [`export const read = (a: unknown, b: unknown) => [a as string, b as number];`],
  });

  const { out } = main(["check", folder, "--json"], "/");

  expect(JSON.parse(out)).toMatchObject({
    total: 2,
    findings: [{ what: "`a as string` hides the type" }, { what: "`b as number` hides the type" }],
  });
});

test(
  "a lint that fails with no report stops the run with exit 2 and its output",
  {
    timeout: 60_000,
  },
  () => {
    const folder = appOf({ "src/a.ts": [`export const one = 1;`] });
    writeFileSync(join(folder, "vite.config.ts"), `throw new Error("broken config");\n`);

    const result = main(["check", folder], "/");

    expect(result.code).toBe(2);
    expect(result.err).toMatch(/^tinker check: vp lint --print-config failed and named no file:\n/);
  },
);

test("a lint config with no gates, or with no typeAware, is no OK", { timeout: 60_000 }, () => {
  const bare = appOf({
    "src/read.ts": [`export const text = JSON.parse("1") as string;`],
  });
  writeFileSync(
    join(bare, "vite.config.ts"),
    `export default { lint: { ignorePatterns: ["node_modules/**"] } };\n`,
  );
  writeFileSync(join(bare, "tinker.graph"), "# tinker.graph 6\noutside . files{1} lines{1}\n");
  const blind = appOf({ "src/a.ts": [`export const one = 1;`] });
  writeFileSync(
    join(blind, "vite.config.ts"),
    configs["vite.config.ts"].replace("    options: { typeAware: true },\n", ""),
  );
  writeFileSync(join(blind, "tinker.graph"), "# tinker.graph 6\noutside . files{1} lines{9}\n");

  const off = main(["check", bare], "/");
  expect(off.code).toBe(2);
  expect(off.out).toContain(
    "skipped: gates not at error in the lint config (options.typeAware, typescript/switch-exhaustiveness-check, typescript/consistent-type-assertions, typescript/no-non-null-assertion, typescript/no-explicit-any)\n",
  );
  expect(main(["check", blind], "/").out).toContain("(options.typeAware)\n");
});

test("a kind with no case under a return type prints once", { timeout: 60_000 }, () => {
  const folder = appOf({
    "src/view.ts": [
      ...answer,
      `export const view = (out: Answer): string => {`,
      `  switch (out.kind) {`,
      `    case "moved":`,
      `    case "stale":`,
      `      return out.kind;`,
      `  }`,
      `};`,
    ],
  });

  expect(heads(main(["check", folder], "/").out)).toEqual(["src/view.ts:4 tinker/kind"]);
});

test("a line the lint config prints does not hide the report", { timeout: 60_000 }, () => {
  const folder = appOf({ "src/a.ts": [`export const one = 1;`] });
  writeFileSync(
    join(folder, "vite.config.ts"),
    `console.log("{ plugin note");\nconsole.error("plugin note");\n${configs["vite.config.ts"]}`,
  );
  writeFileSync(join(folder, "tinker.graph"), "# tinker.graph 6\noutside . files{1} lines{12}\n");

  expect(main(["check", folder], "/").out).toBe(
    "ran: bun check, lint, rules (1 files), graph (0 operations, 0 views)\ntinker check: OK\n",
  );
});

test("a tool that cannot start stops the run with exit 2 and the reason", () => {
  const folder = appOf(
    { "src/a.ts": [`export const one = 1;`], "tinker.json": [`{ "types": "tsc" }`] },
    false,
  );
  mkdirSync(join(folder, "node_modules/.bin"), { recursive: true });
  writeFileSync(join(folder, "node_modules/.bin/tsc"), "not a program\n");
  chmodSync(join(folder, "node_modules/.bin/tsc"), 0o644);
  writeFileSync(join(folder, "node_modules/.bin/vp"), "not a program\n");

  const result = main(["check", folder], "/");

  expect(result.code).toBe(2);
  expect(result.err).toMatch(/^tinker check: tsc failed and named no file:\n.*EACCES/);
});

/**
 * A check whose tools look at the other programs, so each one has to run: a mutation lane gives no
 * answer that it kept of an earlier run (ADR 0170 d22).
 */
function liveCheck(folder: string) {
  const { TOOL_MEMO } = process.env;
  delete process.env.TOOL_MEMO;
  const report = main(["check", folder], "/");
  if (TOOL_MEMO !== undefined) process.env.TOOL_MEMO = TOOL_MEMO;
  return report;
}

/** A tool that ends only once the other one has started, and then says it found nothing. */
const meets = (own: string, other: string) => [
  `#!/bin/sh`,
  `if [ "$2" = "--print-config" ]; then printf '{\\n}\\n'; exit; fi`,
  `touch ${own}`,
  `for turn in $(seq 200); do [ -e ${other} ] && break; sleep 0.05; done`,
  `[ -e ${other} ] && echo '{ "diagnostics": [] }'`,
];

test("the types and the lint are checked at the same time", { timeout: 60_000 }, () => {
  const files = {
    "src/a.ts": [`export const one = 1;`],
    "tinker.json": [`{ "types": "tsc" }`],
    "node_modules/.bin/tsc": meets("types.started", "lint.started"),
    "node_modules/.bin/vp": meets("lint.started", "types.started"),
  };
  const folder = appOf(files, false);
  for (const tool of ["tsc", "vp"]) chmodSync(join(folder, "node_modules/.bin", tool), 0o755);

  const { out, err } = liveCheck(folder);

  expect(err).toBe("");
  expect(out).toContain("ran: tsc, lint, rules (1 files)");
});

const read = "node_modules/.cache/tinker/graph-*.json";

/**
 * A tool that finds nothing. It leaves a file `beside` when the other tool is at work with it, and
 * one `graph` when the graph is read before it ends, for which it waits so many turns.
 */
const apart = (own: string, other: string, turns: number) => [
  `#!/bin/sh`,
  `touch ${own}`,
  `for turn in $(seq ${turns}); do`,
  `  [ -e ${other} ] && touch beside`,
  `  ls ${read} && touch graph && break`,
  `  sleep 0.05`,
  `done > said 2>&1`,
  `rm ${own}`,
  `[ "$2" = "--print-config" ] && printf '{\\n}\\n' || echo '{ "diagnostics": [] }'`,
];

/** What a check runs at the same time in an app with so many bytes of code. */
function besideOf(code: number, turns: number, types = "tsc") {
  const folder = appOf(
    {
      "tinker.json": [JSON.stringify({ types })],
      "src/large.d.ts": [`/*${" ".repeat(code)}*/`],
      [`node_modules/.bin/${types}`]: apart("types.runs", "lint.runs", 10),
      "node_modules/.bin/vp": apart("lint.runs", "types.runs", turns),
    },
    false,
  );
  for (const tool of [types, "vp"]) chmodSync(join(folder, "node_modules/.bin", tool), 0o755);
  for (const path of ["tsrs", ".bin/tsrs-lint"]) {
    symlinkSync(at(`node_modules/${path}`), join(folder, "node_modules", path));
  }
  delete process.env.CI;

  const { out, err } = liveCheck(folder);

  process.env.CI = "1";
  expect(err).toBe("");
  expect(out).toContain(`ran: ${types}, lint, `);
  return ["beside", "graph"].filter((name) => existsSync(join(folder, name)));
}

/** The memory that a check counts with (ADR 0233). */
const free = () =>
  process.platform === "darwin" ? (totalmem() * 2) / 3 : process.availableMemory();

test("an app too large for the memory has one tool at a time", { timeout: 60_000 }, () => {
  expect(besideOf(free() / 1000, 10)).toEqual([]);
});

test("the graph is read beside the lint when those two fit", { timeout: 60_000 }, () => {
  expect(besideOf((free() * 0.8 - 1e9) / 1000, 400)).toEqual(["graph"]);
});

test("the Rust engine needs half the memory, so more fits", { timeout: 60_000 }, () => {
  expect(besideOf((free() * 1.6 - 1e9) / 1000, 400, "tsrs")).toEqual(["graph"]);
});

test("the type engine has ended when the tests start", { timeout: 60_000 }, () => {
  const folder = appOf({
    "src/a.ts": [`export const one = 1;`],
    "tinker.json": [JSON.stringify({ tests: "ps -A -o ppid= -o args= > programs" })],
  });

  liveCheck(folder);

  const programs = readFileSync(join(folder, "programs"), "utf8").split("\n");
  const own = programs.filter((line) => Number.parseInt(line, 10) === process.pid);
  expect(own.join("\n")).toContain("ps -A");
  expect(own.filter((line) => line.includes("--api"))).toEqual([]);
});

test(
  "a Tinker lint rule no skill teaches prints its own message, with no skill notice",
  { timeout: 60_000 },
  () => {
    const folder = appOf({
      "vite.config.ts": [
        `import { defineConfig } from "vite-plus";`,
        ``,
        `import { gates } from "${at("src/config.ts")}";`,
        ``,
        `export default defineConfig({`,
        `  lint: {`,
        `    ignorePatterns: ["node_modules/**"],`,
        `    jsPlugins: [{ name: "tinker", specifier: "${at("lint/index.mjs")}" }],`,
        `    options: { typeAware: true },`,
        `    rules: { "tinker/body-steps": "error" },`,
        `    overrides: [{ files: ["src/**"], rules: gates }],`,
        `  },`,
        `});`,
      ],
      "src/view.ts": [
        `export let n = 0;`,
        `if (n === 0) {`,
        ...Array<string>(6).fill("  n++;"),
        `}`,
      ],
    });

    expect(main(["check", folder], "/").out.split("\n").slice(0, 2)).toEqual([
      "src/view.ts:2 tinker/body-steps Split this block into steps with a blank line between them.",
      "",
    ]);
  },
);

const gapsDoc = [`## G1: a cast Core cannot type yet`, ``, `- Status: open`, `- Lines: 1`, ``];

test(
  "a lint comment that turns a gate off fails the types stage, once per comment",
  { timeout: 60_000 },
  () => {
    const folder = appOf({
      "src/a.ts": [
        `// oxlint-disable-next-line typescript/consistent-type-assertions -- a reason`,
        `export const a = JSON.parse("1") as string;`,
        `/* eslint-disable-next-line */`,
        `export const b = [1].at(0)!;`,
        `// oxlint-disable-next-line curly`,
        `export const c = 1;`,
        `export const d = "// eslint-disable-line";`,
        `/*`,
        `  eslint-disable-next-line @typescript-eslint/no-explicit-any,`,
        `  no-non-null-assertion`,
        `*/`,
        `export const e: any = [1].at(0)!;`,
        `export const f = {`,
        `  g: JSON.parse("2") as string, // eslint-disable-line consistent-type-assertions`,
        `};`,
      ],
    });

    const { code, out } = main(["check", folder, "--json"], "/");

    expect(code).toBe(1);
    expect(JSON.parse(out)).toMatchObject({
      kind: "failed",
      stage: "types",
      total: 4,
      findings: [
        {
          line: 1,
          rule: "tinker/gap",
          what: "a `lint-disable` comment turns off the gate consistent-type-assertions",
        },
        { line: 3, what: "a `lint-disable` comment turns off every gate" },
        {
          line: 8,
          what: "a `lint-disable` comment turns off the gate no-non-null-assertion, no-explicit-any",
        },
        {
          line: 14,
          what: "a `lint-disable` comment turns off the gate consistent-type-assertions",
        },
      ],
    });
  },
);

test("a gap marker never allows a type error", { timeout: 60_000 }, () => {
  const folder = appOf({
    "tinker.json": [`{ "gaps": "gaps.md" }`],
    "gaps.md": gapsDoc,
    "src/a.ts": [`// tinker-gap: G1`, `export const n: number = "x";`],
  });

  const { code, out } = main(["check", folder], "/");

  expect(code).toBe(1);
  expect(heads(out)).toEqual(["src/a.ts:2 TS2322"]);
});

test("a gap row allows a gate finding, and counts it", { timeout: 60_000 }, () => {
  const folder = appOf({
    "tinker.json": [`{ "gaps": "gaps.md" }`],
    "gaps.md": gapsDoc,
    "src/a.ts": [`// tinker-gap: G1`, `export const a = JSON.parse("1") as string;`],
  });

  expect(main(["check", folder], "/")).toEqual({
    code: 0,
    out: "gaps: G1 1/1\nran: bun check, lint, rules (1 files), graph (0 operations, 0 views)\ntinker check: OK\n",
    err: "",
  });
});

test(
  "a gap marker with no gate finding below it fails the rules stage",
  { timeout: 60_000 },
  () => {
    const folder = appOf({
      "tinker.json": [`{ "gaps": "gaps.md" }`],
      "gaps.md": gapsDoc,
      "src/a.ts": [`// tinker-gap: G1`, `export const a = 1;`],
    });

    expect(heads(main(["check", folder], "/").out)).toEqual(["src/a.ts:1 tinker/gap"]);
  },
);
