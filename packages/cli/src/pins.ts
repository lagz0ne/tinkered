import { spawnSync } from "node:child_process";
import { existsSync, globSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { configOf } from "./config";
import { raise } from "./errors";
import { graphOf, slotMark, unseen } from "./graph";
import type { Graph } from "./graph";
import { mayKeep } from "./kept";
import { emptyOf, none } from "./mutant";
import type { Mutant } from "./mutant";
import { emptyTrace, envNoGit, keepTrace, keptTrace, now, traceIn, treeOf } from "./test-trace";
import type { TestTrace } from "./test-trace";
import { saidBy } from "./tools";
import { withTypes } from "./typed";

export declare namespace Pins {
  /**
   * A mutant no test killed: where its op is, its fault, the fact it is at as one word, and the
   * test files that ran it: those whose trace holds the fact.
   */
  type Live = {
    path: string;
    line: number;
    fault: Mutant.Fault;
    fact: string;
    reachedBy: string[];
  };
  /**
   * The answer of `tinker pins` (ADR 0173). `ran` is the only answer that ran: it put in
   * `mutants` faults, `live` lived, over `files` test files. `untraced` are the files that wrote
   * no line: their scopes list no `exits`, or the `tests` command does not run them (ADR 0235).
   * No fault reaches them, and a live mutant may still be checked by one of them. A live mutant is
   * a fact, never a failure. `untested`: `tinker.json` names no `tests` command. `red`: the tests
   * failed with no mutant in, and `output` is what they said.
   */
  type Report =
    | { kind: "ran"; mutants: number; files: number; untraced: string[]; live: Live[] }
    | { kind: "untested" }
    | { kind: "red"; output: string };
  /**
   * What a run says while it goes on: that it runs all the tests, how many mutants there are,
   * then after each one how many are done, in `ms`, and the mutant itself when it lived.
   */
  type Step =
    | { kind: "tests" }
    | { kind: "mutants"; mutants: number; ops: number }
    | { kind: "mutant"; done: number; mutants: number; ms: number; live?: Live };
  /** `since`: only the ops whose lines changed since that ref. `tell` gets each step at once. */
  type Options = { since?: string; tell?: (step: Step) => void };
}

/** A test file, by its ending: `.test.` and `ts`, `tsx`, `mts` or `mjs`, outside `node_modules`. */
const testFile = /\.test\.(?:tsx?|mts|mjs)$/;

const isModules = (path: string) => /(?:^|[\\/])node_modules$/.test(path);

/**
 * How long a run with a mutant in may take, as Stryker counts it: one and a half times all the
 * tests, and some more to start. A run that takes longer kills its mutant.
 */
const longest = (ms: number) => Math.max(120_000, 5000 + 1.5 * ms);

/** A mutant before it runs: its fault, its fact as one word, and its fact as the trace has it. */
type Planned = { op: Graph.Line; fault: Mutant.Fault; fact: string; traced: string };

/** A path as one shell word: quoted only when it has more than plain path signs. */
const word = (path: string) =>
  /^[\w./-]+$/.test(path) ? path : `'${path.replaceAll("'", "'\\''")}'`;

/**
 * The env of a test run or a git command: this process's, with no value of `tinker check` or
 * `tinker pins`, and none of git's.
 */
function envWith(values: Record<string, string>) {
  const own = ["TINKER_EXITS", "TINKER_EFFECTS", "TINKER_KEPT", "TINKER_TRACE", "TINKER_MUTANT"];
  const env = Object.entries(envNoGit()).filter(([name]) => !own.includes(name));
  return { ...Object.fromEntries(env), ...values };
}

/**
 * Run the app's own test command in its folder, as `tinker check` runs it, with `files` after it:
 * none runs all its tests. A run that ends past `timeout` did not pass.
 */
function runTests(
  root: string,
  command: string,
  files: string[],
  { env, timeout }: { env: Record<string, string>; timeout?: number },
) {
  const line = [command, ...files.map(word)].join(" ");
  const done = spawnSync(line, {
    cwd: root,
    env: envWith(env),
    shell: true,
    encoding: "utf8",
    maxBuffer: 1 << 28,
    timeout,
  });
  return { passed: done.status === 0, output: saidBy(done) };
}

/**
 * What each test file reached: the trace of the last green run when it was of the same code, else
 * one run of all the tests with `TINKER_TRACE`, kept for the next time.
 */
function traceOf(
  root: string,
  command: string,
  tell: Pins.Options["tell"],
): TestTrace.Run | { red: string } {
  const tree = treeOf(root);
  const kept = keptTrace(root, tree);
  if (kept) return kept;

  tell?.({ kind: "tests" });
  const folder = mkdtempSync(join(tmpdir(), "tinker-pins-"));
  const path = join(folder, "trace.tsv");
  const start = now();
  const run = runTests(root, command, [], { env: { TINKER_TRACE: path } });
  const ms = now() - start;
  const lines = existsSync(path) ? readFileSync(path, "utf8").split("\n") : [];

  rmSync(folder, { recursive: true, force: true });
  if (!run.passed) return { red: run.output };
  keepTrace(root, tree, ms, lines);
  return { ms, files: traceIn(root, lines) };
}

/** Every file's trace in one: the facts any file reached, and the first sample of each exit. */
function unionOf(traces: Iterable<TestTrace.File>): TestTrace.File {
  const all = emptyTrace();
  for (const { facts, samples } of traces) {
    for (const fact of facts) all.facts.add(fact);
    for (const [key, json] of samples) if (!all.samples.has(key)) all.samples.set(key, json);
  }
  return all;
}

/**
 * The swaps of an op: where it answered one declared exit, it answers another, by that exit's
 * sample. Never from or to `refused`: a refusal is a hook's fact, and Core's own mark.
 */
function swapsOf(op: Graph.Line, { facts, samples }: TestTrace.File): Planned[] {
  const { label, exits } = op;
  return exits.flatMap((from) => {
    const traced = `exit\t${label}\t${from}`;
    if (from === "refused" || !facts.has(traced)) return [];
    return exits.flatMap((to) => {
      const sample = samples.get(`${label}\t${to}`);
      if (to === from || to === "refused" || sample === undefined) return [];
      const fault: Mutant.Fault = { kind: "swap", op: label, from, to, value: JSON.parse(sample) };
      return [{ op, fault, fact: `${from}->${to}`, traced }];
    });
  });
}

/** The empties of an op: each declared exit whose sample has an empty twin. */
function emptiesOf(op: Graph.Line, { facts, samples }: TestTrace.File): Planned[] {
  const { label, exits } = op;
  return exits.flatMap((from) => {
    const traced = `exit\t${label}\t${from}`;
    const sample = samples.get(`${label}\t${from}`);
    if (from === "refused" || !facts.has(traced) || sample === undefined) return [];
    if (emptyOf(JSON.parse(sample)) === none) return [];
    return [{ op, fault: { kind: "empty", op: label, from }, fact: from, traced }];
  });
}

/** The drops of an op: each cell its `writes{}` names (`dispatch.line.set` is `dispatch.line`). */
function dropsOf(op: Graph.Line, { facts }: TestTrace.File): Planned[] {
  const { label, writes } = op;
  const cells = new Set(
    writes.filter((fact) => fact !== unseen).map((fact) => fact.slice(0, fact.lastIndexOf("."))),
  );
  return [...cells].flatMap((cell) => {
    const traced = `write\t${label}\t${cell}`;
    if (!facts.has(traced)) return [];
    return [{ op, fault: { kind: "drop", op: label, cell }, fact: cell, traced }];
  });
}

/**
 * The ops a capsule hook runs, by the `runs{…}` of its hook lines (#72). A hook that runs one
 * inside an op shows in the trace as that op's call.
 */
function hookRunsOf(hooks: readonly Graph.Row[]) {
  const head = "runs{";
  const runs = hooks
    .flatMap(({ parts }) => parts.filter((part) => part.startsWith(head)))
    .flatMap((part) => part.slice(head.length, -1).split(","));
  return new Set(runs.filter((label) => label && label !== unseen));
}

/**
 * The fails of an op: each call its `calls{}` names. A `slot:` call names no op, so each op
 * the trace shows it call that `calls{}` does not name is the slot's, unless a hook line runs
 * it: that call is the hook's, and a hook's fact gets no mutant (ADR 0173 decision 5).
 */
function failsOf(
  op: Graph.Line,
  { facts }: TestTrace.File,
  hookRuns: ReadonlySet<string>,
): Planned[] {
  const { label, calls } = op;
  const head = `call\t${label}\t`;
  const slot = calls.some((call) => call.startsWith(slotMark));
  const callees = [...facts]
    .filter((fact) => fact.startsWith(head))
    .map((fact) => fact.slice(head.length))
    .filter((callee) => calls.includes(callee) || (slot && !hookRuns.has(callee)));
  return callees.map((callee) => ({
    op,
    fault: { kind: "fail", op: label, callee },
    fact: callee,
    traced: `${head}${callee}`,
  }));
}

/** Lines `from` to `to` of a file, both in. */
type Span = { from: number; to: number };

/**
 * The lines a `git diff --unified=0` changed, by path. A hunk that only deletes (`+n,0`)
 * changed the lines on each side of it.
 */
function changedIn(diff: string) {
  const changed = new Map<string, Span[]>();
  let spans: Span[] = [];
  for (const line of diff.split("\n")) {
    if (line.startsWith("+++ ")) changed.set(line.slice(4), (spans = []));
    const hunk = /^@@ -\S+ \+(\d+)(?:,(\d+))? @@/.exec(line);
    if (!hunk) continue;

    const [, start = "", size = "1"] = hunk;
    const from = Number(start);
    const count = Number(size);
    spans.push({ from, to: count ? from + count - 1 : from + 1 });
  }
  return changed;
}

/**
 * What one git command printed, run in the app's folder.
 *
 * @throws `ToolFailed` when it fails: a ref that is no commit, or an app in no repo.
 */
function gitIn(root: string, command: string, args: string[]) {
  const done = spawnSync("git", [command, ...args], {
    cwd: root,
    env: envWith({}),
    encoding: "utf8",
    maxBuffer: 1 << 28,
  });
  const output = `${done.stdout ?? ""}${done.stderr ?? ""}`;
  if (done.status !== 0) raise("ToolFailed", { tool: `git ${command}`, output });
  return done.stdout;
}

/**
 * The ops whose `operation(…)` call has a line changed since `ref`: `git diff <ref>`, the
 * working tree included, with paths from the app's root. A file git does not track yet
 * (`git ls-files --others --exclude-standard`) is changed on every line.
 *
 * @throws `ToolFailed` when `git diff` or `git ls-files` fails.
 */
function opsSince(root: string, ops: Graph.Line[], ref: string) {
  const diff = ["--relative", "--no-prefix", "--no-color", "--unified=0", ref];
  const changed = changedIn(gitIn(root, "diff", diff));
  for (const path of gitIn(root, "ls-files", ["-z", "--others", "--exclude-standard"]).split(
    "\0",
  )) {
    if (path) changed.set(path, [{ from: 1, to: Infinity }]);
  }

  return ops.filter(({ path, line, end }) =>
    (changed.get(path) ?? []).some(({ from, to }) => from <= end && line <= to),
  );
}

/** Each `*.test.*` file of the app: a folder with its own `tinker.json` is another app's. */
function testFiles(root: string) {
  const apps = globSync("*/**/tinker.json", { cwd: root, exclude: isModules }).map(dirname);
  const isOther = (path: string) => isModules(path) || apps.includes(path);
  return globSync("**", { cwd: root, exclude: isOther })
    .map((path) => path.replaceAll("\\", "/"))
    .filter((path) => testFile.test(path))
    .sort();
}

/** The mutants of some ops: one for each fault at a fact of the graph that a test reached. */
function plannedOf(ops: Graph.Line[], all: TestTrace.File, hooks: readonly Graph.Row[]) {
  const hookRuns = hookRunsOf(hooks);
  return ops.flatMap((op) => [
    ...swapsOf(op, all),
    ...emptiesOf(op, all),
    ...dropsOf(op, all),
    ...failsOf(op, all, hookRuns),
  ]);
}

/**
 * A mutant that no test kills, with the test files that reached its fact. The file that reached
 * the fewest facts goes first: it is about the op, so it often fails, and the others then need no
 * run.
 */
function liveOf(
  { op, fault, fact, traced }: Planned,
  traces: ReadonlyMap<string, TestTrace.File>,
  passes: (files: string[], fault: Mutant.Fault) => boolean,
): Pins.Live | undefined {
  const reached = [...traces].filter(([, { facts }]) => facts.has(traced));
  const near = reached.toSorted(([, a], [, b]) => a.facts.size - b.facts.size);
  const files = near.map(([file]) => file);

  const runs = [files.slice(0, 1), files.slice(1)].filter((some) => some.length > 0);
  if (!runs.every((some) => passes(some, fault))) return undefined;
  return { path: op.path, line: op.line, fault, fact, reachedBy: reached.map(([file]) => file) };
}

/**
 * Put one fault at a time at each graph fact a test reached, and run only the test files that
 * reached it (ADR 0173). One run of all the tests says which those are, and there is none when the
 * last green run was of the same code: `tinker check` keeps what its own run reached (ADR 0235).
 * A mutant is killed when a run fails or times out. Only a fact the graph states gets a mutant: a
 * hook's write or call has no line, so it gets none.
 *
 * @throws `BadConfig` for a `tinker.json` it cannot read.
 * @throws `ToolFailed` when `git diff <since>` or `git ls-files` fails.
 */
export function readPins(root: string, { since, tell }: Pins.Options = {}): Pins.Report {
  const { tests } = configOf(root);
  if (!tests) return { kind: "untested" };
  const files = testFiles(root);
  const { ops, hooks } = withTypes(root, (app) => graphOf(app, mayKeep(app)));
  const chosen = since === undefined ? ops : opsSince(root, ops, since);
  if (!chosen.length) {
    return { kind: "ran", mutants: 0, files: files.length, untraced: [], live: [] };
  }

  const run = traceOf(root, tests, tell);
  if ("red" in run) return { kind: "red", output: run.red };
  const traces = new Map(files.map((file) => [file, run.files.get(file) ?? emptyTrace()]));
  const planned = plannedOf(chosen, unionOf(traces.values()), hooks);
  const mutants = planned.length;
  tell?.({ kind: "mutants", mutants, ops: chosen.length });

  const passes = (some: string[], fault: Mutant.Fault) => {
    const env = { TINKER_MUTANT: JSON.stringify(fault) };
    return runTests(root, tests, some, { env, timeout: longest(run.ms) }).passed;
  };
  const start = now();
  const live = planned.flatMap((mutant, index) => {
    const found = liveOf(mutant, traces, passes);
    tell?.({ kind: "mutant", done: index + 1, mutants, ms: now() - start, live: found });
    return found ?? [];
  });
  const untraced = [...traces].flatMap(([file, { facts }]) => (facts.size ? [] : [file]));
  return { kind: "ran", mutants, files: files.length, untraced, live };
}
