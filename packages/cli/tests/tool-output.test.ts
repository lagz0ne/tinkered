import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { afterAll, expect, test } from "vitest";

import { main } from "@/index";

const folders: string[] = [];

afterAll(() => {
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});

type Said = { status?: number; lines: string[] };

/** What the app's tools print: `tsc`, `vp lint --print-config`, `vp lint --format json`, a stage. */
type Tools = { tsc?: Said; config?: Said; report?: Said; stage?: Said };

/** A program that prints these lines and ends with this status. */
const says = ({ status = 0, lines }: Said) =>
  `process.stdout.write(${JSON.stringify(lines.join("\n"))}, () => process.exit(${status}));`;

const program = (body: string) => `#!/usr/bin/env node\n${body}\n`;

/** Every gate at error, and `typeAware`: a config with nothing to skip. */
const gated = [
  JSON.stringify(
    {
      options: { typeAware: true },
      rules: {
        "typescript/switch-exhaustiveness-check": ["deny", {}],
        "typescript/consistent-type-assertions": ["error", {}],
        "typescript/no-non-null-assertion": "error",
        "typescript/no-explicit-any": "deny",
      },
    },
    null,
    2,
  ),
];

const clean = ['{ "diagnostics": [] }'];

/** An app whose tools print what the test says, so each line of theirs is known. */
function appOf(tools: Tools, files: Record<string, string> = {}) {
  const folder = mkdtempSync(join(tmpdir(), "tinker-tool-output-"));
  folders.push(folder);
  const { tsc, config, report, stage } = {
    tsc: { lines: [] },
    config: { lines: gated },
    report: { lines: clean },
    ...tools,
  };
  const bin = {
    tsc: says(tsc),
    vp: `if (process.argv.includes("--print-config")) ${says(config)} else ${says(report)}`,
    ...(stage ? { "my-stage": says(stage) } : {}),
  };
  const all = {
    "package.json": JSON.stringify({ name: "app", private: true, type: "module" }),
    "tinker.json": JSON.stringify({ types: "tsc", ...(stage ? { stages: ["my-stage"] } : {}) }),
    "tsconfig.json": JSON.stringify({ include: ["src"] }),
    "vite.config.js": "export default {};",
    "tinker.graph": "# tinker.graph 7\noutside . files{1} lines{1}\n",
    "src/a.ts": "export const one = 1;\n",
    ...files,
    ...Object.fromEntries(
      Object.entries(bin).map(([name, body]) => [`node_modules/.bin/${name}`, program(body)]),
    ),
  };

  for (const [path, text] of Object.entries(all)) {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), text);
    if (path.startsWith("node_modules/.bin/")) chmodSync(join(folder, path), 0o755);
  }
  return folder;
}

/** The findings of a check, each on its line, without the hints under them. */
const findings = (out: string) => out.split("\n").filter((line) => /^\S+:\d+ /.test(line));

const check = (tools: Tools, files?: Record<string, string>) =>
  main(["check", appOf(tools, files)], "/");

/** A lint report with these diagnostics, each an error unless it says else. */
const report = (...diagnostics: object[]): Said => ({
  status: 1,
  lines: [
    JSON.stringify({ diagnostics: diagnostics.map((item) => ({ severity: "error", ...item })) }),
  ],
});

test("each error line of tsc is a finding; a project error lands on the tsconfig", () => {
  const { code, out } = check({
    tsc: {
      status: 2,
      lines: [
        "src\\deep\\a.ts(12,34): error TS2322: Not this type.\r",
        "  a line of detail, src/a.ts(1,1), and no more",
        "error TS5023: Unknown option.",
        "note: error TS1: said by another tool",
      ],
    },
  });

  expect(code).toBe(1);
  expect(findings(out)).toEqual([
    "src/deep/a.ts:12 TS2322 Not this type.",
    "tsconfig.json:1 TS5023 Unknown option.",
  ]);
});

test("a diagnostic with fields missing or of another type is still a finding", () => {
  const { out } = check({
    report: report(
      {},
      { code: 1, message: 2, filename: 3, help: 4 },
      { severity: "warning", code: "eslint(curly)", filename: "src/a.ts" },
      { code: "a(b) more", filename: "src/a.ts", message: "m" },
    ),
  });

  expect(findings(out)).toEqual([
    ".:1 lint/unknown a lint error",
    ".:1 lint/unknown a lint error",
    "src/a.ts:1 a(b) more m",
  ]);
});

test("a finding is on the line of its span; a span that is not whole counts for none", () => {
  const at = (rule: string, span: unknown) => ({
    code: `a(${rule})`,
    filename: "src/a.ts",
    message: "m",
    labels: [{ span }],
  });
  const { out } = check({
    report: report(
      at("whole", { offset: 0, length: 1, line: 7 }),
      at("offset", { offset: "0", length: 1, line: 7 }),
      at("length", { offset: 0, length: "1", line: 7 }),
      at("line", { offset: 0, length: 1, line: "7" }),
      at("none", null),
    ),
  });

  expect(findings(out)).toEqual([
    "src/a.ts:1 a/length m",
    "src/a.ts:1 a/line m",
    "src/a.ts:1 a/none m",
    "src/a.ts:1 a/offset m",
    "src/a.ts:7 a/whole m",
  ]);
});

test("a cast finding shows the code on one line, cut at 48 characters", () => {
  const long = "x".repeat(48);
  const text = `  value\n    as   Answer ;${long};${long}y`;
  const cast = (offset: number, length: number) => ({
    code: "typescript(no-explicit-any)",
    filename: "src/a.ts",
    message: "m",
    labels: [{ span: { offset, length, line: 1 } }],
  });
  const start = text.indexOf(";");
  const { out } = check(
    {
      report: report(cast(0, start), cast(start + 1, 48), cast(start + 50, 49)),
    },
    { "src/a.ts": text },
  );

  expect(findings(out)).toEqual([
    "src/a.ts:1 tinker/cast `value as Answer` hides the type",
    `src/a.ts:1 tinker/cast \`${long}\` hides the type`,
    `src/a.ts:1 tinker/cast \`${"x".repeat(47)}…\` hides the type`,
  ]);
});

test.each<[string, Said]>([
  ["no report", { lines: ["lint is broken"] }],
  ["a report with no list", { lines: ['{ "diagnostics": {} }'] }],
  ["a report that is no object", { lines: ["7"] }],
  ["a failure with no error in the report", { status: 1, lines: clean }],
])("lint with %s stops the run, with what lint said", (_name, report) => {
  const { code, err } = check({ report });

  expect(code).toBe(2);
  expect(err).toContain("vp lint");
  expect(err).toContain(report.lines[0]);
});

test("a report after other lines, on many lines, is read", () => {
  const { code, out } = check({
    report: { lines: ["Loaded { a } config", '{\n   "diagnostics": []\n}'] },
    config: { lines: ["Loaded config: {", ...gated].map((line) => line.replace("{\n", "{ \n")) },
  });

  expect(out).toContain("tinker check: OK");
  expect(out).not.toContain("gates not at error");
  expect(code).toBe(0);
});

test("a gate below error, and no typeAware, are named", () => {
  const rules = {
    "typescript/switch-exhaustiveness-check": ["warn", {}],
    "typescript/consistent-type-assertions": "error",
    "typescript/no-non-null-assertion": "off",
  };
  const overrides = [{ rules: { "typescript/no-explicit-any": "deny" } }, null];
  const config = { rules, overrides, options: { typeAware: "yes" } };
  const { out } = check({ config: { lines: [JSON.stringify(config, null, 2)] } });

  expect(out).toContain(
    "gates not at error in the lint config (options.typeAware, typescript/switch-exhaustiveness-check, typescript/no-non-null-assertion)",
  );
});

test("a comment that turns a gate off is a finding; one that names another rule is not", () => {
  const comments = [
    "// eslint-disable-next-line @typescript-eslint/no-explicit-any",
    "/* oxlint-disable curly, no-non-null-assertion -- a reason, no-explicit-any */",
    "// eslint-disable-line curly",
    "// see eslint-disable-next-line no-explicit-any",
    "// eslint-disabled no-explicit-any",
    'const text = "// eslint-disable no-explicit-any";',
    "/* eslint-disable */",
  ];
  const { out } = check({}, { "src/a.ts": `${comments.join("\n")}\nexport const one = text;\n` });

  const by = (gate: string) => `tinker/gap a \`lint-disable\` comment turns off ${gate}`;
  expect(findings(out)).toEqual([
    `src/a.ts:1 ${by("the gate no-explicit-any")}`,
    `src/a.ts:2 ${by("the gate no-non-null-assertion")}`,
    `src/a.ts:7 ${by("every gate")}`,
  ]);
});

test("a stage's findings are its lines with a path, a line and a rule of its own", () => {
  const { code, out } = check({
    stage: {
      status: 1,
      lines: [
        "src/a.ts:12 my/rule what is there\r",
        "see src/a.ts:3 my/rule in a sentence",
        "src/a.ts:4 tinker/cast an id of ours",
        "src/a.ts:5 no-plugin an id with no plugin",
      ],
    },
  });

  expect(code).toBe(1);
  expect(findings(out)).toEqual(["src/a.ts:12 my/rule what is there"]);
});

const said = Array.from({ length: 60 }, (_, index) => `line ${index}\n`);

/** An app whose tests fail, and say 60 lines. */
const redTests = {
  "tinker.json": JSON.stringify({ types: "tsc", tests: "cat said.txt; exit 1" }),
  "said.txt": said.join(""),
};

test("a red test run prints its last 40 lines, and names a file with all of them (#150)", () => {
  const { code, out } = check({}, redTests);

  const [, end, log = ""] =
    /^([\s\S]*)\n\nran: [\s\S]*\nthe last 40 lines; .*: (\S+)\n/.exec(out) ?? [];
  expect(code).toBe(1);
  expect(`${end}\n`).toBe(said.slice(20).join(""));
  expect(log).toMatch(/\/node_modules\/\.cache\/tinker\/tests-[^/]+\.log$/);
  expect(readFileSync(log, "utf8")).toBe(said.join(""));
});

test("a red test run with no place for its file prints the last lines alone", () => {
  const { out } = check({}, { ...redTests, "node_modules/.cache": "" });

  expect(out).toBe(
    [
      ...said.slice(20),
      "\n",
      "ran: tsc, lint, rules (1 files), graph (0 operations, 0 views), tests (failed)\n",
      "skipped: exits, effects\n",
      "tinker check: tests failed.\n",
      "Next: make the tests pass, then run `tinker check` again.\n",
    ].join(""),
  );
});
