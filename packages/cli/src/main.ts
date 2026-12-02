import { existsSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";

import { IntentCoreError } from "@tanstack/intent/core";

import { budgetStage } from "./budget";
import { readApp } from "./check";
import type { Check } from "./check";
import { effectFindings, effectLines, effectsFile, effectsFileText } from "./effects";
import { isError } from "./errors";
import { unread, unreadWhat } from "./exits";
import { applyGaps } from "./gaps";
import { graphFile, graphFileText, graphFindings, graphOf, graphText } from "./graph";
import type { Graph } from "./graph";
import { ruleFindings } from "./graph-rules";
import { latestUrl, startNotice, withNotice } from "./notice";
import type { Notice } from "./notice";
import { readPins } from "./pins";
import type { Pins } from "./pins";
import { rules } from "./rules";
import { fixOf, listSkills, loadSkill, sectionsOf } from "./skills";
import type { Skills } from "./skills";
import { runStage, runTests, runTools } from "./tools";
import type { Tools } from "./tools";
import type { Typed } from "./typed";
import { withTypes } from "./typed";
import { upgradeFrom, upgradeTo } from "./upgrade";
import { cliVersion } from "./version";

export declare namespace Main {
  /**
   * What the command would print and exit with. Nothing is printed here. `latest` is the
   * notice's fetch of npm's latest version, when one is running: the bin drops it at its end.
   */
  type Result = { code: number; out: string; err: string; latest?: Notice.Fetch };
  /**
   * What a run knows of its own process. `version` is the CLI's own (its `package.json`).
   * `env` names `CI`, `NO_UPDATE_NOTIFIER` and the cache folder of the notice, and the
   * `PATH` of the tools `tinker upgrade` starts. `registry` answers npm's latest version of
   * the CLI. `now` is ms since the epoch: the age of the notice's cache.
   */
  type Self = {
    version: string;
    env: Readonly<Record<string, string | undefined>>;
    registry: string;
    now: number;
  };
  /** A finding as it prints: the skill's `Right:` lines, or the tool's own hint. */
  type Finding = Omit<Tools.Found, "help"> & { fix: string[]; skill?: string };
  /**
   * The answer of `tinker check`. `ok` is the only answer that means done: every stage ran
   * and is clean. `failed` names the first stage that failed, its first findings, and how many
   * it has in all: one of Tinker's own (`Tools.Stage`), or a stage from outside by its
   * command's name (ADR 0179). `incomplete` is clean, but a tool did not run for want of its config. `red`
   * is the app's tests failing: `output` is the end of what they said. `stopped` is clean up to the
   * budget, and `--no-tests` skipped the stages after it (#104): exit 0, but no OK.
   */
  type Report =
    | { kind: "ok"; ran: string[]; gaps: Check.Gap[] }
    | { kind: "stopped"; ran: string[]; skipped: string[]; gaps: Check.Gap[] }
    | { kind: "incomplete"; ran: string[]; skipped: string[]; gaps: Check.Gap[] }
    | { kind: "red"; output: string; gaps: Check.Gap[] }
    | {
        kind: "failed";
        stage: string;
        total: number;
        findings: Finding[];
        gaps: Check.Gap[];
      };
}

/** A writer fixes a few findings at a time: more than this is noise. */
const shown = 5;

/** The end of a red test run: where a test runner names what failed. */
const lines = 40;

function tail(output: string) {
  return output.trimEnd().split("\n").slice(-lines).join("\n");
}

const usage = `usage:
  tinker check [root] [--json] [--write] [--no-tests]
  tinker graph [root] [--write]
  tinker pins [root] [--since <ref>] [--json]
  tinker skill list
  tinker skill load <skill>
  tinker upgrade [root] [--from <version>]

check runs the app's types (tsc, or the tsrs that "types" in tinker.json names, the kind
gate, the cast gate), then its rules (Tinker's rules and the app's other lint), then its
graph (the code's graph must match tinker.graph, and keep each graph rule in tinker.json),
then its budget (the start code of cmds/index.html, and of each entry "budgets" in
tinker.json lists, must fit its limit), then its tests when tinker.json names their command:
each exit an operation declares must be reached by a test, and the cells each exit wrote in
the tests must match tinker.effects. Then it starts each command that "stages" in
tinker.json names, from node_modules/.bin: a stage from outside prints its own findings.
Only the first stage that fails prints. Each finding prints its fix.
"tinker check: OK" and exit 0 is the only sign that the work is done.
--write runs the same stages, but writes tinker.graph and tinker.effects in place of
comparing them, for the app to commit. It writes tinker.effects only when the tests pass.
--no-tests stops after the budget: it skips the tests, their exits and each stage from
outside. It exits 0 when the stages it ran are clean, but it never prints OK.

graph prints the app's graph: one line per operation, with its exits and what its run reads,
writes and calls. The lines are facts; the reader judges them. --write writes them to
tinker.graph, for the app to commit.

pins puts one fault at a time at each fact of the graph a test reaches: an op answers another
exit, or an emptied answer, or loses a write, or a call it makes throws. It runs only the test
files that reach the fact, and prints each mutant they let live. --since <ref> keeps only the
ops whose lines changed since ref. A live mutant is a fact, never a failure: either dead API
or a missing check, and the reader judges. Exit 1 only when it cannot run.

upgrade moves the app to npm's latest Tinker: it writes that version into each @tinkered/*
key of package.json, runs the install of the package manager its lockfile names, then starts
the new CLI as upgrade --from this version. --from <version> runs each codemod past that
version, up to this CLI's own, in version order: it rewrites the app's code for the API each
version changed. Both refuse a git tree with changes under the root (package.json and the
lockfiles aside), so the diff is only the upgrade. Neither commits. Then run
\`tinker check --write\` and read the diff.

check, graph and pins print two lines above their last block when npm has a newer CLI. They
read a cache that a fetch, at most once a day, writes. CI, NO_UPDATE_NOTIFIER or --json turn
it off.
`;

/** One line per gaps row: marked lines over the row's count, as `G3 5/5`. */
function gapLine(gaps: readonly Check.Gap[]) {
  const rows = gaps.map(
    ({ gap, marked, lines, open }) => `${gap} ${marked}/${lines}${open ? "" : " closed"}`,
  );
  return rows.length ? `gaps: ${rows.join(", ")}\n` : "";
}

function fixed({ help, ...found }: Tools.Found, sections: readonly Skills.Section[]): Main.Finding {
  const fix = fixOf(sections, found.rule, found.what);
  if (fix) return { ...found, fix: fix.right, skill: fix.skill };
  if (rules.includes(found.rule)) {
    return { ...found, fix: ["No skill you have teaches this rule: run `tinker skill list`."] };
  }
  return { ...found, fix: help ? [`help: ${help}`] : [] };
}

function failed(
  root: string,
  stage: string,
  found: readonly Tools.Found[],
  gaps: Check.Gap[],
): Main.Report {
  const first = [...found]
    .sort((a, b) => a.path.localeCompare(b.path) || a.line - b.line || a.rule.localeCompare(b.rule))
    .slice(0, shown);
  const sections = first.some(({ rule }) => rule.includes("/")) ? sectionsOf(root) : [];

  const findings = first.map((item) => fixed(item, sections));
  return { kind: "failed", stage, total: found.length, findings, gaps };
}

/**
 * Report the stages in order: the rules stage prints only when the types stage is clean. Tinker's
 * own rules read the config, so they run first: a bad config stops the run before the tools.
 * The gap rule allows a marked Tinker finding of either stage, never a `tsc` or other lint
 * error; its own findings are rules. The graph stage runs no app code, so it comes before the
 * tests (ADR 0161); no gap allows a graph finding.
 */
function stages(app: Typed.App, write: boolean, quick: boolean): Main.Report {
  const { root } = app;
  const { sources, found, doc, tests, graphRules, outside, budgets = {}, typesTool } = readApp(app);
  const tools = runTools(app, sources, typesTool);
  const all = [...tools.types, ...found, ...tools.rules];
  const isOwn = ({ rule }: Tools.Found) => rule.startsWith("tinker/");
  const own = all.filter(isOwn);
  const { findings: allowed, gaps } = doc
    ? applyGaps(own, sources, doc)
    : { findings: own, gaps: [] };
  const findings = [...allowed, ...all.filter((item) => !isOwn(item))];

  const typed = new Set<Tools.Found>(tools.types);
  const types = findings.filter((item) => typed.has(item));
  if (types.length) return failed(root, "types", types, []);

  const broken = findings.filter((item) => !typed.has(item));
  if (broken.length) return failed(root, "rules", broken, gaps);

  const ran = [...tools.ran, `rules (${sources.length} files)`];
  const clean = afterRules(app, write, {
    ran,
    skipped: tools.skipped,
    gaps,
    graphRules,
    budgets,
    ...(quick ? {} : tests ? { tests } : {}),
  });
  return quick ? stoppedAt(clean, tests, outside) : afterOwn(root, clean, outside);
}

/**
 * `--no-tests` (#104): a run clean up to the budget stops there. It names the tests and each
 * stage from outside as skipped, so it is no OK. With none to skip, it ran all: `ok`.
 */
function stoppedAt(report: Main.Report, tests?: string, outside: readonly string[] = []) {
  const skipped = [...(tests ? ["tests", "exits"] : []), ...outside];
  return report.kind === "ok" && skipped.length
    ? { ...report, kind: "stopped" as const, skipped }
    : report;
}

/**
 * The stages from outside (ADR 0179), in the order `tinker.json` lists them. They run only
 * once each of Tinker's own stages ran and is clean, so the `tinker.graph` they read is the
 * code's graph. The first that gives a finding fails the check by its name.
 */
function afterOwn(root: string, report: Main.Report, names: readonly string[] = []): Main.Report {
  if (report.kind !== "ok") return report;
  const ran = [...report.ran];

  for (const name of names) {
    const found = runStage(root, name);
    if (found.length) return failed(root, name, found, report.gaps);
    ran.push(name);
  }
  return { ...report, ran };
}

/** A count and its noun: `1 rule`, `2 rules`, `0 views`. */
const counted = (count: number, noun: string) => `${count} ${noun}${count === 1 ? "" : "s"}`;

/** The lines of the graph, by kind: `2 operations, 3 views`. */
const linesCount = ({ ops, views, hooks, marks }: Graph.Of) => {
  const hooked = hooks.length ? `, ${counted(hooks.length, "hook")}` : "";
  const marked = marks.length ? `, ${counted(marks.length, "mark")}` : "";
  return `${counted(ops.length, "operation")}, ${counted(views.length, "view")}${hooked}${marked}`;
};

/** A stage that wrote its file in place of comparing it says so on the `ran:` line. */
const wrote = (write: boolean, file: string) => (write ? `, wrote ${file}` : "");

/** The graph stage on the `ran:` line: its lines, and its rules when the app has any. */
function graphRan(graph: Graph.Of, graphRules: number, write: boolean) {
  const tested = graphRules ? `, ${counted(graphRules, "rule")}` : "";
  return `graph (${linesCount(graph)}${tested}${wrote(write, graphFile)})`;
}

/**
 * The stage after the exits: the cells each exit wrote in the tests, against `tinker.effects`
 * (ADR 0175). `--write` wrote the file before the exits were read, so it compares nothing.
 * `ran` names it only when a run wrote a line.
 */
function afterExits(root: string, write: boolean, lines: string[], ops: Graph.Line[]) {
  const drift = write ? [] : effectFindings(root, lines, ops);
  const named = lines.length
    ? [`effects (${counted(lines.length, "line")}${wrote(write, effectsFile)})`]
    : [];
  return { drift, named };
}

/**
 * The stages after clean rules: the graph, the budget, then the tests, their exits and their
 * effects. The graph stage compares the code's graph with `tinker.graph`, and tests it against
 * the app's graph rules (ADR 0167). The budget builds each entry and holds its start code to
 * its limit (ADR 0183); `--no-tests` still runs it. `ran` names the graph only when it has a line: an app with no
 * line needs no `tinker.graph`. Code outside `src/` gives a line (ADR 0186). `write` writes `tinker.graph` in place of the compare, and
 * `tinker.effects` once the tests pass (ADR 0175 point 14).
 */
function afterRules(
  app: Typed.App,
  write: boolean,
  {
    ran,
    skipped,
    gaps,
    graphRules,
    budgets,
    tests,
  }: {
    ran: string[];
    skipped: string[];
    gaps: Check.Gap[];
    graphRules: readonly Check.GraphRule[];
    budgets: Readonly<Record<string, Check.Budget>>;
    tests?: string;
  },
): Main.Report {
  const { root } = app;
  const graph = graphOf(app);
  const changed = graphStage(root, write, graph, graphRules);
  if (changed.length) return failed(root, "graph", changed, gaps);

  const { ops, views, hooks, marks, copies, outside } = graph;
  const lined = [ops, views, hooks, marks, copies, outside].flat().length;
  if (lined) ran.push(graphRan(graph, graphRules.length, write));

  const sized = budgetStage(root, budgets);
  if (sized.found.length) return failed(root, "budget", sized.found, gaps);
  ran.push(...sized.named);
  if (skipped.length) return { kind: "incomplete", ran, skipped, gaps };
  if (!tests) return { kind: "ok", ran, gaps };
  return afterGraph(root, write, graph, { ran, gaps, tests });
}

/**
 * The graph stage's findings: the code's graph against `tinker.graph`, the app's graph rules,
 * each watch outside a unit (#83), and each unit made from a spread of a unit (#91). `write` writes `tinker.graph` in place of the compare;
 * the rules still run.
 */
function graphStage(
  root: string,
  write: boolean,
  { ops, views, capsules, hooks, marks, copies, outside, found }: Graph.Of,
  graphRules: readonly Check.GraphRule[],
) {
  const rows = [...ops, ...views, ...capsules, ...hooks, ...marks, ...copies, ...outside];
  if (write) writeFileSync(join(root, graphFile), graphFileText(rows));
  const compared = write ? [] : graphFindings(root, rows);
  return [...compared, ...ruleFindings(ops, graphRules), ...found];
}

/**
 * The tests, their exits and their effects. `write` writes `tinker.effects` once the tests
 * pass, before the exits are read: a check that writes never compares the file.
 */
function afterGraph(
  root: string,
  write: boolean,
  graph: Graph.Of,
  { ran, gaps, tests }: { ran: string[]; gaps: Check.Gap[]; tests: string },
): Main.Report {
  const declared = graph.ops.flatMap(({ path, line, label, exits }) =>
    exits.map((exit) => ({ path, line, label, exit })),
  );
  const tested = runTests(root, tests, declared);
  if (tested.status !== 0) return { kind: "red", output: tail(tested.output), gaps };
  const lines = effectLines(tested.effects, graph);
  if (write) writeFileSync(join(root, effectsFile), effectsFileText(lines));
  const exits = [...tested.unreached, ...unread(tested.reads, declared)];
  if (exits.length) return failed(root, "exits", exits, gaps);

  const { drift, named } = afterExits(root, write, lines, graph.ops);
  if (drift.length) return failed(root, "effects", drift, gaps);
  return { kind: "ok", ran: [...ran, "tests", "exits", ...named], gaps };
}

/** A finding's lines: the finding, then its fix once per rule, then the skill to load. */
function block({ path, line, rule, what, fix, skill }: Main.Finding, first: boolean) {
  const head = `${path}:${line} ${rule} ${what}`;
  if (!first) return fix.length ? [head, "  fix: as above"] : [head];

  const more = skill ? [`more: tinker skill load ${skill}`] : [];
  return [head, ...[...fix, ...more].map((text) => `  ${text}`)];
}

/** Two findings print one fix once: the second points at the first. */
const sameFix = (a: readonly string[], b: readonly string[]) => a.join("\n") === b.join("\n");

/** What the exits stage asks for: a test that reaches each exit, or one that reads its answer. */
function exitsNext(findings: readonly Main.Finding[]) {
  const reads = findings.some(({ what }) => what.includes(unreadWhat));
  return reads
    ? "add a test, or read the answer in one, for each finding"
    : "add a test for each finding";
}

function failedText({ stage, total, findings, gaps }: Main.Report & { kind: "failed" }) {
  const blocks = findings.map((finding, index) =>
    block(finding, findings.findIndex(({ fix }) => sameFix(fix, finding.fix)) === index),
  );
  const count = total > findings.length ? `${total} findings, ${findings.length} shown` : "";

  const after = stage === "types" ? " The rules stage runs once types pass." : "";
  const next = stage === "exits" ? exitsNext(findings) : "fix each finding";
  return [
    gapLine(gaps) + blocks.map((lines) => lines.join("\n")).join("\n\n"),
    "",
    `tinker check: ${stage} failed${count ? `, ${count}` : ""}.`,
    `Next: ${next}, then run \`tinker check\` again.${after}`,
    "",
  ].join("\n");
}

function text(report: Main.Report) {
  const gaps = gapLine(report.gaps);
  switch (report.kind) {
    case "ok":
      return `${gaps}ran: ${report.ran.join(", ")}\ntinker check: OK\n`;
    case "incomplete":
      return [
        `${gaps}ran: ${report.ran.join(", ")}`,
        `skipped: ${report.skipped.join(", ")}`,
        "tinker check: not done. A check did not run, so this is no OK.",
        "Next: add the config the skipped line names, then run `tinker check` again.",
        "",
      ].join("\n");
    case "stopped":
      return [
        `${gaps}ran: ${report.ran.join(", ")}`,
        `skipped: ${report.skipped.join(", ")} (--no-tests)`,
        "tinker check: stopped before the tests (--no-tests). This is no OK.",
        "Next: run `tinker check` with no flag before you call the work done.",
        "",
      ].join("\n");
    case "red":
      return [
        report.output,
        "",
        "tinker check: tests failed.",
        "Next: make the tests pass, then run `tinker check` again.",
        "",
      ].join("\n");
    case "failed":
      return failedText(report);
  }
}

/** Exit 0 only for `ok`; a stage that did not run is a config the command cannot use. */
const codes: Readonly<Record<Main.Report["kind"], number>> = {
  ok: 0,
  stopped: 0,
  failed: 1,
  red: 1,
  incomplete: 2,
};

function checkCommand(root: string, json: boolean, write: boolean, quick: boolean): Main.Result {
  if (!existsSync(root)) return { code: 2, out: "", err: `tinker check: no folder at ${root}\n` };
  try {
    const report = withTypes(root, (app) => stages(app, write, quick));
    const out = json ? `${JSON.stringify(report)}\n` : text(report);
    return { code: codes[report.kind], out, err: "" };
  } catch (error) {
    if (isError(error, "BadConfig")) {
      const { path, reason } = error.payload;
      return { code: 2, out: "", err: `${path}: ${reason}\n` };
    }
    if (isError(error, "MissingTool")) {
      const { tool, reason } = error.payload;
      return { code: 2, out: "", err: `tinker check: no ${tool}: ${reason}\n` };
    }
    if (!isError(error, "ToolFailed")) throw error;
    const { tool, output } = error.payload;
    return { code: 2, out: "", err: `tinker check: ${tool} failed and named no file:\n${output}` };
  }
}

/** Print the app's graph, or write it to `tinker.graph` with `--write`. */
function graphCommand(root: string, write: boolean): Main.Result {
  if (!existsSync(root)) return { code: 2, out: "", err: `tinker graph: no folder at ${root}\n` };
  const graph = withTypes(root, graphOf);
  const rows = [
    ...graph.ops,
    ...graph.views,
    ...graph.capsules,
    ...graph.hooks,
    ...graph.marks,
    ...graph.copies,
    ...graph.outside,
  ];
  if (!write) return { code: 0, out: graphText(rows), err: "" };

  writeFileSync(join(root, graphFile), graphFileText(rows));
  return { code: 0, out: `wrote ${graphFile}: ${linesCount(graph)}\n`, err: "" };
}

/** The text of a pins report: one entry per live mutant, the files not traced, then the counts. */
function pinsText(report: Pins.Report) {
  switch (report.kind) {
    case "untested":
      return "tinker pins: tinker.json has no `tests` command, so no test can pin a fact.\n";
    case "red":
      return [
        tail(report.output),
        "",
        `tinker pins: ${report.file} fails with no mutant in.`,
        "Next: make it pass, then run `tinker pins` again.",
        "",
      ].join("\n");
    case "ran": {
      const entries = report.live.flatMap(({ path, line, fault, fact, reachedBy }) => [
        `${path}:${line} ${fault.op} ${fault.kind} ${fact} lives`,
        `  reached by: ${reachedBy.join(", ")}`,
      ]);

      const { mutants, live, files, untraced } = report;
      const tested = `${counted(files, "test file")}, ${untraced.length} not traced`;
      const count = `${counted(mutants, "mutant")}, ${live.length} live, ${tested}`;
      const named = untraced.length ? [`  not traced: ${untraced.join(", ")}`] : [];
      return [...entries, ...named, `pins: ${count}`, ""].join("\n");
    }
  }
}

/** `tinker pins`'s words: a root, `--since <ref>` and `--json`; any other is no call. */
function pinsCall(args: readonly string[]) {
  const options = { since: { type: "string" }, json: { type: "boolean" } } as const;
  try {
    const { values, positionals } = parseArgs({ args: [...args], options, allowPositionals: true });
    const [root = ".", ...rest] = positionals;
    return rest.length ? undefined : { root, since: values.since, json: values.json === true };
  } catch (error) {
    if (
      error instanceof Error &&
      "code" in error &&
      String(error.code).startsWith("ERR_PARSE_ARGS")
    ) {
      return undefined;
    }
    throw error;
  }
}

/** Put the graph's mutants in, and print the live ones. Exit 0 when it ran, whatever lived. */
function pinsCommand(cwd: string, args: readonly string[]): Main.Result {
  const call = pinsCall(args);
  if (!call) return { code: 2, out: "", err: usage };
  const root = resolve(cwd, call.root);
  if (!existsSync(root)) return { code: 2, out: "", err: `tinker pins: no folder at ${root}\n` };

  try {
    const report = readPins(root, call.since);
    const out = call.json ? `${JSON.stringify(report)}\n` : pinsText(report);
    return { code: report.kind === "ran" ? 0 : 1, out, err: "" };
  } catch (error) {
    if (isError(error, "BadConfig")) {
      const { path, reason } = error.payload;
      return { code: 2, out: "", err: `${path}: ${reason}\n` };
    }
    if (!isError(error, "ToolFailed")) throw error;
    const { tool, output } = error.payload;
    return { code: 2, out: "", err: `tinker pins: ${tool} failed:\n${output}` };
  }
}

/** `tinker upgrade`'s words: a root, and `--from <version>` or none; any other is no call. */
function upgradeCall(args: readonly string[]) {
  const options = { from: { type: "string" } } as const;
  try {
    const { values, positionals } = parseArgs({ args: [...args], options, allowPositionals: true });
    const [root = ".", ...rest] = positionals;
    return rest.length ? undefined : { root, from: values.from };
  } catch (error) {
    if (
      error instanceof Error &&
      "code" in error &&
      String(error.code).startsWith("ERR_PARSE_ARGS")
    ) {
      return undefined;
    }
    throw error;
  }
}

/** Move the app to npm's latest Tinker, or run the codemods past `--from` (ADR 0192). */
function upgradeCommand(cwd: string, args: readonly string[], self: Main.Self): Main.Result {
  const call = upgradeCall(args);
  if (!call) return { code: 2, out: "", err: usage };
  const root = resolve(cwd, call.root);
  if (!existsSync(root)) return { code: 2, out: "", err: `tinker upgrade: no folder at ${root}\n` };
  return call.from === undefined ? upgradeTo(root, self) : upgradeFrom(root, call.from, self);
}

function skillCommand(root: string, args: readonly string[]): Main.Result {
  const [action, use, ...rest] = args;
  try {
    if (action === "list" && use === undefined) return { code: 0, out: listSkills(root), err: "" };
    if (action === "load" && use && !rest.length) {
      return { code: 0, out: loadSkill(root, use), err: "" };
    }
  } catch (error) {
    if (!(error instanceof IntentCoreError)) throw error;
    return { code: 2, out: "", err: `${error.message}\n` };
  }
  return { code: 2, out: "", err: usage };
}

/** The flags each command takes: `--json` prints data, `--write` writes the file. */
function flagsOf(command: string): readonly string[] {
  if (command === "check") return ["--json", "--write", "--no-tests"];
  return command === "graph" ? ["--write"] : [];
}

/**
 * The command, without the process: `argv` is what follows the program name, and `cwd` is
 * the folder a relative root starts from. `self` is what the run knows of its process; a test
 * passes its own. Exit 0 is done, 1 is a finding, 2 is a call, a config or a tool the command
 * cannot use.
 *
 * `check`, `graph` and `pins` carry the notice (ADR 0192 decision 2): the cached latest
 * version, when it is newer, goes above the output's last block, and a stale cache starts a
 * fetch the result hands back. `--json` turns it off.
 */
export function main(
  argv: readonly string[],
  cwd: string,
  self: Main.Self = {
    version: cliVersion(),
    env: process.env,
    registry: latestUrl,
    now: systemNow(),
  },
): Main.Result {
  const [command = ""] = argv;
  const noticed = noticeCommands.includes(command) && !argv.includes("--json");
  const { latest, fetch } = noticed ? startNotice(self.env, self.registry, self.now) : {};

  const result = commandOf(argv, cwd, self);
  const out = withNotice(result.out, latest, self.version);
  return fetch ? { ...result, out, latest: fetch } : { ...result, out };
}

/**
 * The bin's one clock read: the age of the notice's cache (ADR 0192). The CLI has no scope, so
 * no `ctx.clock`; only `main`'s default `self` calls it.
 *
 * @ambientSource
 */
function systemNow() {
  return Date.now();
}

/** The commands whose output ends in a summary line, so the notice can go above it. */
const noticeCommands = ["check", "graph", "pins"];

/** Run the command `argv` names. */
function commandOf(argv: readonly string[], cwd: string, self: Main.Self): Main.Result {
  const [command, ...args] = argv;
  try {
    if (command === "upgrade") return upgradeCommand(cwd, args, self);
    return command === "pins" ? pinsCommand(cwd, args) : withFlags(argv, cwd);
  } catch (error) {
    const ran = `tinker ${argv.find((arg) => !arg.startsWith("-"))}`;

    if (isError(error, "BadConfig")) {
      const { path, reason } = error.payload;
      return { code: 2, out: "", err: `${path}: ${reason}\n` };
    }
    if (isError(error, "MissingTool")) {
      const { tool, reason } = error.payload;
      return { code: 2, out: "", err: `${ran}: no ${tool}: ${reason}\n` };
    }

    if (!isError(error, "NeedsNode")) throw error;
    const why = `the TypeScript 7 API cannot run under ${error.payload.runtime}`;
    return {
      code: 2,
      out: "",
      err: `${ran} needs Node: ${why}. Run \`${ran}\` without \`--bun\`.\n`,
    };
  }
}

/** The commands that take only their own flags, and no value after one. */
function withFlags(argv: readonly string[], cwd: string): Main.Result {
  const [command = "", ...args] = argv.filter((arg) => !arg.startsWith("-"));
  const flags = flagsOf(command);
  const on = (flag: string) => argv.includes(flag);
  if (argv.some((arg) => arg.startsWith("-") && !flags.includes(arg))) {
    return { code: 2, out: "", err: usage };
  }

  if (command === "skill") return skillCommand(cwd, args);
  const [root = ".", ...rest] = args;
  if (!flags.length || rest.length) return { code: 2, out: "", err: usage };
  const at = resolve(cwd, root);
  if (command === "graph") return graphCommand(at, on("--write"));
  return checkCommand(at, on("--json"), on("--write"), on("--no-tests"));
}
