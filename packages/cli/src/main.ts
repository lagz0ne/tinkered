import { existsSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import type { ParseArgsOptionsConfig } from "node:util";

import { IntentCoreError } from "@tanstack/intent/core";
import type { Named } from "@tinkered/core/linked";

import { budgetStage, factsText, hasBudget } from "./budget";
import type { Budget } from "./budget";
import { buildApp } from "./build";
import { cachePath, writeCache } from "./cache";
import { readApp } from "./check";
import type { Check } from "./check";
import { configOf } from "./config";
import { devOf } from "./dev";
import { effectFindings, effectLines, effectsFile, effectsFileText, testsBySet } from "./effects";
import { isError } from "./errors";
import { unread, unreadWhat } from "./exits";
import { applyGaps } from "./gaps";
import { graphFile, graphFileText, graphFindings, graphOf, graphText } from "./graph";
import type { Graph } from "./graph";
import { ruleFindings } from "./graph-rules";
import { firstPage, helpOf, isCommand, unknownOf, wrongCallOf } from "./help";
import type { Help } from "./help";
import { mayKeep } from "./kept";
import { warningsOf, warningsText } from "./limits";
import type { Limits } from "./limits";
import { keptFindings, namedOf } from "./linked";
import { latestUrl, startNotice, withNotice } from "./notice";
import type { Notice } from "./notice";
import { readPins } from "./pins";
import type { Pins } from "./pins";
import type { File } from "./plain";
import { orderOf } from "./room";
import { rules } from "./rules";
import { fixOf, listSkills, loadSkill, sectionsOf } from "./skills";
import type { Skills } from "./skills";
import { runStage, runTests, startTools } from "./tools";
import type { Tools } from "./tools";
import type { Typed } from "./typed";
import { withTypes } from "./typed";
import { upgradeFrom, upgradeTo } from "./upgrade";
import { cliVersion } from "./version";
import { walkOf } from "./walk-command";
import type { Lanes } from "./walk-command";

export declare namespace Main {
  /**
   * What the command would print and exit with. Nothing is printed here. `fetch` is the
   * notice's fetch of npm's latest version, when one is running: the bin drops it at its end.
   * `dev` is there for `tinker dev` alone: the bin starts it, and exits with the code it gives.
   * `walk` is there for `tinker walk` alone: the bin prints what it gives in place of this.
   */
  type Result = {
    code: number;
    out: string;
    err: string;
    fetch?: Notice.Fetch;
    dev?: () => Promise<number>;
    walk?: () => Promise<Lanes.Result>;
  };
  /**
   * What a run knows of its own process. `version` is the CLI's own (its `package.json`).
   * `env` names `CI`, `NO_UPDATE_NOTIFIER` and the cache folder of the notice, and the
   * `PATH` of the tools `tinker upgrade` starts. `registry` answers npm's latest version of
   * the CLI. `now` is ms since the epoch: the age of the notice's cache. `tell` prints a text at
   * once, for a long run: `tinker pins` tells how far it is, and each live mutant when it finds it.
   */
  type Self = {
    version: string;
    env: Readonly<Record<string, string | undefined>>;
    registry: string;
    now: number;
    tell?: (to: "out" | "err", text: string) => void;
  };
  /** A finding as it prints: the skill's `Right:` lines, or the tool's own hint. */
  type Finding = Omit<Tools.Found, "help"> & { fix: string[]; skill?: string };
  /**
   * The answer of `tinker check`. `ok` is the only answer that means done: every stage ran
   * and is clean. `failed` names the first stage that failed, its findings, and how many
   * it has in all: one of Tinker's own (`Tools.Stage`), or a stage from outside by its
   * command's name (ADR 0179). `incomplete` is clean, but a tool did not run for want of its config. `red`
   * is the app's tests failing: `output` is the end of what they said, and `log` the file that has
   * all of it, when that is more. `stopped` is clean up to the
   * budget, and `--no-tests` skipped the stages after it (#104): exit 0, but no OK. `ran` names
   * each stage that ran, with its count of findings and the file it wrote, and `skipped` each that
   * did not: a run that failed says both too (ADR 0234). `facts`
   * are each sized entry's, in a run that reached the budget stage (ADR 0199): no finding.
   * `warnings` are what the graph holds over the app's limits, in a run whose graph stage is
   * clean (ADR 0223): no finding.
   */
  type Report = (
    | { kind: "ok" }
    | { kind: "stopped" | "incomplete"; skipped: string[] }
    | { kind: "red"; skipped: string[]; output: string; log?: string }
    | {
        kind: "failed";
        skipped: string[];
        stage: string;
        total: number;
        findings: Finding[];
      }
  ) & {
    ran: string[];
    gaps: Check.Gap[];
    facts?: Budget.Facts[];
    warnings?: Limits.Warning[];
  };
}

/** The stages before the tests: a new look at one of them is fast. */
const early: readonly string[] = ["types", "rules", "graph", "budget"];

/**
 * How many findings of an early stage print: a writer fixes a few at a time, and more than this
 * is noise. After the tests each new look costs a whole test run, so there all print (ADR 0234).
 */
const shown = 5;

/** The end of a red test run: where a test runner names what failed. */
const lines = 40;

const tail = (output: string) => output.trimEnd().split("\n").slice(-lines).join("\n");

/** What a run that failed reached: the stages that ran, those that did not, and the gaps. */
type Reached = { ran: string[]; skipped: string[]; gaps: Check.Gap[] };

/** A red run: the end of what the tests said, and a file with all of it when that is more. */
function redOf(root: string, output: string, reached: Reached): Main.Report {
  const end = tail(output);
  const log = end === output.trimEnd() ? undefined : cachePath(root, "tests", "log");
  const isWritten = log !== undefined && writeCache(log, () => output);
  return { kind: "red", output: end, ...(isWritten ? { log } : {}), ...reached };
}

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
  reached: Reached,
): Main.Report {
  const first = [...found]
    .sort((a, b) => a.path.localeCompare(b.path) || a.line - b.line || a.rule.localeCompare(b.rule))
    .slice(0, early.includes(stage) ? shown : found.length);
  const sections = first.some(({ rule }) => rule.includes("/")) ? sectionsOf(root) : [];

  const findings = first.map((item) => fixed(item, sections));
  return { kind: "failed", stage, total: found.length, findings, ...reached };
}

/** A count and its noun: `1 rule`, `2 rules`, `0 views`. */
const counted = (count: number, noun: string) => `${count} ${noun}${count === 1 ? "" : "s"}`;

/** A stage on the `ran:` line: its name, then what it has to say, and last its findings. */
function ranAs(name: string, said: readonly string[], found: number) {
  const all = found ? [...said, counted(found, "finding")] : said;
  return all.length ? `${name} (${all.join(", ")})` : name;
}

/** The stages this app has, in the order they run. */
function stagesOf({ root, config }: Typed.App) {
  const { budgets = {}, build, tests, stages: outside = [] } = config;
  const tested = tests ? ["tests", "exits", "effects", ...(build ? ["kept"] : [])] : [];
  const budget = hasBudget(root, budgets) ? ["budget"] : [];
  return ["types", "rules", "graph", ...budget, ...tested, ...outside];
}

const after = (names: readonly string[], stage: string) => names.slice(names.indexOf(stage) + 1);

/** The app's code when its types and rules are clean: all that the later stages need of it. */
type Clean = {
  kind: "clean";
  graph: Graph.Of;
  ran: string[];
  skipped: string[];
  gaps: Check.Gap[];
  app: ReturnType<typeof readApp>;
  names: string[];
};

/**
 * Report the stages in order: the rules stage prints only when the types stage is clean. Tinker's
 * own rules read the config, so they run first: a bad config stops the run before the tools.
 * The gap rule allows a marked Tinker finding of either stage, never a `tsc` or other lint
 * error; its own findings are rules. The graph stage runs no app code, so it comes before the
 * tests (ADR 0161); no gap allows a graph finding. Where the memory lets it, the graph is read while
 * the tools run, and thrown away when one of them has a finding (ADR 0233).
 */
function readClean(typed: Typed.App): Main.Report | Clean {
  const { root } = typed;
  const app = readApp(typed);
  const { sources, found, doc, typesTool: tool } = app;
  const names = stagesOf(typed);
  const order = orderOf(typed);
  const toolsReport = startTools(typed, sources, { tool, order });
  const beside = order === "alone" ? undefined : graphOf(typed, mayKeep(typed));
  const tools = toolsReport();
  const all = [...tools.types, ...found, ...tools.rules];
  const isOwn = ({ rule }: Tools.Found) => rule.startsWith("tinker/");
  const own = all.filter(isOwn);
  const { findings: allowed, gaps } = doc
    ? applyGaps(own, sources, doc)
    : { findings: own, gaps: [] };
  const findings = [...allowed, ...all.filter((item) => !isOwn(item))];

  const ofTypes = new Set<Tools.Found>(tools.types);
  const types = findings.filter((item) => ofTypes.has(item));
  if (types.length) {
    const skipped = [...tools.skipped, ...after(names, "types")];
    return failed(root, "types", types, {
      ran: [ranAs("types", [], types.length)],
      skipped,
      gaps: [],
    });
  }

  const broken = findings.filter((item) => !ofTypes.has(item));
  const ran = [...tools.ran, ranAs("rules", [`${sources.length} files`], broken.length)];
  if (broken.length) {
    const skipped = [...tools.skipped, ...after(names, "rules")];
    return failed(root, "rules", broken, { ran, skipped, gaps });
  }

  const graph = beside ?? graphOf(typed, mayKeep(typed));
  return { kind: "clean", graph, ran, skipped: tools.skipped, gaps, app, names };
}

/**
 * The whole check. The app's types are free before the first stage that runs other programs: they
 * may take as much memory as those (ADR 0233).
 */
function stages(root: string, write: boolean, quick: boolean): Main.Report {
  const read = withTypes(root, readClean);
  if (read.kind !== "clean") return read;

  const { graph, ran, skipped, gaps, app, names } = read;
  const { files, tests, graphRules, outside, budgets = {}, limits } = app;
  const { report: clean, ...told } = afterRules(root, graph, write, {
    ran,
    skipped,
    gaps,
    graphRules,
    budgets,
    limits,
    files,
    names,
    ...(quick ? {} : tests ? { tests } : {}),
  });
  return withTold(quick ? stoppedAt(clean, names) : afterOwn(root, clean, outside), told);
}

/** What a run tells beside its findings: the budget's facts, and the limits' warnings. */
type Told = { facts: Budget.Facts[]; warnings: Limits.Warning[] };

/** A report carries what its run reached: the facts (ADR 0199) and the warnings (ADR 0223). */
function withTold(report: Main.Report, { facts, warnings }: Told): Main.Report {
  return {
    ...report,
    ...(facts.length ? { facts } : {}),
    ...(warnings.length ? { warnings } : {}),
  };
}

/**
 * `--no-tests` (#104): a run clean up to the budget stops there. It names each stage after the
 * budget as skipped, so it is no OK. With none to skip, it ran all: `ok`.
 */
function stoppedAt(report: Main.Report, names: readonly string[]) {
  const skipped = names.filter((name) => !early.includes(name));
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
    ran.push(ranAs(name, [], found.length));
    if (found.length) {
      return failed(root, name, found, { ran, skipped: after(names, name), gaps: report.gaps });
    }
  }
  return { ...report, ran };
}

/** The lines of the graph, by kind: `2 operations, 3 views`. */
const linesCount = ({ ops, views, hooks, marks }: Graph.Of) => {
  const hooked = hooks.length ? `, ${counted(hooks.length, "hook")}` : "";
  const marked = marks.length ? `, ${counted(marks.length, "mark")}` : "";
  return `${counted(ops.length, "operation")}, ${counted(views.length, "view")}${hooked}${marked}`;
};

/** A stage that wrote its file in place of comparing it says so on the `ran:` line. */
const wrote = (write: boolean, file: string) => (write ? [`wrote ${file}`] : []);

/** The graph stage on the `ran:` line: its lines, and its rules when the app has any. */
function graphRan(graph: Graph.Of, graphRules: number, write: boolean, found: number) {
  const tested = graphRules ? [counted(graphRules, "rule")] : [];
  return ranAs("graph", [linesCount(graph), ...tested, ...wrote(write, graphFile)], found);
}

/**
 * The stage after the exits: the cells each exit wrote in the tests, against `tinker.effects`
 * (ADR 0175). A finding names the tests of each set by the `reads` lines (ADR 0197).
 * `--write` wrote the file before the exits were read, so it compares nothing.
 * `ran` names it only when a run wrote a line, or the file has one that no run gave.
 */
function afterExits(
  root: string,
  write: boolean,
  lines: string[],
  { graph, reads }: { graph: Graph.Of; reads: string[] },
) {
  const drift = write ? [] : effectFindings(root, lines, graph.ops, testsBySet(reads, graph));
  const said = [counted(lines.length, "line"), ...wrote(write, effectsFile)];
  const named = lines.length || drift.length ? [ranAs("effects", said, drift.length)] : [];
  return { drift, named };
}

/**
 * The stages after clean rules: the graph, the budget, then the tests, their exits and their
 * effects. `facts` are the budget's (ADR 0199) and `warnings` the clean graph's over the app's
 * limits (ADR 0223), for whatever report follows them. The graph
 * stage compares the code's graph with `tinker.graph`, and tests it against the app's graph
 * rules (ADR 0167). The budget builds each entry and holds its start code to its limit
 * (ADR 0183); `--no-tests` still runs it. `ran` names the graph only when it has a line: an
 * app with no line needs no `tinker.graph`. Code outside `src/` gives a line (ADR 0186).
 * `write` writes `tinker.graph` in place of the compare, and `tinker.effects` once the tests
 * pass (ADR 0175 point 14).
 */
function afterRules(
  root: string,
  graph: Graph.Of,
  write: boolean,
  {
    ran,
    skipped,
    gaps,
    graphRules,
    budgets,
    limits,
    files,
    names,
    tests,
  }: {
    ran: string[];
    skipped: string[];
    gaps: Check.Gap[];
    graphRules: readonly Check.GraphRule[];
    budgets: Readonly<Record<string, Check.Budget>>;
    limits: Check.Limits | undefined;
    files: readonly File[];
    names: readonly string[];
    tests?: string;
  },
): { report: Main.Report } & Told {
  const changed = graphStage(root, write, graph, graphRules);
  const { ops, views, hooks, serves, marks, copies, twice, states, locks, outside } = graph;
  const lined = [ops, views, hooks, serves, marks, copies, twice, states, locks, outside].flat()
    .length;
  if (lined || changed.length) ran.push(graphRan(graph, graphRules.length, write, changed.length));
  if (changed.length) {
    const reached = { ran, skipped: [...skipped, ...after(names, "graph")], gaps };
    return { report: failed(root, "graph", changed, reached), facts: [], warnings: [] };
  }

  const { found, sized, facts } = budgetStage(root, budgets, files);
  const told = { facts, warnings: warningsOf(graph, limits) };
  if (sized.length) ran.push(ranAs("budget", sized, found.length));
  if (found.length) {
    const reached = { ran, skipped: [...skipped, ...after(names, "budget")], gaps };
    return { report: failed(root, "budget", found, reached), ...told };
  }
  if (skipped.length) return { report: { kind: "incomplete", ran, skipped, gaps }, ...told };
  if (!tests) return { report: { kind: "ok", ran, gaps }, ...told };
  return { report: afterGraph(root, write, graph, { ran, gaps, tests, names }), ...told };
}

/**
 * The graph stage's findings: the code's graph against `tinker.graph`, the app's graph rules,
 * each watch outside a unit (#83), and each unit made from a spread of a unit (#91). `write` writes `tinker.graph` in place of the compare;
 * the rules still run.
 */
function graphStage(
  root: string,
  write: boolean,
  graph: Graph.Of,
  graphRules: readonly Check.GraphRule[],
) {
  const {
    ops,
    views,
    capsules,
    hooks,
    serves,
    marks,
    copies,
    twice,
    states,
    locks,
    outside,
    found,
  } = graph;

  const rows = [
    ...ops,
    ...views,
    ...capsules,
    ...hooks,
    ...serves,
    ...marks,
    ...copies,
    ...twice,
    ...states,
    ...locks,
    ...outside,
  ];
  if (write) writeFileSync(join(root, graphFile), graphFileText(rows));
  const compared = write ? [] : graphFindings(root, rows);
  return [...compared, ...ruleFindings(ops, graphRules), ...found];
}

/**
 * The stage after the effects, in an app with a `build` (ADR 0220): each answer the build keeps,
 * against the one a new run gave in the tests. `lines` are the answers that differ.
 */
function keptStage(lines: readonly string[], graph: Graph.Of, named: Named) {
  const wrong = keptFindings(lines, graph.ops, named);
  const answers = counted(Object.keys(named.keeps).length, "answer");
  return { wrong, ran: [ranAs("kept", [answers], wrong.length)] };
}

/**
 * The tests, their exits and their effects. `write` writes `tinker.effects` once the tests
 * pass, before the exits are read: a check that writes never compares the file. An app with a
 * `build` has one more: each answer the build keeps, against a new run (ADR 0220). One test run
 * gives the findings of all three, so `ran` counts those of the later ones too (ADR 0234).
 */
function afterGraph(
  root: string,
  write: boolean,
  graph: Graph.Of,
  {
    ran,
    gaps,
    tests,
    names,
  }: { ran: string[]; gaps: Check.Gap[]; tests: string; names: readonly string[] },
): Main.Report {
  const declared = graph.ops.flatMap(({ path, line, label, exits }) =>
    exits.map((exit) => ({ path, line, label, exit })),
  );
  const named = configOf(root).build && namedOf(graph);
  const tested = runTests(root, tests, declared, named);
  if (tested.status !== 0) {
    const skipped = after(names, "tests");
    return redOf(root, tested.output, { ran: [...ran, "tests (failed)"], skipped, gaps });
  }
  const lines = effectLines(tested.effects, graph);
  if (write) writeFileSync(join(root, effectsFile), effectsFileText(lines));
  const { drift, named: effects } = afterExits(root, write, lines, { graph, reads: tested.reads });
  const kept = named ? keptStage(tested.kept, graph, named) : { wrong: [], ran: [] };

  const missed = [...tested.unreached, ...unread(tested.reads, declared)];
  const found: [Tools.Stage, Tools.Found[]][] = [
    ["exits", missed],
    ["effects", drift],
    ["kept", kept.wrong],
  ];
  const all = [...ran, "tests", ranAs("exits", [], missed.length), ...effects, ...kept.ran];
  const first = found.find(([, some]) => some.length);
  const skipped = after(names, named ? "kept" : "effects");
  if (first) return failed(root, ...first, { ran: all, skipped, gaps });
  return { kind: "ok", ran: all, gaps };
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

/**
 * The budget's facts (ADR 0199), a block per entry, then the warnings (ADR 0223). They sit just
 * above the `tinker check:` line of every report that has them, so that line stays the last word.
 */
const toldLines = ({ facts = [], warnings = [] }: Main.Report) => [
  ...facts.flatMap(factsText),
  ...warningsText(warnings),
];

/** The stages that ran, then those that did not. */
const stageLines = ({ ran, skipped }: Reached) => [
  `ran: ${ran.join(", ")}`,
  ...(skipped.length ? [`skipped: ${skipped.join(", ")}`] : []),
];

function failedText(report: Main.Report & { kind: "failed" }) {
  const { stage, total, findings, gaps } = report;
  const blocks = findings.map((finding, index) =>
    block(finding, findings.findIndex(({ fix }) => sameFix(fix, finding.fix)) === index),
  );
  const count = total > findings.length ? `${total} findings, ${findings.length} shown` : "";

  const next = stage === "exits" ? exitsNext(findings) : "fix each finding";
  return [
    gapLine(gaps) + blocks.map((lines) => lines.join("\n")).join("\n\n"),
    "",
    ...stageLines(report),
    ...toldLines(report),
    `tinker check: ${stage} failed${count ? `, ${count}` : ""}.`,
    `Next: ${next}, then run \`tinker check\` again.`,
    "",
  ].join("\n");
}

function text(report: Main.Report) {
  const gaps = gapLine(report.gaps);
  switch (report.kind) {
    case "ok":
      return [
        `${gaps}ran: ${report.ran.join(", ")}`,
        ...toldLines(report),
        "tinker check: OK",
        "",
      ].join("\n");
    case "incomplete":
      return [
        `${gaps}ran: ${report.ran.join(", ")}`,
        `skipped: ${report.skipped.join(", ")}`,
        ...toldLines(report),
        "tinker check: not done. A check did not run, so this is no OK.",
        "Next: add the config the skipped line names, then run `tinker check` again.",
        "",
      ].join("\n");
    case "stopped":
      return [
        `${gaps}ran: ${report.ran.join(", ")}`,
        `skipped: ${report.skipped.join(", ")} (--no-tests)`,
        ...toldLines(report),
        "tinker check: stopped before the tests (--no-tests). This is no OK.",
        "Next: run `tinker check` with no flag before you call the work done.",
        "",
      ].join("\n");
    case "red":
      return [
        report.output,
        "",
        ...stageLines(report),
        ...toldLines(report),
        ...(report.log ? [`the last ${lines} lines; all that the tests said: ${report.log}`] : []),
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
    const report = stages(root, write, quick);
    const out = json ? `${JSON.stringify(report)}\n` : text(report);
    return { code: codes[report.kind], out, err: "" };
  } catch (error) {
    if (!isError(error, "ToolFailed")) throw error;
    const { tool, output } = error.payload;
    return { code: 2, out: "", err: `tinker check: ${tool} failed and named no file:\n${output}` };
  }
}

/** Print the app's graph, or write it to `tinker.graph` with `--write`. */
function graphCommand(root: string, write: boolean): Main.Result {
  if (!existsSync(root)) return { code: 2, out: "", err: `tinker graph: no folder at ${root}\n` };
  const graph = withTypes(root, (app) => graphOf(app, mayKeep(app)));
  const rows = [
    ...graph.ops,
    ...graph.views,
    ...graph.capsules,
    ...graph.hooks,
    ...graph.serves,
    ...graph.marks,
    ...graph.copies,
    ...graph.twice,
    ...graph.states,
    ...graph.locks,
    ...graph.outside,
  ];
  if (!write) return { code: 0, out: graphText(rows), err: "" };

  writeFileSync(join(root, graphFile), graphFileText(rows));
  return { code: 0, out: `wrote ${graphFile}: ${linesCount(graph)}\n`, err: "" };
}

const liveText = ({ path, line, fault, fact, reachedBy }: Pins.Live) =>
  `${path}:${line} ${fault.op} ${fault.kind} ${fact} lives\n  reached by: ${reachedBy.join(", ")}`;

/**
 * The text of a pins report: one entry per live mutant, unless the run has `told` them as it went,
 * the files not traced, then the counts.
 */
function pinsText(report: Pins.Report, told: boolean) {
  switch (report.kind) {
    case "untested":
      return "tinker pins: tinker.json has no `tests` command, so no test can pin a fact.\n";
    case "red":
      return [
        tail(report.output),
        "",
        "tinker pins: the tests fail with no mutant in.",
        "Next: make them pass, then run `tinker pins` again.",
        "",
      ].join("\n");
    case "ran": {
      const { mutants, live, files, untraced } = report;
      const entries = told ? [] : live.map(liveText);
      const named = untraced.length ? [`  not traced: ${untraced.join(", ")}`] : [];

      const tested = `${counted(files, "test file")}, ${untraced.length} not traced`;
      const count = `${counted(mutants, "mutant")}, ${live.length} live, ${tested}`;
      return [...entries, ...named, `pins: ${count}`, ""].join("\n");
    }
  }
}

/** The flags of each command that takes a root, as `parseArgs` reads them. */
const checkOptions = {
  json: { type: "boolean" },
  write: { type: "boolean" },
  "no-tests": { type: "boolean" },
} as const;

const graphOptions = { write: { type: "boolean" } } as const;
const pinsOptions = { since: { type: "string" }, json: { type: "boolean" } } as const;
const walkOptions = { "at-once": { type: "boolean" }, lanes: { type: "string" } } as const;
const upgradeOptions = { from: { type: "string" } } as const;

/** The flags that ask for help, anywhere in `argv` (ADR 0194 decision 3). */
const helpFlags = ["--help", "-h"];

/**
 * A call `main` can run: the command, and what it read from `argv`. A help call and a wrong call
 * are answered before a call exists, so neither starts the notice (ADR 0194 decision 7).
 */
type Call =
  | { command: "build" | "dev"; root: string }
  | { command: "check"; root: string; json: boolean; write: boolean; quick: boolean }
  | { command: "graph"; root: string; write: boolean }
  | { command: "pins"; root: string; since?: string; json: boolean }
  | { command: "skill"; action: "list" }
  | { command: "skill"; action: "load"; skill: string }
  | { command: "upgrade"; root: string; from?: string }
  | { command: "walk"; root: string; atOnce: boolean; lanes: number };

/** A wrong call (ADR 0194): exit 2, and its text on stderr. */
const wrong = (err: string): Main.Result => ({ code: 2, out: "", err });

/**
 * What is wrong with the words of a command that takes a root and flags: a flag strict
 * `parseArgs` refuses, or a word after the root. None when the strict parse after this one takes
 * them, so that parse cannot throw.
 */
function rootFault(args: readonly string[], options: ParseArgsOptionsConfig) {
  const { tokens } = parseArgs({
    args: [...args],
    options,
    allowPositionals: true,
    strict: false,
    tokens: true,
  });

  const faults = tokens.map((token) =>
    token.kind === "option" ? optionFault(token, options) : undefined,
  );
  const [, spare] = tokens.flatMap((token) => (token.kind === "positional" ? [token.value] : []));
  const fault = faults.find((found) => found !== undefined);
  return fault ?? (spare === undefined ? undefined : `spare argument ${spare}`);
}

/**
 * One flag's fault: a flag `options` does not name, a value on a flag that takes none, or a flag
 * with no value. A next word with a leading `-` is no value: strict `parseArgs` reads it as a flag.
 */
function optionFault(
  {
    name,
    rawName,
    value,
    inlineValue,
  }: { name: string; rawName: string; value?: string; inlineValue?: boolean },
  options: ParseArgsOptionsConfig,
) {
  if (!Object.hasOwn(options, name)) return `no flag ${rawName}`;

  const boolean = options[name].type === "boolean";
  if (value === undefined) return boolean ? undefined : `${rawName} needs a value`;
  if (boolean) return `${rawName} takes no value`;
  return inlineValue || !/^-./.test(value) ? undefined : `${rawName} needs a value`;
}

/** `tinker check`'s words: a root, `--json`, `--write` and `--no-tests`. */
function checkCall(args: readonly string[]): Call | Main.Result {
  const fault = rootFault(args, checkOptions);
  if (fault) return wrong(wrongCallOf("check", fault));

  const { values, positionals } = parseArgs({
    args: [...args],
    options: checkOptions,
    allowPositionals: true,
  });
  const [root = "."] = positionals;
  const { json = false, write = false, "no-tests": quick = false } = values;
  return { command: "check", root, json, write, quick };
}

/** The words of `tinker build` and `tinker dev`: a root. */
function rootCall(command: "build" | "dev", args: readonly string[]): Call | Main.Result {
  const fault = rootFault(args, {});
  if (fault) return wrong(wrongCallOf(command, fault));

  const [root = "."] = args;
  return { command, root };
}

/** `tinker graph`'s words: a root and `--write`. */
function graphCall(args: readonly string[]): Call | Main.Result {
  const fault = rootFault(args, graphOptions);
  if (fault) return wrong(wrongCallOf("graph", fault));

  const { values, positionals } = parseArgs({
    args: [...args],
    options: graphOptions,
    allowPositionals: true,
  });
  const [root = "."] = positionals;
  return { command: "graph", root, write: values.write === true };
}

/** `tinker pins`'s words: a root, `--since <ref>` and `--json`. */
function pinsCall(args: readonly string[]): Call | Main.Result {
  const fault = rootFault(args, pinsOptions);
  if (fault) return wrong(wrongCallOf("pins", fault));

  const { values, positionals } = parseArgs({
    args: [...args],
    options: pinsOptions,
    allowPositionals: true,
  });
  const [root = "."] = positionals;
  return { command: "pins", root, since: values.since, json: values.json === true };
}

/** `tinker upgrade`'s words: a root, and `--from <version>` or none. */
function upgradeCall(args: readonly string[]): Call | Main.Result {
  const fault = rootFault(args, upgradeOptions);
  if (fault) return wrong(wrongCallOf("upgrade", fault));

  const { values, positionals } = parseArgs({
    args: [...args],
    options: upgradeOptions,
    allowPositionals: true,
  });
  const [root = "."] = positionals;
  return { command: "upgrade", root, from: values.from };
}

/** `tinker walk`'s words: a root, `--at-once` and `--lanes <n>`. */
function walkCall(args: readonly string[]): Call | Main.Result {
  const fault = rootFault(args, walkOptions);
  if (fault) return wrong(wrongCallOf("walk", fault));

  const { values, positionals } = parseArgs({
    args: [...args],
    options: walkOptions,
    allowPositionals: true,
  });
  const [root = "."] = positionals;
  const { "at-once": atOnce = false, lanes = "1" } = values;
  if (!/^[1-9]\d?$/.test(lanes)) return wrong(wrongCallOf("walk", "--lanes takes 1 to 99"));
  return { command: "walk", root, atOnce, lanes: Number(lanes) };
}

/** `tinker skill`'s words: `list`, or `load` and one skill. It takes no flag. */
function skillCall(args: readonly string[]): Call | Main.Result {
  const flag = args.find((arg) => arg.startsWith("-"));
  if (flag !== undefined) return wrong(wrongCallOf("skill", `no flag ${flag}`));

  const fault = skillFault(args);
  if (fault) return wrong(wrongCallOf("skill", fault));

  const [action, skill] = args;
  return action === "list"
    ? { command: "skill", action }
    : { command: "skill", action: "load", skill };
}

/** A word left after a command's last one. */
const spareFault = ([spare]: readonly string[]) =>
  spare === undefined ? undefined : `spare argument ${spare}`;

/** What is wrong with the words of `tinker skill`: none for `list` alone, or `load` and one skill. */
function skillFault(args: readonly string[]) {
  const [action, ...words] = args;
  if (action === undefined) return "it needs list or load";
  if (action === "list") return spareFault(words);
  if (action !== "load") return `no action ${action}`;

  const [skill, ...rest] = words;
  return skill === undefined ? "load needs a skill" : spareFault(rest);
}

/**
 * `pins` or `upgrade` after a flag: they run only as the first word, as before ADR 0194. A flag's
 * value may stand before one, as in `tinker --from 1.0.0 upgrade`, so the first word that names a
 * command is the one. `check`, `graph` and `skill` read a flag before them, as before.
 */
function lateCommand(argv: readonly string[]) {
  const [first = ""] = argv;
  if (!first.startsWith("-")) return undefined;

  const named = argv.find(isCommand);
  return named === "pins" || named === "upgrade" ? named : undefined;
}

/** A help call: the first page, or one command's help, on stdout with exit 0 (ADR 0194). */
function helpAnswer(word: string | undefined): Main.Result {
  if (word === undefined) return { code: 0, out: firstPage, err: "" };
  return isCommand(word) ? { code: 0, out: helpOf(word), err: "" } : wrong(unknownOf(word));
}

/**
 * Read `argv` into a call. The command is its first word that is no flag, so a flag may come
 * before it. A help call, a bare `tinker`, an unknown command and a wrong call get their
 * answer here (ADR 0194).
 */
function callOf(argv: readonly string[]): Call | Main.Result {
  const at = argv.findIndex((arg) => !arg.startsWith("-"));
  const word = at === -1 ? undefined : argv[at];
  const args = argv.filter((_, index) => index !== at);
  if (word === "help") return helpAnswer(args.find((arg) => !arg.startsWith("-")));
  if (argv.some((arg) => helpFlags.includes(arg))) return helpAnswer(word);

  const late = lateCommand(argv);
  if (late) return wrong(wrongCallOf(late, `${late} comes before its flags`));

  if (word === undefined) return wrong(firstPage);
  return isCommand(word) ? calls[word](args) : wrong(unknownOf(word));
}

/** What reads the words of each command, by that command's own rules. */
const calls: Readonly<Record<Help.Command, (args: readonly string[]) => Call | Main.Result>> = {
  build: (args) => rootCall("build", args),
  check: checkCall,
  dev: (args) => rootCall("dev", args),
  graph: graphCall,
  pins: pinsCall,
  skill: skillCall,
  upgrade: upgradeCall,
  walk: walkCall,
};

/** How often a long run says how far it is: every 10 s, as Stryker's own log does. */
const every = 10_000;

/** A time for a person: `45 s`, `12 min`. */
const timeText = (ms: number) =>
  ms < 90_000 ? `${Math.round(ms / 1000)} s` : `${Math.round(ms / 60_000)} min`;

/**
 * Print each step of a pins run as it comes: how far it is goes to stderr, and a live mutant to
 * stdout, or to stderr too when stdout has the JSON.
 */
function teller(json: boolean, tell: NonNullable<Main.Self["tell"]>) {
  let last = 0;
  let live = 0;
  return (step: Pins.Step) => {
    if (step.kind === "tests") return tell("err", "pins: one run of all the tests\n");
    if (step.kind === "mutants") {
      const of = counted(step.ops, "operation");
      return tell("err", `pins: ${counted(step.mutants, "mutant")} to try, in ${of}\n`);
    }

    const { done, mutants, ms, live: found } = step;
    if (found) live++;
    if (found) tell(json ? "err" : "out", `${liveText(found)}\n`);
    if (ms - last < every || done === mutants) return;
    last = ms;
    const left = timeText((ms / done) * (mutants - done));
    tell("err", `pins: ${done} of ${mutants}, ${live} live, ${timeText(ms)}, about ${left} left\n`);
  };
}

/** Put the graph's mutants in, and print the live ones. Exit 0 when it ran, whatever lived. */
function pinsCommand(
  root: string,
  { since, json }: { since?: string; json: boolean },
  tell: Main.Self["tell"],
): Main.Result {
  if (!existsSync(root)) return { code: 2, out: "", err: `tinker pins: no folder at ${root}\n` };

  try {
    const report = readPins(root, { since, tell: tell && teller(json, tell) });
    const out = json ? `${JSON.stringify(report)}\n` : pinsText(report, tell !== undefined);
    return { code: report.kind === "ran" ? 0 : 1, out, err: "" };
  } catch (error) {
    if (!isError(error, "ToolFailed")) throw error;
    const { tool, output } = error.payload;
    return { code: 2, out: "", err: `tinker pins: ${tool} failed:\n${output}` };
  }
}

/** Make `dist/`: the page, then the server with its shortcuts (ADR 0220). */
function buildCommand(root: string): Main.Result {
  if (!existsSync(root)) return { code: 2, out: "", err: `tinker build: no folder at ${root}\n` };
  const { ok, out, err } = buildApp(root);
  return { code: ok ? 0 : 1, out, err };
}

/** Hand the bin what starts the page and the server (ADR 0220). */
function devCommand(root: string): Main.Result {
  if (!existsSync(root)) return { code: 2, out: "", err: `tinker dev: no folder at ${root}\n` };
  return { code: 0, out: "", err: "", dev: devOf(root) };
}

/** Hand the bin what walks the app (ADR 0231). */
function walkCommand(root: string, how: Lanes.Options): Main.Result {
  if (!existsSync(root)) return { code: 2, out: "", err: `tinker walk: no folder at ${root}\n` };
  return { code: 0, out: "", err: "", walk: walkOf(root, how) };
}

/** Move the app to npm's latest Tinker, or run the codemods past `--from` (ADR 0192). */
function upgradeCommand(root: string, from: string | undefined, self: Main.Self): Main.Result {
  if (!existsSync(root)) return { code: 2, out: "", err: `tinker upgrade: no folder at ${root}\n` };
  return from === undefined ? upgradeTo(root, self) : upgradeFrom(root, from, self);
}

function skillCommand(root: string, call: Call & { command: "skill" }): Main.Result {
  try {
    const out = call.action === "list" ? listSkills(root) : loadSkill(root, call.skill);
    return { code: 0, out, err: "" };
  } catch (error) {
    if (!(error instanceof IntentCoreError)) throw error;
    return { code: 2, out: "", err: `${error.message}\n` };
  }
}

/**
 * The command, without the process: `argv` is what follows the program name, and `cwd` is
 * the folder a relative root starts from. `self` is what the run knows of its process; a test
 * passes its own. Exit 0 is done, 1 is a finding, 2 is a call, a config or a tool the command
 * cannot use.
 *
 * `check`, `graph` and `pins` carry the notice (ADR 0192 decision 2): the cached latest
 * version, when it is newer, goes above the output's last block, and a stale cache starts a
 * fetch the result hands back. `--json` turns it off. A help call or a wrong call has no notice
 * and starts no fetch (ADR 0194 decision 7).
 */
export function main(
  argv: readonly string[],
  cwd: string,
  self: Main.Self = ownSelf(),
): Main.Result {
  const call = callOf(argv);
  if (!("command" in call)) return call;

  const { latest, fetch } = isNoticed(call) ? startNotice(self.env, self.registry, self.now) : {};
  const result = commandOf(call, cwd, self);
  const out = withNotice(result.out, latest, self.version);
  return fetch ? { ...result, out, fetch } : { ...result, out };
}

/** What this process knows of itself: the bin adds how to `tell`. */
export const ownSelf = (): Main.Self => ({
  version: cliVersion(),
  env: process.env,
  registry: latestUrl,
  now: systemNow(),
});

/**
 * The bin's one clock read: the age of the notice's cache (ADR 0192). The CLI has no scope, so
 * no `ctx.clock`; only `ownSelf` calls it.
 *
 * @ambientSource
 */
function systemNow() {
  return Date.now();
}

/** The commands whose output ends in a summary line, so the notice can go above it. */
function isNoticed(call: Call) {
  if (call.command === "graph") return true;
  return (call.command === "check" || call.command === "pins") && !call.json;
}

/** Run the call. A config, a tool or a runtime no command can use ends each of them here. */
function commandOf(call: Call, cwd: string, self: Main.Self): Main.Result {
  try {
    return run(call, cwd, self);
  } catch (error) {
    const ran = `tinker ${call.command}`;

    if (isError(error, "BadConfig")) {
      const { path, reason } = error.payload;
      return { code: 2, out: "", err: `${path}: ${reason}\n` };
    }
    if (isError(error, "MissingTool")) {
      const { tool, reason } = error.payload;
      return { code: 2, out: "", err: `${ran}: no ${tool}: ${reason}\n` };
    }

    if (!isError(error, "NeedsNode")) throw error;
    const why = `on Windows the TypeScript 7 API cannot run under ${error.payload.runtime}`;
    return {
      code: 2,
      out: "",
      err: `${ran} needs Node: ${why}. Run \`${ran}\` without \`--bun\`.\n`,
    };
  }
}

/** The command the call names; a relative root starts from `cwd`. */
function run(call: Call, cwd: string, self: Main.Self): Main.Result {
  if (call.command === "skill") return skillCommand(cwd, call);
  return runIn(resolve(cwd, call.root), call, self);
}

/** A command that works on a folder. */
function runIn(
  root: string,
  call: Exclude<Call, { command: "skill" }>,
  self: Main.Self,
): Main.Result {
  switch (call.command) {
    case "build":
      return buildCommand(root);
    case "dev":
      return devCommand(root);
    case "check":
      return checkCommand(root, call.json, call.write, call.quick);
    case "graph":
      return graphCommand(root, call.write);
    case "pins":
      return pinsCommand(root, call, self.tell);
    case "upgrade":
      return upgradeCommand(root, call.from, self);
    case "walk":
      return walkCommand(root, call);
  }
}
