import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterAll, afterEach, expect, test, vi } from "vitest";

import { main } from "@/index";

/** This package's folder: an app links what its `node_modules` holds, TypeScript and Core. */
const at = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url));

const folders: string[] = [];

afterAll(() => {
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});

afterEach(() => vi.unstubAllEnvs());

/** What a test file does in this app: the trace it writes, and how its run ends. */
type Plan = {
  /** The lines of its trace; none writes no trace file. */
  trace?: string[];
  /** What it prints, and its status, in the run with no mutant. */
  out?: string;
  err?: string;
  status?: number;
  /** The mutants it fails on, each by a part of its JSON. */
  kills?: string[];
};

/** What one call of the test command got. */
type Run = { files: string[]; mutant?: string; names: string[] };

/** The app's test command: it reads `plan.json`, and it notes each run in `runs.log`. */
const runner = `import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
const files = process.argv.slice(2);
const { TINKER_TRACE: trace, TINKER_MUTANT: mutant } = process.env;
const names = Object.keys(process.env).filter((name) => /^(TINKER|GIT)_|_GIT_$/.test(name)).sort();
appendFileSync("runs.log", JSON.stringify({ files, mutant, names }) + "\\n");
const plans = JSON.parse(readFileSync("plan.json", "utf8"));
let status = 0;
for (const file of files) {
  const plan = plans[file] ?? {};
  if (mutant !== undefined) {
    if ((plan.kills ?? []).some((part) => mutant.includes(part))) status = 1;
    continue;
  }
  if (trace && plan.trace) writeFileSync(trace, plan.trace.join("\\n") + "\\n");
  if (plan.out) process.stdout.write(plan.out);
  if (plan.err) process.stderr.write(plan.err);
  status ||= plan.status ?? 0;
}
process.exitCode = status;
`;

/** An op with two answers, two cells and one call, and an op that can also refuse. */
const work = `import { data, operation, rpc, transport } from "@tinkered/core";
import { z } from "zod";
export const api = rpc({ echo: { input: z.number(), output: z.object({ kind: z.literal("echoed") }) } });
export const log = data<string[]>({ label: "log", initial: [] });
export const total = data({ label: "total", initial: 0 });
export const note = operation({ label: "note", input: z.string(), run: () => ({ kind: "noted" as const }) });
export const work = operation({
  label: "work",
  input: z.string(),
  depends: { log: log.controller, total: total.controller, note },
  run: async ({ log, total, note }, { input }) => {
    if (!input) return { kind: "idle" as const };
    await note.run({ input });
    log.set([input]);
    total.update((sum) => sum + 1);
    return { kind: "done" as const, input };
  },
});
export const guard = operation({
  label: "guard",
  input: transport.hook.start,
  run: (_, { input }) => {
    if (input.input === 0) return input.refuse({});
    return input.input === 1 ? { kind: "open" as const, at: 1 } : { kind: "shut" as const };
  },
});
`;

/** An app with these plans, one for each test file. */
function appOf(plans: Record<string, Plan>, files: Record<string, string> = {}) {
  const folder = mkdtempSync(join(tmpdir(), "tinker-pins-runs-"));
  folders.push(folder);

  mkdirSync(join(folder, "node_modules"));
  for (const name of readdirSync(at("node_modules"))) {
    symlinkSync(at(`node_modules/${name}`), join(folder, "node_modules", name));
  }

  const all = {
    "package.json": JSON.stringify({ name: "app", private: true, type: "module" }),
    "tinker.json": JSON.stringify({ tests: "node runner.mjs" }),
    ".gitignore": "node_modules\nruns.log\nplan.json\n",
    "tsconfig.json": JSON.stringify({ extends: at("base/tsconfig.json"), include: ["src"] }),
    "runner.mjs": runner,
    "plan.json": JSON.stringify(plans),
    "src/work.ts": work,
    ...Object.fromEntries(Object.keys(plans).map((path) => [path, ""])),
    ...files,
  };

  for (const [path, text] of Object.entries(all)) {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), text);
  }
  return folder;
}

/** Each call of the test command, in order; none when it never ran. */
function runsIn(folder: string): Run[] {
  const path = join(folder, "runs.log");
  if (!existsSync(path)) return [];
  const lines = readFileSync(path, "utf8").trimEnd().split("\n");
  return lines.map((line) => JSON.parse(line));
}

/** The live mutants of an app, each as its op, its kind and its fact. */
function liveIn(folder: string, ...flags: string[]) {
  const { live }: { live: { fault: { op: string; kind: string }; fact: string }[] } = JSON.parse(
    main(["pins", folder, "--json", ...flags], "/").out,
  );
  return live.map(({ fault, fact }) => `${fault.op} ${fault.kind} ${fact}`);
}

const done = [
  "exit\twork\tdone",
  "write\twork\tlog",
  "write\twork\ttotal",
  "call\twork\tnote",
  'sample\twork\tdone\t{"kind":"done","input":"a"}',
];

test("each fact a test reached gets its fault, and the first sample of an answer is its value", () => {
  const folder = appOf({
    "tests/a.test.ts": { trace: done },
    "tests/b.test.ts": {
      trace: [
        "exit\twork\tidle",
        "exit\twork\tdone",
        'sample\twork\tdone\t{"kind":"done","input":"b"}',
        'sample\twork\tidle\t{"kind":"idle"}',
      ],
    },
  });

  const both = ["tests/a.test.ts", "tests/b.test.ts"];
  const at = { path: "src/work.ts", line: 7 };
  expect(JSON.parse(main(["pins", folder, "--json"], "/").out)).toEqual({
    kind: "ran",
    mutants: 6,
    files: 2,
    untraced: [],
    live: [
      {
        ...at,
        fault: { kind: "swap", op: "work", from: "done", to: "idle", value: { kind: "idle" } },
        fact: "done->idle",
        reachedBy: both,
      },
      {
        ...at,
        fault: {
          kind: "swap",
          op: "work",
          from: "idle",
          to: "done",
          value: { kind: "done", input: "a" },
        },
        fact: "idle->done",
        reachedBy: ["tests/b.test.ts"],
      },
      { ...at, fault: { kind: "empty", op: "work", from: "done" }, fact: "done", reachedBy: both },
      {
        ...at,
        fault: { kind: "drop", op: "work", cell: "log" },
        fact: "log",
        reachedBy: ["tests/a.test.ts"],
      },
      {
        ...at,
        fault: { kind: "drop", op: "work", cell: "total" },
        fact: "total",
        reachedBy: ["tests/a.test.ts"],
      },
      {
        ...at,
        fault: { kind: "fail", op: "work", callee: "note" },
        fact: "note",
        reachedBy: ["tests/a.test.ts"],
      },
    ],
  });
});

test("only the files that reached a fact run with its fault in, and a failed run kills it", () => {
  const folder = appOf({
    "tests/a.test.ts": { trace: done, kills: ['"kind":"drop"', '"kind":"fail"'] },
    "tests/b.test.ts": { trace: ["exit\twork\tdone"] },
  });

  expect(liveIn(folder)).toEqual(["work empty done"]);
  const both = ["tests/a.test.ts", "tests/b.test.ts"];
  expect(runsIn(folder).map(({ files }) => files)).toEqual([
    ["tests/a.test.ts"],
    ["tests/b.test.ts"],
    both,
    ["tests/a.test.ts"],
    ["tests/a.test.ts"],
    ["tests/a.test.ts"],
  ]);
});

test("a cell no test wrote gets no drop, and an answer with no sample is no swap's value", () => {
  const folder = appOf({
    "tests/a.test.ts": { trace: ["exit\twork\tdone", "write\twork\tlog"] },
  });

  expect(liveIn(folder)).toEqual(["work drop log"]);
});

test("a sample with no JSON is null: a swap to it answers null", () => {
  const folder = appOf({
    "tests/a.test.ts": { trace: ["exit\twork\tidle", "sample\twork\tdone"] },
  });

  expect(liveIn(folder)).toEqual(["work swap idle->done"]);
  expect(JSON.parse(runsIn(folder).at(-1)?.mutant ?? "{}")).toMatchObject({ value: null });
});

test("a refusal gets no fault, with a sample or with none, and neither does an answer not reached", () => {
  const folder = appOf({
    "tests/a.test.ts": {
      trace: [
        "exit\tguard\topen",
        "exit\tguard\trefused",
        'sample\tguard\topen\t{"kind":"open","at":1}',
        'sample\tguard\trefused\t{"kind":"refused","why":"zero"}',
        'sample\tguard\tshut\t{"kind":"shut","why":"late"}',
      ],
    },
  });

  expect(liveIn(folder)).toEqual(["guard swap open->shut", "guard empty open"]);
});

test("a test file with a path of more than plain signs is one word of the command", () => {
  const files = ["my tests/it's $HOME.test.ts", "tests/$HOME.test.ts", "~x/a.test.mjs"];
  const folder = appOf(Object.fromEntries(files.map((file) => [file, { trace: done }])));

  liveIn(folder);

  expect(runsIn(folder).map((run) => run.files)).toContainEqual(files);
});

test("a test file ends in `.test.` and ts, tsx, mts or mjs, outside each node_modules", () => {
  const own = ["node_modules_old/a.test.ts", "old_node_modules/a.test.mts", "src/a.test.tsx"];
  const folder = appOf(Object.fromEntries(own.map((file) => [file, { trace: done }])), {
    "node_modules/kit/a.test.ts": "",
    "src/node_modules/kit/a.test.ts": "",
    "src/b.test.ts.snap": "",
    "src/c.test.js": "",
  });

  main(["pins", folder], "/");

  expect(runsIn(folder).flatMap(({ files, mutant }) => (mutant ? [] : files))).toEqual(own);
});

test("a test run gets the caller's env, less the check's own values and git's", () => {
  const folder = appOf({ "tests/a.test.ts": { trace: ["exit\twork\tdone", ...done] } });
  for (const name of ["EXITS", "EFFECTS", "TRACE", "MUTANT"]) vi.stubEnv(`TINKER_${name}`, "own");
  vi.stubEnv("GIT_DIR", "/nowhere");
  vi.stubEnv("MY_GIT_", "kept");

  main(["pins", folder], "/");

  const [trace, ...mutants] = runsIn(folder).map(({ names }) => names);
  expect(trace).toEqual(["MY_GIT_", "TINKER_TRACE"]);
  expect(mutants).toHaveLength(4);
  for (const names of mutants) expect(names).toEqual(["MY_GIT_", "TINKER_MUTANT"]);
});

test("a file that fails with no fault in stops the run, with all that it printed", () => {
  const folder = appOf({
    "tests/a.test.ts": { trace: done },
    "tests/b.test.ts": { out: "one is not two\n", err: "1 failed\n", status: 1 },
    "tests/c.test.ts": { trace: done },
  });

  expect(main(["pins", folder, "--json"], "/")).toEqual({
    code: 1,
    out: `${JSON.stringify({ kind: "red", file: "tests/b.test.ts", output: "one is not two\n1 failed\n" })}\n`,
    err: "",
  });
  expect(runsIn(folder)).toHaveLength(2);
});

test("a red run's text keeps the last 40 lines of what the file printed", () => {
  const printed = Array.from({ length: 50 }, (_, index) => `line ${index}`);
  const folder = appOf({ "tests/a.test.ts": { out: printed.join("\n"), status: 1 } });

  expect(main(["pins", folder], "/")).toEqual({
    code: 1,
    out: [
      ...printed.slice(10),
      "",
      "tinker pins: tests/a.test.ts fails with no mutant in.",
      "Next: make it pass, then run `tinker pins` again.",
      "",
    ].join("\n"),
    err: "",
  });
});

test("the text names each file that reached a live mutant, and each file it could not trace", () => {
  const folder = appOf({
    "tests/a.test.ts": { trace: ["write\twork\tlog"] },
    "tests/b.test.ts": { trace: ["write\twork\tlog"] },
    "tests/c.test.ts": { trace: [""] },
    "tests/d.test.ts": {},
  });

  expect(main(["pins", folder], "/")).toEqual({
    code: 0,
    out: [
      "src/work.ts:7 work drop log lives",
      "  reached by: tests/a.test.ts, tests/b.test.ts",
      "  not traced: tests/c.test.ts, tests/d.test.ts",
      "pins: 1 mutant, 1 live, 4 test files, 2 not traced",
      "",
    ].join("\n"),
    err: "",
  });
});

/** `git` in the app's folder, away from a hook's `GIT_DIR`. */
function commit(folder: string) {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !name.startsWith("GIT_")),
  );
  const git = (...args: string[]) => execFileSync("git", args, { cwd: folder, env });
  git("init", "-q");
  git("add", "-A");
  git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "app");
}

/** Every op's one fact, so a live line says that its op was chosen. */
const reached = [
  "exit\tnote\tnoted",
  'sample\tnote\tnoted\t{"kind":"noted","why":"a"}',
  "write\twork\tlog",
  "exit\tguard\topen",
  'sample\tguard\topen\t{"kind":"open","at":1}',
];

const ops = { note: "note empty noted", work: "work drop log", guard: "guard empty open" };

/** Lines of `src/work.ts`, by the text they hold. */
const lineOf = (text: string) => work.split("\n").findIndex((line) => line.includes(text));

/** `src/work.ts` with these lines in place of `count` lines from the line that holds `text`. */
const edited = (text: string, count: number, ...lines: string[]) =>
  work
    .split("\n")
    .toSpliced(lineOf(text), count, ...lines)
    .join("\n");

const edits: [name: string, code: string, chosen: string[]][] = [
  [
    "a line above an op",
    edited("export const total", 1, `export const total = data({ label: "total", initial: 1 });`),
    [],
  ],
  [
    "a line above an op that reads as a hunk's head",
    edited("import { z }", 1, `import { z } from "zod"; //`, `// @@ -1 +8 @@`),
    [],
  ],
  [
    "an op's first line",
    edited("export const work", 1, `export const work = operation( {`),
    [ops.work],
  ],
  [
    "an op's last line",
    work.replace("  },\n});\nexport const guard", "  },\n} );\nexport const guard"),
    [ops.work],
  ],
  [
    "twelve lines more in an op",
    edited("await note.run", 0, ...Array.from({ length: 12 }, () => "    //")),
    [ops.work],
  ],
  [
    "a line deleted above an op: the lines on each side of it",
    edited("export const total", 1),
    [ops.note],
  ],
  [
    "two places",
    edited(
      "return input.input",
      1,
      "    return input.input === 2 ? { kind: 'open' as const, at: 1 } : { kind: 'shut' as const };",
    ).replace("await note", "await  note"),
    [ops.guard, ops.work],
  ],
];

for (const [name, code, chosen] of edits) {
  test(`--since keeps the ops with a changed line: ${name}`, () => {
    const folder = appOf({ "tests/a.test.ts": { trace: reached } });
    commit(folder);
    writeFileSync(join(folder, "src/work.ts"), code);

    expect(liveIn(folder, "--since", "HEAD")).toEqual(chosen);
  });
}

test("with no op changed since the ref, no test runs", () => {
  const folder = appOf({ "tests/a.test.ts": { trace: reached } });
  commit(folder);

  expect(main(["pins", folder, "--since", "HEAD", "--json"], "/")).toEqual({
    code: 0,
    out: `${JSON.stringify({ kind: "ran", mutants: 0, files: 1, untraced: [], live: [] })}\n`,
    err: "",
  });
  expect(runsIn(folder)).toEqual([]);
});

test("a ref that is no commit stops the run with git's words; so does a machine with no git", () => {
  const folder = appOf({ "tests/a.test.ts": { trace: reached } });
  commit(folder);

  const wrong = main(["pins", folder, "--since", "nowhere"], "/");
  expect(wrong).toMatchObject({ code: 2, out: "" });
  expect(wrong.err).toMatch(/^tinker pins: git diff failed:\nfatal: .*nowhere/);

  vi.stubEnv("PATH", "");
  expect(main(["pins", folder, "--since", "HEAD"], "/")).toEqual({
    code: 2,
    out: "",
    err: "tinker pins: git diff failed:\n",
  });
});

test("pins needs the app's folder and a `tinker.json` it can read", () => {
  expect(main(["pins", "/nowhere"], "/")).toEqual({
    code: 2,
    out: "",
    err: "tinker pins: no folder at /nowhere\n",
  });

  const folder = appOf({}, { "tinker.json": "[]" });
  expect(main(["pins", folder], "/")).toEqual({
    code: 2,
    out: "",
    err: "tinker.json: the file is not an object\n",
  });
});
