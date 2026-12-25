import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterAll, expect, test } from "vitest";

import { check, isError, main } from "@/index";

const folders: string[] = [];

/**
 * Core's package, as an app installs it: Intent reads its skills from there. Found through this
 * package's own `node_modules`, which a Stryker sandbox links too: the tree above a sandbox
 * holds no `core`.
 */
const core = realpathSync(
  fileURLToPath(new URL("../node_modules/@tinkered/core", import.meta.url)),
);

/** The CLI's own entry, run in a child process. */
const cli = fileURLToPath(new URL("../src/cli.ts", import.meta.url));

/** The CLI's own `src/`, as a URL: where an `@/` import points (ADR 0112). */
const source = new URL("../src/", import.meta.url).href;

/**
 * Lets plain Node run the CLI's source: it adds the `.ts` ending the source leaves out, and maps
 * `@/` to the CLI's own `src/`, as Vite does for the tests. A child process is the only way to
 * set `NODE_PATH`: Node reads it once, at start.
 */
const tsEndings = `data:text/javascript,${encodeURIComponent(`
import { registerHooks } from "node:module";
registerHooks({
  resolve(specifier, context, next) {
    const local = specifier.startsWith("@/") ? new URL(specifier.slice(2), "${source}").href : specifier;
    try {
      return next(local, context);
    } catch (error) {
      if (!local.startsWith(".") && !local.startsWith("file:")) throw error;
      return next(\`\${local}.ts\`, context);
    }
  },
});
`)}`;

afterAll(() => {
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});

/** A fresh app folder that holds only these files. */
function appOf(files: Record<string, string>) {
  const folder = mkdtempSync(join(tmpdir(), "tinker-main-"));
  folders.push(folder);
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), text);
  }
  return folder;
}

/** A package that ships one skill, so Intent lists it and the check reads its sections. */
function skillPackage(folder: string, skill: string) {
  const root = join(folder, "node_modules/@tinkered/kit");
  const manifest = {
    name: "@tinkered/kit",
    version: "1.0.0",
    keywords: ["tanstack-intent"],
    repository: { type: "git", url: "git+https://github.com/lagz0ne/tinkered.git" },
  };

  mkdirSync(join(root, "skills/kit"), { recursive: true });
  writeFileSync(join(root, "package.json"), JSON.stringify(manifest));
  writeFileSync(join(root, "skills/kit/SKILL.md"), skill);

  writeFileSync(
    join(folder, "package.json"),
    JSON.stringify({
      dependencies: { "@tinkered/kit": "1.0.0" },
      intent: { skills: ["@tinkered/*"] },
    }),
  );
}

const skill = (right: string) =>
  [
    "---",
    "name: kit",
    "description: Use when a check prints tinker/one-wire or tinker/react-state.",
    "---",
    "",
    "## Common mistakes",
    "",
    "### HIGH: `fetch` on the page [tinker/one-wire]",
    "",
    "Wrong:",
    "",
    "```ts",
    "# not a heading",
    "fetch(url);",
    "```",
    "",
    right,
    "",
    "Check: the lint.",
    "",
    "### HIGH: `useState` [tinker/react-state]",
    "",
    "Right: a `data` cell.",
    "",
    "### HIGH: `useEffect` [tinker/react-state]",
    "",
    "Right: a `resource`, with steps:",
    "",
    "- one",
    "- two",
    "",
    "Not this line.",
    "",
  ].join("\n");

test("each finding prints its rule id, then the Right part of its skill section", () => {
  const folder = appOf({
    "src/b.tsx": `export const View = () => {\n  useEffect(() => {});\n  fetch("/api");\n  useState(0);\n  fetch("/b");\n  return <b />;\n};\n`,
  });
  skillPackage(folder, skill("Right: add an address to the contract\nand call it."));

  expect(main(["check", "."], folder)).toEqual({
    code: 1,
    out: [
      "src/b.tsx:2 tinker/react-state `useEffect`: React's own state or effect",
      "  Right: a `resource`, with steps:",
      "  - one",
      "  - two",
      "  more: tinker skill load @tinkered/kit#kit",
      "",
      "src/b.tsx:3 tinker/one-wire `fetch`: a page's own network call",
      "  Right: add an address to the contract",
      "  and call it.",
      "  more: tinker skill load @tinkered/kit#kit",
      "",
      "src/b.tsx:4 tinker/react-state `useState`: React's own state or effect",
      "  Right: a `data` cell.",
      "  more: tinker skill load @tinkered/kit#kit",
      "",
      "src/b.tsx:5 tinker/one-wire `fetch`: a page's own network call",
      "  fix: as above",
      "",
      "ran: rules (1 files, 4 findings)",
      "skipped: tsc (no tsconfig.json), lint (no vite.config), graph",
      "tinker check: rules failed.",
      "Next: fix each finding, then run `tinker check` again.",
      "",
    ].join("\n"),
    err: "",
  });
});

test("the fix is read from the skill on each run: a changed Right line prints", () => {
  const folder = appOf({ "src/a.ts": `fetch("/api");\n` });
  skillPackage(folder, skill("Right: one wire."));
  expect(main(["check", folder], "/").out).toContain("\n  Right: one wire.\n");

  skillPackage(folder, skill("Right: the rpc client."));
  expect(main(["check", folder], "/").out).toContain("\n  Right: the rpc client.\n");
});

test("a rule with no section says so, and points at the skill list", () => {
  const folder = appOf({ "src/a.ts": `export function shout() {}\n` });
  skillPackage(folder, skill("Right: one wire."));

  expect(main(["check", folder], "/").out.split("\n").slice(0, 3)).toEqual([
    "src/a.ts:1 tinker/plain a plain function",
    "  No skill you have teaches this rule: run `tinker skill list`.",
    "",
  ]);
});

test("each kind of tinker/plain finding prints the Right part of its own section of Core's skills (#134)", () => {
  const folder = appOf({
    "package.json": JSON.stringify({
      dependencies: { "@tinkered/core": "*" },
      intent: { skills: ["@tinkered/*"] },
    }),
    "src/a.ts": [
      `import { operation } from "@tinkered/core";`,
      `export function shout(text: string) {`,
      `  return text + "!";`,
      `}`,
      `export const smtp = { send: async (to: string) => void to };`,
      `export const use = operation({`,
      `  label: "use",`,
      `  run: () => {`,
      `    const add = (a: number, b: number) => a + b;`,
      `    [1].map(add);`,
      `    return add(1, 2);`,
      `  },`,
      `});`,
    ].join("\n"),
  });
  mkdirSync(join(folder, "node_modules/@tinkered"), { recursive: true });
  symlinkSync(core, join(folder, "node_modules/@tinkered/core"), "dir");

  const { out } = main(["check", folder], "/");

  expect(out).toContain(
    "src/a.ts:2 tinker/plain a plain function\n  Right: make it an operation and name it in `depends`,\n",
  );
  expect(out).toContain(
    "src/a.ts:5 tinker/plain a plain function in an object, `{ key: fn }`\n  Right: make the adapter a backend capsule, and\n",
  );
  expect(out).toContain(
    "src/a.ts:9 tinker/plain a helper, called by name at src/a.ts:11\n  Right: make `add` an operation. Or keep a\n",
  );
});

test("at most 5 findings print, in file, line and rule order; the count says how many", () => {
  const folder = appOf({
    "src/b.tsx": `export const View = () => {\n  return <b />;\n};\n`,
    "src/a.tsx": [
      `export const View = () => {`,
      `  fetch("/api");`,
      `  return <b onClick={() => useState(fetch("/api"))} />;`,
      `};`,
      `export function late() {}`,
      `fetch("/api");`,
    ].join("\n"),
    "src/c.ts": `export function shout() {}\n`,
  });

  const { out } = main(["check", folder], "/");
  const heads = out.split("\n").filter((line) => /^\S+:\d+ /.test(line));

  expect(heads.map((line) => line.split(" ").slice(0, 2).join(" "))).toEqual([
    "src/a.tsx:2 tinker/one-wire",
    "src/a.tsx:3 tinker/one-wire",
    "src/a.tsx:3 tinker/react-state",
    "src/a.tsx:5 tinker/plain",
    "src/a.tsx:6 tinker/one-wire",
  ]);
  expect(out).toContain("\ntinker check: rules failed, 6 findings, 5 shown.\n");
});

test("--json prints the same report as data", () => {
  const folder = appOf({ "src/a.ts": `fetch("/api");\n` });
  skillPackage(folder, skill("Right: one wire."));

  const result = main(["check", folder, "--json"], "/");

  expect(result.code).toBe(1);
  expect(JSON.parse(result.out)).toEqual({
    kind: "failed",
    stage: "rules",
    total: 1,
    findings: [
      {
        path: "src/a.ts",
        line: 1,
        rule: "tinker/one-wire",
        what: "`fetch`: a page's own network call",
        fix: ["Right: one wire."],
        skill: "@tinkered/kit#kit",
      },
    ],
    ran: ["rules (1 files, 1 finding)"],
    skipped: ["tsc (no tsconfig.json)", "lint (no vite.config)", "graph"],
    gaps: [],
  });
  expect(JSON.parse(main(["--json", "check", appOf({})], "/").out)).toMatchObject({
    kind: "incomplete",
  });
});

test("a run that fails names each later stage of the app as skipped (#164)", () => {
  const folder = appOf({
    "src/a.ts": `fetch("/api");\n`,
    "cmds/index.html": `<script type="module" src="./main.js"></script>\n`,
    "tinker.json": JSON.stringify({ tests: "true", build: {}, stages: ["easel-world"] }),
  });

  expect(main(["check", folder], "/").out).toContain(
    [
      "",
      "ran: rules (1 files, 1 finding)",
      "skipped: tsc (no tsconfig.json), lint (no vite.config), graph, budget, tests, exits, effects, kept, easel-world",
      "tinker check: rules failed.",
      "",
    ].join("\n"),
  );
});

test("a listed entry with no page is a budget stage too, and an app with no tests skips none", () => {
  const folder = appOf({
    "src/a.ts": `fetch("/api");\n`,
    "tinker.json": JSON.stringify({
      budgets: { "cmds/gone.ts": { limit: "1 KB", reason: "A small cmd." } },
      build: {},
    }),
  });

  expect(main(["check", folder], "/").out).toContain(", graph, budget\ntinker check: rules failed");
});

test("a file with a longer ending is not app code", () => {
  const folder = appOf({
    "src/a.ts.txt": `export function shout() {}\nfetch("/api");\n`,
    "src/b.tsx.bak": `export function shout() {}\nfetch("/api");\n`,
  });

  expect(main(["check", folder], "/").out).toContain("ran: rules (0 files)\n");
});

test("the root defaults to the folder the command runs in", () => {
  const folder = appOf({ "cmds/a.ts": `export const one = 1;\n`, "src/b.ts": `export {};\n` });

  expect(main(["check"], folder).out).toContain("ran: rules (2 files)\n");
});

test("clean rules with a tool skipped are no OK: the answer is not done, exit 2", () => {
  expect(main(["check", appOf({ "src/a.ts": `export {};\n` })], "/")).toEqual({
    code: 2,
    out: [
      "ran: rules (1 files)",
      "skipped: tsc (no tsconfig.json), lint (no vite.config)",
      "tinker check: not done. A check did not run, so this is no OK.",
      "Next: add the config the skipped line names, then run `tinker check` again.",
      "",
    ].join("\n"),
    err: "",
  });
});

test("a root that is not there exits 2, before any check", () => {
  const folder = join(appOf({}), "typo");

  expect(main(["check", folder], "/")).toEqual({
    code: 2,
    out: "",
    err: `tinker check: no folder at ${folder}\n`,
  });
  expect(main(["graph", folder], "/")).toEqual({
    code: 2,
    out: "",
    err: `tinker graph: no folder at ${folder}\n`,
  });
});

test(
  "tinker graph with types: tsrs and no tsrs installed exits 2 and names the key, NODE_PATH or not",
  { timeout: 60_000 },
  () => {
    const folder = appOf({ "src/a.ts": `export {};\n`, "tinker.json": `{ "types": "tsrs" }` });
    const store = appOf({
      "tsrs/package.json": `{ "name": "tsrs", "exports": { "./sync": "./sync.js" } }`,
      "tsrs/sync.js": "",
    });
    const env = { ...process.env, NODE_PATH: store };

    const run = spawnSync(process.execPath, ["--import", tsEndings, cli, "graph", folder], {
      encoding: "utf8",
      env,
    });

    expect({ code: run.status, out: run.stdout, err: run.stderr }).toEqual({
      code: 2,
      out: "",
      err: "tinker graph: no tsrs: `types` in tinker.json names it; add its package\n",
    });
  },
);

test("a tsrs with no ./sync export is not called missing: Node's own error stands", () => {
  const folder = appOf({
    "src/a.ts": `export {};\n`,
    "tinker.json": `{ "types": "tsrs" }`,
    "node_modules/tsrs/package.json": `{ "name": "tsrs", "exports": { ".": "./index.js" } }`,
  });

  const graph = () => main(["graph", folder], "/");

  expect(graph).toThrow(expect.objectContaining({ code: "ERR_PACKAGE_PATH_NOT_EXPORTED" }));
});

test("a tsrs that is no release of the CLI's TypeScript line exits 2 and names the upgrade", () => {
  const app = (version: string) =>
    appOf({
      "src/a.ts": `export {};\n`,
      "tinker.json": `{ "types": "tsrs" }`,
      "node_modules/tsrs/package.json": JSON.stringify({
        name: "tsrs",
        version,
        exports: { "./sync": "./sync.js" },
      }),
      "node_modules/tsrs/sync.js": "",
    });
  const upgrade = (version: string) =>
    `tinker graph: no tsrs 7.1: the app has tsrs ${version}; the graph reads TypeScript 7.1's nodes, so upgrade tsrs to the latest 7.1.x\n`;

  for (const version of ["7.1.0-beta.tsrs7", "7.1.0-rc.5", "7.2.0"]) {
    expect(main(["graph", app(version)], "/")).toEqual({ code: 2, out: "", err: upgrade(version) });
  }
});

test("under Bun, the graph is the one Node reads (ADR 0220)", { timeout: 60_000 }, () => {
  const folder = appOf({
    "tsconfig.json": JSON.stringify({
      compilerOptions: { module: "esnext", moduleResolution: "bundler" },
      include: ["src"],
    }),
    "src/a.ts": [
      `import { data, operation } from "@tinkered/core";`,
      `export const total = data({ label: "total", initial: 0 });`,
      `export const add = operation({`,
      `  label: "add",`,
      `  depends: { total: total.write },`,
      `  run: ({ total }) => total.set(1),`,
      `});`,
      ``,
    ].join("\n"),
  });
  mkdirSync(join(folder, "node_modules/@tinkered"), { recursive: true });
  symlinkSync(core, join(folder, "node_modules/@tinkered/core"), "dir");

  const bun = spawnSync("bun", [cli, "graph", folder], { encoding: "utf8" });

  expect({ code: bun.status, err: bun.stderr }).toEqual({ code: 0, err: "" });
  expect(bun.stdout).toContain("add");
  expect(bun.stdout).toBe(main(["graph", folder], "/").out);
});

/** The first page (ADR 0194 decision 1), word for word. */
const firstPage = [
  "tinker: the check for an app an agent writes.",
  "",
  "After each edit:",
  "  tinker check",
  "  Fix each finding, then run it again. Only",
  '  "tinker check: OK" means the work is done.',
  "After you change an operation or a test:",
  "  tinker check --write",
  "  Then read the diff of tinker.graph and",
  "  tinker.effects, and commit them. A changed",
  "  line you did not mean is a bug.",
  "To learn an app you did not write:",
  "  tinker graph",
  "A finding names its skill:",
  "  tinker skill load <skill>",
  "",
  "Commands:",
  "  tinker build [root]",
  "  tinker check [root] [--json] [--write] [--no-tests]",
  "  tinker dev [root]",
  "  tinker graph [root] [--write]",
  "  tinker pins [root] [--since <ref>] [--json]",
  "  tinker skill list",
  "  tinker skill load <skill>",
  "  tinker upgrade [root] [--from <version>]",
  "  tinker walk [root] [--at-once] [--lanes <n>]",
  "More on one: tinker <command> --help",
  "",
].join("\n");

const checkUsage = "usage: tinker check [root] [--json] [--write] [--no-tests]";
const skillUsage = "usage: tinker skill list\n       tinker skill load <skill>";
const pinsUsage = "usage: tinker pins [root] [--since <ref>] [--json]";
const upgradeUsage = "usage: tinker upgrade [root] [--from <version>]";

const walkUsage = "usage: tinker walk [root] [--at-once] [--lanes <n>]";

/** Each wrong call of a known command, and what it prints (ADR 0194 decision 4). */
const wrongCalls: [string[], string][] = [
  [["walk", ".", "--json"], `tinker walk: no flag --json.\n${walkUsage}`],
  [["walk", "--lanes", "0"], `tinker walk: --lanes takes 1 to 99.\n${walkUsage}`],
  [["walk", "--at-once", "--lanes", "x2"], `tinker walk: --lanes takes 1 to 99.\n${walkUsage}`],
  [["walk", "--at-once", "--lanes", "100"], `tinker walk: --lanes takes 1 to 99.\n${walkUsage}`],
  [["graph", ".", "--json"], "tinker graph: no flag --json.\nusage: tinker graph [root] [--write]"],
  [["build", "--json"], "tinker build: no flag --json.\nusage: tinker build [root]"],
  [["dev", ".", "more"], "tinker dev: spare argument more.\nusage: tinker dev [root]"],
  [["check", ".", "--since"], `tinker check: no flag --since.\n${checkUsage}`],
  [["check", ".", "more"], `tinker check: spare argument more.\n${checkUsage}`],
  [["check", ".", "--json=yes"], `tinker check: --json takes no value.\n${checkUsage}`],
  [["--json", "graph", "."], "tinker graph: no flag --json.\nusage: tinker graph [root] [--write]"],
  [["--json", "skill", "list"], `tinker skill: no flag --json.\n${skillUsage}`],
  [["--json", "pins", "."], `tinker pins: pins comes before its flags.\n${pinsUsage}`],
  [
    ["--from", "1.0.0", "upgrade"],
    `tinker upgrade: upgrade comes before its flags.\n${upgradeUsage}`,
  ],
  [["skill"], `tinker skill: it needs list or load.\n${skillUsage}`],
  [["skill", "find"], `tinker skill: no action find.\n${skillUsage}`],
  [["skill", "load"], `tinker skill: load needs a skill.\n${skillUsage}`],
  [["skill", "list", "more"], `tinker skill: spare argument more.\n${skillUsage}`],
  [["skill", "load", "a#b", "more"], `tinker skill: spare argument more.\n${skillUsage}`],
  [["skill", "list", "--json"], `tinker skill: no flag --json.\n${skillUsage}`],
  [["pins", "--since"], `tinker pins: --since needs a value.\n${pinsUsage}`],
  [["pins", ".", "--write"], `tinker pins: no flag --write.\n${pinsUsage}`],
  [["pins", ".", "--json=yes"], `tinker pins: --json takes no value.\n${pinsUsage}`],
  [["pins", ".", "more"], `tinker pins: spare argument more.\n${pinsUsage}`],
  [["upgrade", "--from"], `tinker upgrade: --from needs a value.\n${upgradeUsage}`],
  [["upgrade", ".", "more"], `tinker upgrade: spare argument more.\n${upgradeUsage}`],
];

/** The table's answers (ADR 0194 decision 6), each line under 50 characters. */
const noServer = [
  "To run the app, use `tinker dev`. To check a",
  "change, use `tinker check`: it runs the tests",
  "that tinker.json names, and starts no server.",
];

const answers: [string, string[]][] = [
  ["serve", noServer],
  ["start", noServer],
  [
    "test",
    [
      "`tinker check` runs the tests that tinker.json",
      "names, after the types, the rules and the graph.",
    ],
  ],
  ["lint", ["`tinker check` runs the app's lint in its", "rules stage, after the types."]],
  ["fix", ["tinker fixes nothing by itself. Each finding", "of `tinker check` prints its fix."]],
  [
    "init",
    [
      "tinker has no setup command. A new app starts",
      "from the template lagz0ne/tinker-app; an app",
      "you have follows docs/start.md.",
    ],
  ],
  ["skills", ["The command is `tinker skill list`."]],
];

test.each([["--help"], ["-h"], ["help"]])(
  "tinker %s prints the first page to stdout, exit 0",
  (ask) => {
    expect(main([ask], "/")).toEqual({ code: 0, out: firstPage, err: "" });
  },
);

test("a bare tinker, or one with only a flag, prints the first page to stderr, exit 2", () => {
  expect(main([], "/")).toEqual({ code: 2, out: "", err: firstPage });
  expect(main(["--json"], "/")).toEqual({ code: 2, out: "", err: firstPage });
});

test("tinker graph --help prints its usage line, then its part of the old text", () => {
  expect(main(["graph", "--help"], "/")).toEqual({
    code: 0,
    out: [
      "usage: tinker graph [root] [--write]",
      "",
      "graph prints the app's graph: one line per operation, with its exits and what its run reads,",
      "writes and calls. The lines are facts; the reader judges them. --write writes them to",
      "tinker.graph, for the app to commit.",
      "",
    ].join("\n"),
    err: "",
  });
});

test.each([
  ["check", '"tinker check: OK" and exit 0 is the only sign that the work is done.'],
  ["build", "It stops when the page holds server code"],
  ["dev", "dev puts in no shortcut."],
  ["graph", "The lines are facts; the reader judges them."],
  ["pins", "A live mutant is a fact, never a failure"],
  ["skill", "A finding's\nmore: line names the skill to load."],
  ["upgrade", "CI, NO_UPDATE_NOTIFIER or --json turn\nit off."],
  ["walk", "Exit 1 is a finding."],
])(
  "tinker %s --help, -h after any words, and help <command> print one help, exit 0",
  (command, line) => {
    const flag = main([command, "--help"], "/");
    const others = [
      main([command, "-h"], "/"),
      main(["help", command], "/"),
      main([command, ".", "--json", "-h"], "/"),
    ];

    expect(flag).toEqual({ code: 0, out: expect.stringContaining(line), err: "" });
    expect(flag.out.startsWith(`usage: tinker ${command}`)).toBe(true);
    expect(others).toEqual([flag, flag, flag]);
  },
);

test.each(wrongCalls)(
  "the wrong call %j names what is wrong, then the usage and where to read more, exit 2",
  (argv, head) => {
    const named = head.slice(0, head.indexOf(":"));

    expect(main(argv, "/")).toEqual({
      code: 2,
      out: "",
      err: `${head}\nMore: ${named} --help\n`,
    });
  },
);

test.each([[["serve"]], [["help", "serve"]], [["serve", "--json"]]])(
  "the unknown command %j says what to run in its place, exit 2",
  (argv) => {
    expect(main(argv, "/")).toEqual({
      code: 2,
      out: "",
      err: [
        "tinker serve: no such command.",
        ...noServer,
        "Commands: build, check, dev, graph,",
        "pins, skill, upgrade, walk.",
        "More: tinker --help",
        "",
      ].join("\n"),
    });
  },
);

test.each([[["deploy"]], [["help", "deploy"]], [["deploy", "--help"]]])(
  "an unknown command %j that is no word of the table gets the command list alone",
  (argv) => {
    expect(main(argv, "/")).toEqual({
      code: 2,
      out: "",
      err: [
        "tinker deploy: no such command.",
        "Commands: build, check, dev, graph,",
        "pins, skill, upgrade, walk.",
        "More: tinker --help",
        "",
      ].join("\n"),
    });
  },
);

test.each(answers)("tinker %s, a word of the table, prints its answer", (word, answer) => {
  const { err } = main([word], "/");

  expect(err).toBe(
    [
      `tinker ${word}: no such command.`,
      ...answer,
      "Commands: build, check, dev, graph,",
      "pins, skill, upgrade, walk.",
      "More: tinker --help",
      "",
    ].join("\n"),
  );
  expect(err.split("\n").filter((line) => line.length >= 50)).toEqual([]);
});

test("each wrong call prints under 400 bytes", () => {
  const calls = [...wrongCalls.map(([argv]) => argv), ...answers.map(([word]) => [word])];

  const sizes = calls.map((argv) => Buffer.byteLength(main(argv, "/").err));

  expect(sizes.filter((size) => size >= 400)).toEqual([]);
});

test.each([
  [`{ "page": `, "the file is not JSON"],
  [`[]`, "the file is not an object"],
  [`null`, "the file is not an object"],
  [`{ "plain": { "entries": { "a.ts": { "f": "Why." }, "b.ts": 1 } } }`, "`plain.entries` maps"],
  [`{ "page": { "files": ["src/**", 1] } }`, "`page.files` is a list of globs"],
  [`{ "plain": 1 }`, "`plain` and `page` are objects"],
  [`{ "page": [] }`, "`plain` and `page` are objects"],
  [`{ "plain": { "entries": { "a.ts": ["f"] } } }`, "`plain.entries` maps"],
  [`{ "plain": { "entries": { "a.ts": { "f": 1 } } } }`, "`plain.entries` maps"],
  [`{ "plain": { "entries": [] } }`, "`plain.entries` maps"],
  [`{ "page": { "files": "src" } }`, "`page.files` is a list of globs"],
  [`{ "page": { "files": [1] } }`, "`page.files` is a list of globs"],
  [`{ "page": { "skip": ["src/**"] } }`, "`page.skip` maps a glob to a reason"],
  [`{ "page": { "skip": { "src/**": true } } }`, "`page.skip` maps a glob to a reason"],
  [`{ "gaps": ["docs/gaps.md"] }`, "`gaps` is the path of the gaps doc"],
])("a config of the wrong shape (%s) stops the run with exit 2", (text, reason) => {
  const folder = appOf({ "tinker.json": text, "src/a.ts": `fetch("/api");\n` });

  const result = main(["check", folder], "/");

  expect(result.code).toBe(2);
  expect(result.out).toBe("");
  expect(result.err).toContain(`tinker.json: ${reason}`);
});

test("check throws BadConfig with the file and the reason", () => {
  const folder = appOf({ "tinker.json": `{ "page": { "files": "src" } }` });

  try {
    check(folder);
  } catch (error) {
    if (!isError(error, "BadConfig")) throw error;
    expect(error.payload).toEqual({
      path: "tinker.json",
      reason: "`page.files` is a list of globs",
    });
    return;
  }
  expect.unreachable("check accepted a bad config");
});

test("an empty config and a config of reasons are both read", () => {
  const empty = appOf({ "tinker.json": `{}`, "src/a.ts": `export {};\n` });
  const full = appOf({
    "tinker.json": JSON.stringify({
      plain: { entries: { "src/a.ts": { shout: "Why." } } },
      page: { files: ["src/**"], skip: {} },
    }),
    "src/a.ts": `export function shout() {}\n\nexport function toString() {}\n`,
  });

  expect(check(empty)).toEqual({ files: 1, findings: [], gaps: [] });
  expect(check(full).findings).toEqual([
    { path: "src/a.ts", line: 3, rule: "tinker/plain", what: "a plain function" },
  ]);
});

test("a config under the name before ADR 0156 stops the run with the new name", () => {
  const folder = appOf({ "tinker-analyze.json": `{}`, "src/a.ts": `export {};\n` });

  expect(main(["check", folder], "/")).toEqual({
    code: 2,
    out: "",
    err: "tinker-analyze.json: rename this file to tinker.json\n",
  });
  expect(check(appOf({ "tinker.json": `{}`, "tinker-analyze.json": `[]` })).findings).toEqual([]);
});

test("skill list names each skill the app has; skill load prints its text", () => {
  const folder = appOf({});
  skillPackage(folder, skill("Right: one wire."));

  expect(main(["skill", "list"], folder)).toEqual({
    code: 0,
    out: [
      "@tinkered/kit#kit",
      "  Use when a check prints tinker/one-wire or tinker/react-state.",
      "",
      "Load one: tinker skill load <skill>",
      "",
    ].join("\n"),
    err: "",
  });
  expect(main(["skill", "load", "@tinkered/kit#kit"], folder)).toEqual({
    code: 0,
    out: skill("Right: one wire."),
    err: "",
  });
});

test("an app with no skills says so; a skill it lacks exits 2 with the reason", () => {
  const folder = appOf({});

  expect(main(["skill", "list"], folder).out).toBe(
    "no skills found: add a package that ships skills\n",
  );
  const missing = main(["skill", "load", "@tinkered/kit#kit"], folder);
  expect(missing.code).toBe(2);
  expect(missing.err).toContain("@tinkered/kit");
});
