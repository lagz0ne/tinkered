import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import type { Project } from "typescript-api/sync";

import { configOf } from "./config";
import type { Altered } from "./graph/altered";
import { Changes } from "./graph/changes";
import { Code } from "./graph/code";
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
import { Flow } from "./graph/flow";
import { HeldState } from "./graph/held-state";
import { state } from "./graph/needs";
import { readFiles } from "./graph/reading";
import type { Reading } from "./graph/reading";
import { schemaOf } from "./graph/schema";
import type { Schema } from "./graph/schema";
import { States } from "./graph/states";
import { boundTags, tagNeed } from "./graph/tag-needs";
import { twiceOf } from "./graph/twice";
import { unusedOf } from "./graph/unused";
import type { Unused } from "./graph/unused";
import { Kept } from "./kept";
import { outsideCounts } from "./outside";
import type { Tools } from "./tools";
import { Trace } from "./typed";
import type { Typed } from "./typed";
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
    isExported: boolean;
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
   * `locks` are the lock lines: one per order in which a call locks two tables or more. An app
   * can turn both off (ADR 0238).
   * `unused` are the units that no entry of the app reaches (ADR 0237): they are in no file.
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
    unused: Unused.Row[];
  };
  /** The part of the graph that a build puts in a server. */
  type Units = Pick<Of, "ops" | "capsules" | "serves" | "twice" | "strays" | "schema" | "pure">;
}

/**
 * Rows by label. Two rows with one label (two capsules with one written label) go by their
 * whole line, so `--write` gives the same file on every run.
 */
function byLabel(a: Graph.Row, b: Graph.Row) {
  if (a.label === b.label) return lineText(a) < lineText(b) ? -1 : 1;
  return a.label < b.label ? -1 : 1;
}

/** What the graph has from outside the code: the schema, and the packages that `tinker.json` says are pure. */
const outsideOf = (root: string) => ({
  schema: schemaOf(root),
  pure: new Set(Object.keys(configOf(root).graph?.pure ?? {})),
});

/** The units of an app with no `tsconfig.json`. */
const noUnits = { ops: [], capsules: [], serves: [], twice: [], strays: [] };

/** The operations of the app, each with its line, and what its files hold beside them. */
function readUnits(typed: Typed.App, project: Project, isKept: boolean) {
  const code = new Code(typed, project, new Trace(typed));
  const kept = new Kept(typed, project, code, isKept);
  const checker = readFiles(typed, project, code, kept);
  const files = kept.paths.flatMap((path) => kept.of(path).own?.of ?? []);

  const read = files.flatMap((file) => file.ops);
  const bound = boundTags(checker, code, kept);
  const held = new HeldState(checker, code, kept);
  const lines = read.map((operation) => lineOf(operation, bound, held));
  const trees: Weight.Trees = new Map(read.map(({ label, tree }) => [label, tree]));
  const scales = new Scales(trees);
  const ops = lines.map((line) => weighed(line, trees, scales)).sort(byLabel);

  const serves = distinct(
    files.flatMap((file) => file.serves),
    lineText,
  ).sort(byLabel);
  const served = servedBy(serves);
  const units = {
    ops,
    capsules: files.flatMap((file) => file.capsules).sort(byLabel),
    serves,
    twice: twiceOf(new Map(ops.map((line) => [line.label, line])), served).sort(byLabel),
    strays: files.flatMap((file) => file.strays),
  };
  return { code, kept, checker, files, read, trees, served, units };
}

/**
 * What a build needs of the graph, read new each time. It leaves out what only `tinker.graph` has,
 * such as the state and lock lines, which take a third of the time (ADR 0233).
 */
export function unitsOf(typed: Typed.App): Graph.Units {
  const { root, project } = typed;
  const units = project && readUnits(typed, project, false).units;
  return { ...(units ?? noUnits), ...outsideOf(root) };
}

/**
 * The app's graph, from its code: one line per operation, sorted by label in code-unit order,
 * the same on every machine, then one line per view, per capsule, per hook and per served address,
 * each sorted by name. `exits` are the words of ADR 0159. With `isKept`, a file that is as it was
 * in the last run, with all that it sees, is not read again (ADR 0224).
 */
export function graphOf(typed: Typed.App, isKept = false): Graph.Of {
  const { root, project } = typed;
  if (!project) {
    return {
      ...noUnits,
      views: [],
      hooks: [],
      marks: [],
      copies: [],
      states: [],
      locks: [],
      outside: [],
      schema: { triggers: [], parents: new Map(), views: new Map() },
      pure: new Set(),
      found: [],
      unused: [],
    };
  }

  const { code, kept, checker, files, read, trees, served, units } = readUnits(
    typed,
    project,
    isKept,
  );
  const scripts = new Map(read.map(({ label, script }) => [label, script]));
  const moves = movesOf(
    { checker, code, kept, flow: new Flow(checker, code, kept) },
    { scripts, ops: units.ops },
    configOf(root).graph?.states === false ? [] : entriesOf(scripts, served),
  );
  const graph = {
    ...units,
    ...outsideOf(root),
    views: files.flatMap((file) => file.views).sort(byLabel),
    hooks: files.flatMap((file) => file.hooks).sort(byLabel),
    marks: files.flatMap((file) => file.marks).sort(byLabel),
    copies: copiesOf(trees).map((label) => ({ path: graphFile, line: 1, label, parts: [] })),
    ...moves,
    outside: outsideRowsOf(typed, kept),
    found: files.flatMap((file) => file.found),
    unused: unusedOf(typed, project, { code, kept, checker }, units.ops),
  };
  kept.save();
  return graph;
}

/**
 * The state and lock lines (ADR 0219). They need how values go through all files of the app, so
 * with no call that starts at a statement, nothing is read for them.
 */
function movesOf(
  app: Altered.App,
  { scripts, ops }: { scripts: ReadonlyMap<string, Reading.Script>; ops: readonly Graph.Line[] },
  entries: readonly string[],
) {
  if (!entries.length) return { states: [], locks: [] };
  const states = new States(new Changes(app, scripts), ops, entries);
  return { states: states.states().sort(byLabel), locks: states.locks().sort(byLabel) };
}

/** One of the items that say the same: the check finds one line for each, not two. */
const distinct = <Item>(items: readonly Item[], say: (item: Item) => string) => [
  ...new Map(items.map((item) => [say(item), item])).values(),
];

/** Each address the serve lines name, and the operation it runs. Two commands may serve one. */
function servedBy(serves: readonly Graph.Row[]) {
  const served = serves.map(({ label, parts: [runs = ""] }) => ({
    address: label.slice(label.indexOf("#") + 1),
    op: runs.slice("runs{".length, -1),
  }));
  return distinct(served, ({ address, op }) => `${address} ${op}`);
}

/** The operations whose call may run a statement: their own code has one, or one they call has. */
function withStatements(scripts: ReadonlyMap<string, Reading.Script>) {
  const all = [...scripts];
  const calls = all.flatMap(([from, { sites }]) => sites.map(({ label: to }) => ({ from, to })));
  const own = all.filter(([, { steps, beside }]) => steps.length + beside.length > 0);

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
  scripts: ReadonlyMap<string, Reading.Script>,
  served: readonly { op: string }[],
) {
  const called = [...scripts].flatMap(([label, { sites }]) =>
    sites.flatMap((site) => (site.isCall && site.label !== label ? [site.label] : [])),
  );
  const inner = new Set(called);
  for (const { op } of served) inner.delete(op);
  const running = withStatements(scripts);
  return [...scripts.keys()].filter((label) => running.has(label) && !inner.has(label));
}

/** One op's line, before its weight: here the app says which of its needs hold. */
function lineOf(
  { holds, tags, tree: _tree, script: _script, ...own }: Reading.Operation,
  bound: ReadonlySet<string>,
  held: HeldState,
): Graph.Line {
  const needs = [
    ...own.needs,
    ...(holds.some(held.isHeldAt) ? [state] : []),
    ...tags.filter((label) => bound.has(label)).map(tagNeed),
  ];
  const line = { ...own, needs: sorted(new Set(needs)) };
  const parts = [
    listed("exits", sorted(line.exits)),
    listed("faults", line.faults),
    listed("reads", line.reads),
    listed("writes", line.writes),
    listed("calls", line.calls),
    listed("uses", line.uses),
    listed("needs", line.needs),
    listed("tables", line.tables),
  ];
  return { ...line, parts };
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
function outsideRowsOf(app: Typed.App, kept: Kept): Graph.Row[] {
  return outsideCounts(app, kept).map(([folder, { files, lines }]) => ({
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
