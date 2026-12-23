import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { isCallExpression } from "typescript-api/ast/is";
import type { Symbol as TsSymbol } from "typescript-api/sync";

import { configOf } from "./config";
import { readOperations } from "./exits";
import type { Exits } from "./exits";
import { capsuleRowsIn } from "./graph/capsules";
import { Changes } from "./graph/changes";
import {
  apart,
  formatOf,
  graphFile,
  graphFormat,
  linesIn,
  lineText,
  listed,
  sorted,
  unseen,
} from "./graph/file";
import { HeldState } from "./graph/held-state";
import { hookRowsIn } from "./graph/hooks";
import { needsOf } from "./graph/needs";
import { factsOf, faultsIn } from "./graph/reader";
import { schemaOf } from "./graph/schema";
import type { Schema } from "./graph/schema";
import { serveRowsIn } from "./graph/serves";
import { States } from "./graph/states";
import { straysIn } from "./graph/strays";
import { hasKeys, readText, sqlNeeds, tableFacts, tablesOf } from "./graph/tables";
import type { Tables } from "./graph/tables";
import { boundTags, tagNeeds } from "./graph/tag-needs";
import { twiceOf } from "./graph/twice";
import { dependsOf, usesOf } from "./graph/uses";
import { viewsIn } from "./graph/views";
import { marksIn } from "./marks";
import { findModuleState } from "./module-state";
import { outsideCounts } from "./outside";
import { findSpreads } from "./spread";
import type { Tools } from "./tools";
import type { Typed } from "./typed";
import { findWatches } from "./watch";
import { copiesOf, Scales, treeText } from "./weight";
import type { Weight } from "./weight";

export { graphFile, graphFileText, graphFormat, graphText, unseen } from "./graph/file";
export { slotMark } from "./graph/deps";

export declare namespace Graph {
  /**
   * One line of the graph file, where it is in the code: its name, then its parts. A view's
   * name is two words: `view src/home.tsx#SignIn`; a hook's too: `hook tap#run`.
   */
  type Row = { path: string; line: number; label: string; parts: string[] };
  /**
   * One line of the graph: an operation, where it is, and its facts. `parts` are `exits{…}`,
   * `faults{…}`, `reads{…}`, `writes{…}`, `calls{…}` and `uses{…}`, in that order. A
   * fact is never a judgement: the reader of the line judges it (ADR 0161, amended). `writes`,
   * `calls` and `uses` are those facts, sorted, for the graph rules (ADR 0167, amended).
   * `faults` are the faults its calls of a contract member can end with, sorted. `end` is the
   * last line of its `operation(…)` call. `keyed` says that a drizzle set names its columns.
   */
  type Line = Row & {
    end: number;
    name: string | undefined;
    reads: string[];
    sql: string | undefined;
    keyed: boolean;
    exits: string[];
    faults: string[];
    writes: string[];
    calls: string[];
    uses: string[];
    needs: string[];
    tables: string[];
  };
  /**
   * The app's graph: a line per operation, then a line per view, then a line per capsule, then a
   * line per capsule hook. A view line's `parts` are `reads{…}` and `runs{…}`; a capsule line's
   * are `exports{…}`, `governs{…}`, `config{…}` and `hooks{…}` (ADR 0187); a hook line's are
   * `reads{…}`, `writes{…}`, `runs{…}`, `wraps{…}` and `uses{…}` (#72). No graph rule reads a
   * view, a capsule or a hook line.
   * `serves` are the serve lines (ADR 0218): one per address an rpc capsule runs, in the file
   * that installs it: `runs{…}`, `onStart{…}`, `onSuccess{…}`, `onError{…}`, `onFinish{…}` and
   * `retry{…}`. The hook lists keep the order they run.
   * `marks` are the mark lines (ADR 0178): a line per fact of a marker on a unit, with no parts
   * of its own, since the whole line is its name.
   * `strays` are the writes to a table outside an operation, by place: they are in no file. Their
   * `parts` are the tables.
   * `schema` is what the database does by itself: it is in no file.
   * `found` are the findings read with the same types: `tinker/loose-watch` (#83) and
   * `tinker/unit-spread` (#91), and `tinker/module-state` (#88).
   * `copies` are the copy lines (ADR 0186): a subtree of op trees in two places or more. The
   * whole line is its name.
   * `states` are the state lines (ADR 0219): one per change of a status column, `where{…}`,
   * `locked{…}`, `check{…}` and `by{…}` for the operations that make it, by where their guard is.
   * `locks` are the lock lines: one per order in which a call locks two tables or more.
   * `outside` are the lines that end the graph: one per top-level folder with code outside
   * `src/`, `cmds/` and `tinker/` (ADR 0186). They show with no other line too: an app with all
   * its code in `lib/` needs a `tinker.graph`. A finding on one points at `tinker.graph`.
   */
  type Of = {
    ops: Line[];
    views: Row[];
    capsules: Row[];
    hooks: Row[];
    serves: Row[];
    marks: Row[];
    copies: Row[];
    twice: Row[];
    states: Row[];
    locks: Row[];
    outside: Row[];
    strays: Row[];
    schema: Schema.Own;
    pure: ReadonlySet<string>;
    found: Tools.Found[];
  };
}

/**
 * Rows by label. Two rows with one label (two capsules with one written label) go by their
 * whole line, so `--write` gives the same file on every run.
 */
function byLabel(a: Graph.Row, b: Graph.Row) {
  if (a.label === b.label) return lineText(a) < lineText(b) ? -1 : 1;
  return a.label < b.label ? -1 : 1;
}

/**
 * The app's graph, from its code: one line per operation, sorted by label in code-unit order,
 * the same on every machine, then one line per view, per capsule, per hook and per served address,
 * each sorted by name. `exits` are the words of ADR 0159.
 */
export function graphOf(typed: Typed.App): Graph.Of {
  const { root } = typed;
  const app = readOperations(typed);
  if (!app) {
    return {
      ops: [],
      views: [],
      capsules: [],
      hooks: [],
      serves: [],
      marks: [],
      copies: [],
      twice: [],
      states: [],
      locks: [],
      outside: [],
      strays: [],
      schema: { triggers: [], parents: new Map(), views: new Map() },
      pure: new Set(),
      found: [],
    };
  }

  app.checker.askTypes(app.operations.map(({ run }) => run));
  const bound = boundTags(app.checker, app.files);
  const sources = app.files.map(({ source }) => source);
  const held = new HeldState(app.checker, sources);
  const depends = app.checker.inRounds(app.operations, dependsOf);
  const read = app.operations.map((operation, at) =>
    opLineOf(app.checker, operation, { bound, held, depends: depends[at] ?? [] }),
  );
  const scripts = new Map(read.map(({ line, script }) => [line.label, script]));
  const trees: Weight.Trees = new Map(read.map(({ line, tree }) => [line.label, tree]));
  const scales = new Scales(trees);
  const ops = read.map(({ line }) => weighed(line, trees, scales));
  const views = app.files.flatMap((file) => viewsIn(app.checker, file));
  const capsules = app.files.flatMap((file) => capsuleRowsIn(app.checker, file));
  const hooks = app.files.flatMap((file) => hookRowsIn(app.checker, file));
  const serves = app.files.flatMap((file) => serveRowsIn(app.checker, file));
  const marks = app.files.flatMap((file) => marksIn(app.checker, root, file));
  const entries = entriesOf(scripts, servedBy(serves));
  const states = new States(new Changes(app.checker, sources, scripts), ops, entries);
  const found = [
    ...findWatches(app.checker, app.files),
    ...findSpreads(app.checker, app.files),
    ...findModuleState(app.checker, app.files),
  ];
  return {
    ops: ops.sort(byLabel),
    views: views.sort(byLabel),
    capsules: capsules.sort(byLabel),
    hooks: hooks.sort(byLabel),
    serves: serves.sort(byLabel),
    marks: marks.sort(byLabel),
    copies: copiesOf(trees).map((label) => ({ path: graphFile, line: 1, label, parts: [] })),
    twice: twiceOf(new Map(ops.map((line) => [line.label, line])), servedBy(serves)).sort(byLabel),
    states: states.states().sort(byLabel),
    locks: states.locks().sort(byLabel),
    outside: outsideRowsOf(typed),
    strays: straysIn(app.checker, app.files, app.operations),
    schema: schemaOf(root),
    pure: new Set(Object.keys(configOf(root).graph?.pure ?? {})),
    found,
  };
}

/** Each address the serve lines name, and the operation it runs. */
const servedBy = (serves: readonly Graph.Row[]) =>
  serves.map(({ label, parts: [runs = ""] }) => ({
    address: label.slice(label.indexOf("#") + 1),
    op: runs.slice("runs{".length, -1),
  }));

/** The operations whose call may run a statement: their own code has one, or one they call has. */
function withStatements(scripts: ReadonlyMap<string, Changes.Script>) {
  const all = [...scripts];
  const calls = all.flatMap(([from, { sites }]) => [...sites.values()].map((to) => ({ from, to })));
  const own = all.filter(([, { steps, beside }]) => steps.size + beside.length > 0);

  const found = new Set(own.map(([label]) => label));
  for (const label of found) {
    for (const { from, to } of calls) if (to === label) found.add(from);
  }
  return found;
}

/**
 * The operations a call starts at: an address runs it, or no code of another one calls it. One
 * that runs no statement changes no status and locks no table.
 */
function entriesOf(
  scripts: ReadonlyMap<string, Changes.Script>,
  served: readonly { op: string }[],
) {
  const called = [...scripts].flatMap(([label, { sites }]) =>
    [...sites].flatMap(([site, op]) => (isCallExpression(site) && op !== label ? [op] : [])),
  );
  const inner = new Set(called);
  for (const { op } of served) inner.delete(op);
  const running = withStatements(scripts);
  return [...scripts.keys()].filter((label) => running.has(label) && !inner.has(label));
}

/** Whether a statement is in the code of a run itself, not in a plain function that it calls. */
const isIn = (run: Exits.Operation["run"], { at }: Tables.Step) =>
  at.getSourceFile() === run.getSourceFile() && at.pos >= run.pos && at.end <= run.end;

/** Each statement of a run by its call: a call of SQL text may do more than one thing. */
function stepsBy(steps: readonly Tables.Step[]): Changes.Script["steps"] {
  const byCall = new Map<Tables.Step["at"], Tables.Step[]>();
  for (const step of steps) byCall.set(step.at, [...(byCall.get(step.at) ?? []), step]);
  return byCall;
}

/** What the lines of all operations share, and the deps of this one. */
type Known = { bound: ReadonlySet<string>; held: HeldState; depends: readonly TsSymbol[] };

/** One op's line, before its weight, its own tree, and what a walk of its code needs. */
function opLineOf(
  checker: Typed.Checker,
  operation: Exits.Operation,
  { bound, held, depends }: Known,
) {
  const { facts, tree, sites } = factsOf(checker, operation, depends);
  const { path, line, end, label, name, exits } = operation;
  const faults = faultsIn(facts);
  const writes = sorted(facts.writes);
  const calls = sorted(facts.calls);
  const uses = sorted(usesOf(checker, operation, depends));
  const own = needsOf(checker, operation, held);
  const steps = tablesOf(checker, operation, own.helpers);
  const needs = sorted([
    ...own.needs,
    ...sqlNeeds(checker, steps),
    ...tagNeeds(checker, operation, depends, bound),
  ]);
  const tables = sorted(tableFacts(steps));

  const parts = [
    listed("exits", sorted(exits)),
    listed("faults", faults),
    listed("reads", sorted(facts.reads)),
    listed("writes", writes),
    listed("calls", calls),
    listed("uses", uses),
    listed("needs", needs),
    listed("tables", tables),
  ];
  return {
    line: {
      path,
      line,
      end,
      label,
      name,
      exits,
      faults,
      parts,
      reads: sorted(facts.reads),
      sql: readText(checker, steps),
      keyed: hasKeys(steps),
      writes,
      calls,
      uses,
      needs,
      tables,
    },
    tree,
    script: {
      operation,
      sites,
      steps: stepsBy(steps.filter((step) => isIn(operation.run, step))),
      beside: steps.filter((step) => !isIn(operation.run, step)),
    },
  };
}

/** The numbers after an op's tree, in the order the line prints them (ADR 0186). */
const sums = ["own", "depth", "reach", "weight"] as const;

/**
 * An op's line with its tree, its own weight, and its facts through its calls (ADR 0186):
 * `tree{…}`, `own{n}`, `depth{n}`, `reach{n}`, `weight{n}`. A `run` the graph cannot see gives
 * `?` for each.
 */
function weighed(line: Graph.Line, trees: Weight.Trees, scales: Scales): Graph.Line {
  const tree = trees.get(line.label);
  const sum = scales.sumOf(line.label);
  const facts = sums.map((name) => `${name}{${sum ? sum[name] : unseen}}`);
  return { ...line, parts: [...line.parts, `tree{${tree ? treeText(tree) : unseen}}`, ...facts] };
}

/**
 * The lines that end the graph: one per top-level folder with code outside the three the graph
 * reads (ADR 0186). No graph rule reads them: they are facts for the reader of the diff.
 */
function outsideRowsOf(app: Typed.App): Graph.Row[] {
  return outsideCounts(app).map(([folder, { files, lines }]) => ({
    path: graphFile,
    line: 1,
    label: `outside ${folder}`,
    parts: [`files{${files}}`, `lines{${lines}}`],
  }));
}

/** A part's name: the word before its `{`, so `faults{}` is `faults`. */
const nameOf = (part: string) => part.split("{")[0];

/**
 * What a code line says that the file's line does not, part by part name (#68): a missing
 * part is one difference, and it does not shift the parts after it.
 */
function changed(code: string[], file: string[]) {
  const said = new Map(file.map((part) => [nameOf(part), part]));
  const differ = code.flatMap((part) => {
    const filed = said.get(nameOf(part)) ?? "nothing";
    said.delete(nameOf(part));
    return part === filed ? [] : [`${part}, ${graphFile} says ${filed}`];
  });
  const extra = [...said].map(([name, part]) => `no ${name}, ${graphFile} says ${part}`);
  return [...differ, ...extra];
}

/**
 * A `tinker/graph` finding for each line where `code`, the graph `graphOf` read, and
 * `tinker.graph` differ (ADR 0161). A code line points at its operation or its view; a line
 * only the file has points at the file. An app with no line needs no file.
 */
export function graphFindings(root: string, code: Graph.Row[]): Tools.Found[] {
  const path = join(root, graphFile);
  const rule = "tinker/graph";
  if (!existsSync(path)) {
    const what = `there is no ${graphFile}: run \`tinker graph --write\` and commit it`;
    return code.length ? [{ path: graphFile, line: 1, rule, what }] : [];
  }

  const text = readFileSync(path, "utf8");
  const format = formatOf(text);
  if (format !== graphFormat) {
    const has = `${graphFile} has format ${format}; this CLI writes format ${graphFormat}`;
    const what = `${has}: run \`tinker graph --write\`, read the diff, and commit it`;
    return [{ path: graphFile, line: 1, rule, what }];
  }

  const file = linesIn(text);
  const found = apart(code).flatMap(({ path, line, label, parts }): Tools.Found[] => {
    const said = file.get(label);
    file.delete(label);
    const diff = said ? changed(parts, said.parts) : [`not in ${graphFile}`];
    return diff.length ? [{ path, line, rule, what: `${label}: ${diff.join("; ")}` }] : [];
  });
  const gone = [...file].map(([label, { line }]) => ({
    path: graphFile,
    line,
    rule,
    what: `${label}: in ${graphFile}, not in the code`,
  }));
  return [...found, ...gone];
}
