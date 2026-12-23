import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

import { SyntaxKind } from "typescript-api/ast";
import type {
  ImportSpecifier,
  Node,
  ObjectLiteralElementLike,
  ObjectLiteralExpression,
  SourceFile,
} from "typescript-api/ast";
import {
  isCallExpression,
  isIdentifier,
  isImportDeclaration,
  isMethodDeclaration,
  isNamedImports,
  isObjectLiteralExpression,
  isPropertyAssignment,
  isStringLiteral,
  isVariableDeclaration,
  isVariableStatement,
} from "typescript-api/ast/is";
import { TypeFlags, all } from "typescript-api/sync";
import type { APIRequestGenerator, Checker, Type } from "typescript-api/sync";

import type { Tools } from "./tools";
import { checkerOf, isStringLiteralLike, memberName } from "./typed";
import type { Typed } from "./typed";

export declare namespace Exits {
  /**
   * One way out of an operation, as the type of its `run` declares it. `exit` is an answer's
   * `kind`, `refused` for a hook's refusal, or `value` for every other return.
   */
  type Exit = { path: string; line: number; label: string; exit: string };
  /**
   * One operation of the app, as the checker reads it: where it is, its `run`, and its exits.
   * `line` to `end` are the lines of its `operation(…)` call.
   */
  type Operation = {
    path: string;
    line: number;
    end: number;
    label: string;
    /** The name another file imports it by; none when its file does not export it. */
    name: string | undefined;
    options: ObjectLiteralExpression;
    run: ObjectLiteralElementLike;
    exits: string[];
  };
  /** A file of the app's own code, and its path from the app's root. */
  type File = { path: string; source: SourceFile };
  /**
   * The app's own files, its operations, and the checker that read them: it resolves the names
   * they use.
   */
  type App = { checker: Typed.Checker; files: File[]; operations: Operation[] };
}

/** The exit of a return with no `kind` of its own. */
const plain = "value";

/** A hook's `refuse(payload)`, by the name Core gives its type. */
const refusal = "Refused";

/**
 * The app's own code. The base under `tinker/` is Tinker's, and moves into a package that has
 * its own tests (ADR 0159).
 */
export const appCode = /^(?:src|cmds)\//;

/** A test file declares no exit: its operations are fixtures. */
const testFile = /\.test\.[mc]?tsx?$/;

/** A union's members, or the type alone. */
const partsOf = (type: Type) => (type.isUnionType() ? type.getTypes() : undefined) ?? [type];

function* kindsOf(checker: Checker, type: Type): APIRequestGenerator<string[]> {
  const kind = yield* type.getProperty.gen("kind");
  if (!kind) return [];

  const parts = partsOf(yield* checker.getTypeOfSymbol.gen(kind));
  return parts.every((part) => part.isStringLiteralType()) ? parts.map((part) => part.value) : [];
}

function* exitsOfPart(checker: Checker, part: Type): APIRequestGenerator<string[]> {
  if ((yield* checker.typeToString.gen(part)) === refusal) return ["refused"];
  const kinds = yield* kindsOf(checker, part);
  return kinds.length ? kinds : [plain];
}

/** Each exit of a `run`: a union gives one per member, and a promise gives its value's. */
function* exitsOf(checker: Checker, run: ObjectLiteralElementLike): APIRequestGenerator<string[]> {
  const returned = yield* returnOf(checker, run);
  if (!returned) return [];
  const type = (yield* checker.getAwaitedType.gen(returned)) ?? returned;
  if (type.flags & TypeFlags.Never) return [];

  const exits = yield* all(...partsOf(type).map((part) => exitsOfPart(checker, part)));
  return [...new Set(exits.flat())].sort();
}

/** The names a file imports from a package, by name: `import { a, b as c } from "…"`. */
export function importsOf(source: SourceFile, from: string) {
  return source.statements.flatMap((statement) => {
    if (!isImportDeclaration(statement) || !isStringLiteral(statement.moduleSpecifier)) {
      return [];
    }
    const names = statement.importClause?.namedBindings;
    const named = statement.moduleSpecifier.text === from;
    return named && names && isNamedImports(names) ? [...names.elements] : [];
  });
}

const fromCore = new WeakMap<SourceFile, readonly ImportSpecifier[]>();

/** The names a file imports from Core. Each call of the file asks for them, so it reads them once. */
export function coreImports(source: SourceFile) {
  const known = fromCore.get(source) ?? importsOf(source, "@tinkered/core");
  fromCore.set(source, known);
  return known;
}

/** The name `operation` has in this file, when it comes from Core. */
function coreOperation(source: SourceFile) {
  return coreImports(source).find(
    (element) => (element.propertyName ?? element.name).text === "operation",
  )?.name.text;
}

function member(options: ObjectLiteralExpression, name: string) {
  return options.properties.find((property) => {
    const key = memberName(property);
    return key && isIdentifier(key) && key.text === name;
  });
}

/** The return type of an operation's `run`, written as a property or as a method. */
function* returnOf(
  checker: Checker,
  run: ObjectLiteralElementLike,
): APIRequestGenerator<Type | undefined> {
  if (isMethodDeclaration(run)) {
    const signature = yield* checker.getSignatureFromDeclaration.gen(run);
    return signature && (yield* signature.getReturnType.gen());
  }
  if (!isPropertyAssignment(run)) return undefined;
  const type = yield* checker.getTypeAtLocation.gen(run.initializer);
  const [signature] = yield* type.getCallSignatures.gen();
  return signature && (yield* signature.getReturnType.gen());
}

/** The options of a call of `operation`, when the call has them as a literal. */
function optionsOf(node: Node, operation: string) {
  if (!isCallExpression(node) || !isIdentifier(node.expression)) return undefined;
  const [options] = node.arguments;
  if (node.expression.text !== operation || !options) return undefined;
  return isObjectLiteralExpression(options) ? options : undefined;
}

/** An operation's label, when it is a literal: a tool cannot name a label made at run time. */
export function labelOf(options: ObjectLiteralExpression) {
  const label = member(options, "label");
  if (!label || !isPropertyAssignment(label)) return undefined;
  return isStringLiteralLike(label.initializer) ? label.initializer.text : undefined;
}

/** The name of the `export const` a call is the value of. */
function exportedAs({ parent }: Node) {
  if (!isVariableDeclaration(parent) || !isIdentifier(parent.name)) return undefined;
  const statement = parent.parent.parent;
  const isExport =
    isVariableStatement(statement) &&
    statement.modifiers?.some(({ kind }) => kind === SyntaxKind.ExportKeyword);
  return isExport ? parent.name.text : undefined;
}

/** The operations a file writes, in the order they end; their exits are asked later. */
function operationsIn(source: SourceFile, path: string) {
  const operation = coreOperation(source);
  const found: Omit<Exits.Operation, "exits">[] = [];
  if (!operation) return found;

  const visit = (node: Node) => {
    node.forEachChild(visit);
    const options = optionsOf(node, operation);
    const label = options && labelOf(options);
    const run = options && member(options, "run");
    if (!label || !run) return;

    const line = source.getLineAndCharacterOfPosition(node.getStart()).line + 1;
    const end = source.getLineAndCharacterOfPosition(node.getEnd()).line + 1;
    found.push({ path, line, end, label, name: exportedAs(node), options, run });
  };
  visit(source);
  return found;
}

/**
 * The app's own files and its operations, read with the types of the app's own `tsconfig.json`.
 * An app with no `tsconfig.json` has none. Only an app file's tree is fetched from TS 7.
 */
export function readOperations(app: Typed.App): Exits.App | undefined {
  const { root, project, held } = app;
  if (!project) return undefined;

  const files = [...held].flatMap((name): Exits.File[] => {
    const path = relative(root, name).replaceAll("\\", "/");
    if (!appCode.test(path) || testFile.test(path)) return [];
    const source = project.program.getSourceFile(name);
    return source && !source.isDeclarationFile ? [{ path, source }] : [];
  });
  const checker = checkerOf(
    app,
    project,
    files.map(({ source }) => source),
  );
  const found = files.flatMap(({ path, source }) => operationsIn(source, path));
  const exits = checker.inRounds(found, (each, { run }) => exitsOf(each, run));
  const operations = found.map((each, at) => ({ ...each, exits: exits[at] ?? [] }));
  return { checker, files, operations };
}

/** Where a page test leaves its store's text: one `.json` file a test file, under the app. */
export const pageExits = ".tinker/exits";

/** The exits of one page file: the keys of the store's JSON object. */
function keysIn(path: string) {
  const counts: unknown = JSON.parse(readFileSync(path, "utf8"));
  return typeof counts === "object" && counts !== null ? Object.keys(counts) : [];
}

/**
 * The exits a test run reached. The `exits` capsule wrote `file`: one `label<tab>exit` a line.
 * A page test wrote its store's JSON to a file in `pageExits`.
 */
function reachedIn(root: string, file: string) {
  const folder = join(root, pageExits);
  const pages = existsSync(folder) ? readdirSync(folder) : [];
  const lines = existsSync(file) ? readFileSync(file, "utf8").split("\n") : [];

  return new Set([...lines, ...pages.flatMap((name) => keysIn(join(folder, name)))]);
}

const said: Readonly<Record<string, string>> = {
  refused: "refuses",
  [plain]: "returns",
};

/**
 * The plain returns a run reached by its data: a run writes its answer's `kind`, and a
 * `kind: string` field is data, not an exit the op declares. Such a line reaches `value` (#74).
 */
function plainByData(reached: ReadonlySet<string>, declared: readonly Exits.Exit[]) {
  const kinds = new Set(declared.map(({ label, exit }) => `${label}\t${exit}`));
  const labels = [...reached].filter((line) => !kinds.has(line)).map((line) => line.split("\t")[0]);
  return new Set(labels.map((label) => `${label}\t${plain}`));
}

/** A test's call, as the capsule wrote it: what it called, its exit, and its test line. */
type Call = { label: string; exit: string; at: string };

/** A way to a test's call: its id, and the labels of the runs between. */
type Way = { key: string; between: string[] };

/**
 * A run below a test's call: by the run above (`under`, keyed by the call's id) or by the
 * execution id it holds (`serve`, keyed by that id). `id` is the run's own id.
 */
type Below = Way & { by: "under" | "serve"; label: string; exit: string; id: string };

/**
 * A run's write set and how it names its test (ADR 0197): `run` is its line of `effects.tsv`.
 * `at` is the test line of the test's call above it; `key` and `id` are the execution id a
 * run of its chain holds, and that run's own id, for `servedBy`.
 */
type Tested = { run: string; at: string };
type Served = { run: string; key: string; id: string };

/**
 * The capsule's reads lines (ADR 0176): calls by id, ids read, the ways to each call that holds
 * an execution id, the place where each such call ends, and the runs below. `tests` is the test
 * line of each test's call that holds an execution id, judged or not; `tested` and `served`
 * tie write sets to tests (ADR 0197).
 */
type Reads = {
  calls: Map<string, Call>;
  read: Set<string>;
  ids: Map<string, Map<string, Way>>;
  ends: Map<string, number>;
  runs: Below[];
  tests: Map<string, string>;
  tested: Tested[];
  served: Served[];
};

const listOf = (text: string) => (text ? text.split(",") : []);

/** How each kind of line goes into the reads: its fields after the kind. */
const readers: Readonly<Record<string, (reads: Reads, fields: string[]) => void>> = {
  call: ({ calls }, [id = "", label = "", exit = "", at = ""]) => {
    calls.set(id, { label, exit, at });
  },
  read: ({ read }, [id = ""]) => {
    read.add(id);
  },
  id: ({ ids, tests }, [key = "", execution = "", between = "", at = ""]) => {
    const ways = ids.get(execution) ?? new Map<string, Way>();
    ids.set(execution, ways.set(key, { key, between: listOf(between) }));
    if (at) tests.set(key, at);
  },
  end: ({ ends }, [key = "", at = ""]) => {
    ends.set(key, Number(at));
  },
  under: ({ runs }, [key = "", label = "", exit = "", between = "", id = ""]) => {
    runs.push({ by: "under", key, label, exit, between: listOf(between), id });
  },
  serve: ({ runs }, [key = "", label = "", exit = "", between = "", id = ""]) => {
    runs.push({ by: "serve", key, label, exit, between: listOf(between), id });
  },
  tested: ({ tested }, [label = "", exit = "", cells = "", at = ""]) => {
    tested.push({ run: `${label}\t${exit}\t${cells}`, at });
  },
  served: ({ served }, [label = "", exit = "", cells = "", key = "", id = ""]) => {
    served.push({ run: `${label}\t${exit}\t${cells}`, key, id });
  },
};

function readsOf(lines: readonly string[]) {
  const reads: Reads = {
    calls: new Map(),
    read: new Set(),
    ids: new Map(),
    ends: new Map(),
    runs: [],
    tests: new Map(),
    tested: [],
    served: [],
  };
  for (const line of lines) {
    const [kind = "", ...fields] = line.split("\t");
    readers[kind]?.(reads, fields);
  }
  return reads;
}

/**
 * The test's call a run below answers, when the run is judged: the call and the runs between
 * are no op of the graph (else it is an inner run, ADR 0176 point 6), and its exit is the
 * call's (point 3).
 */
function callOf(reads: Reads, ops: ReadonlySet<string>, run: Below) {
  const way =
    run.by === "under" ? { key: run.key, between: [] } : servedBy(reads, run, reads.calls);
  const call = way && reads.calls.get(way.key);
  if (!way || !call) return undefined;

  const inner = [call.label, ...way.between, ...run.between].some((label) => ops.has(label));
  return !inner && call.exit === run.exit ? way.key : undefined;
}

/** A run id's parts: the process it ran in, and its place in that process's order. */
function placeIn(id: string) {
  const at = id.lastIndexOf(":");
  return { session: id.slice(0, at), place: Number(id.slice(at + 1)) };
}

/**
 * The way to the call a server run answers, among `calls`. For the reads check those are the
 * calls with a `call` line: a run with none is no test's call, and an in-process fetch makes one
 * that holds the id too. A call in the run's own process counts only
 * while it is open when the server run starts: a seeded random gives each scope the same ids,
 * so an ended call may hold the id of a later one. With no call in the run's process (a server in
 * another one), the one call that holds the id. Not exactly one: no call (ADR 0176 point 3).
 */
function servedBy(
  { ids, ends }: Reads,
  run: Pick<Below, "key" | "id">,
  calls: ReadonlyMap<string, unknown>,
) {
  const ways = [...(ids.get(run.key)?.values() ?? [])].filter(({ key }) => calls.has(key));
  const own = placeIn(run.id);
  const near = ways.filter(({ key }) => placeIn(key).session === own.session);
  if (!near.length) return ways.length === 1 ? ways.at(0) : undefined;

  const open = near.filter(({ key }) => {
    const { place } = placeIn(key);
    const end = ends.get(key) ?? Infinity;
    return place < own.place && own.place < end;
  });
  return open.length === 1 ? open.at(0) : undefined;
}

/** A test line, as a key that sorts by path, then by line number. */
const byLine = (at: string) => at.replace(/\d+$/, (line) => line.padStart(8, "0"));

/** Test lines sorted by path, then by line number, each once: `a.test.ts:9` before `:10`. */
export const sortedLines = (at: Iterable<string>) =>
  [...new Set(at)].sort((a, b) => byLine(a).localeCompare(byLine(b)));

/** What a finding of the reads check says: the exits stage's last line asks for it by these. */
export const unreadWhat = "no test reads the answer";

/** The finding for an exit no test read: it names the first test line that called it. */
function unreadAt({ path, line, label, exit }: Exits.Exit, at: string[]): Tools.Found {
  const [first] = sortedLines(at);
  const how = said[exit] ?? `answers \`${exit}\``;
  const what = `\`${label}\` ${how}, and ${unreadWhat} (${first})`;
  return { path, line, rule: "tinker/exit", what };
}

/**
 * A finding for each exit a test's call reached that no test read (ADR 0176). A judged run is a
 * test's call, or a run below one that `callOf` gives a call. An exit the op does not declare
 * is its plain return, as the effects read it.
 */
export function unread(lines: readonly string[], declared: Exits.Exit[]): Tools.Found[] {
  const reads = readsOf(lines);
  const ops = new Set(declared.map(({ label }) => label));
  const exits = new Map(declared.map((exit) => [`${exit.label}\t${exit.exit}`, exit]));

  const judged = new Map<Exits.Exit, string[]>();
  const judge = (label: string, exit: string, id: string) => {
    const one = exits.get(`${label}\t${exit}`) ?? exits.get(`${label}\t${plain}`);
    if (one) judged.set(one, [...(judged.get(one) ?? []), id]);
  };
  for (const [id, { label, exit }] of reads.calls) judge(label, exit, id);
  for (const run of reads.runs) {
    const id = callOf(reads, ops, run);
    if (id) judge(run.label, run.exit, id);
  }

  return [...judged].flatMap(([exit, ids]) =>
    ids.some((id) => reads.read.has(id))
      ? []
      : [
          unreadAt(
            exit,
            ids.map((id) => reads.calls.get(id)?.at ?? ""),
          ),
        ],
  );
}

/**
 * The test line each run's write set goes with (ADR 0197), by the run's line of `effects.tsv`.
 * A run under a test's call names that call's line. A server run names the call its execution
 * id links, by the reads check's own rule (`servedBy`), among every test's call that holds the
 * id: a call whose answer is a plain value names its test too. A run with no test's call is in
 * no pair.
 */
export function testLinesOf(lines: readonly string[]) {
  const reads = readsOf(lines);
  const served = reads.served.flatMap(({ run, key, id }) => {
    const at = reads.tests.get(servedBy(reads, { key, id }, reads.tests)?.key ?? "");
    return at ? [{ run, at }] : [];
  });
  return [...reads.tested, ...served];
}

/** A finding for each exit in `declared` that no test reached. */
export function unreached(root: string, file: string, declared: Exits.Exit[]): Tools.Found[] {
  const reached = reachedIn(root, file);
  const byData = plainByData(reached, declared);

  return declared
    .filter(({ label, exit }) => !reached.has(`${label}\t${exit}`))
    .filter(({ label, exit }) => !byData.has(`${label}\t${exit}`))
    .map(({ path, line, label, exit }) => ({
      path,
      line,
      rule: "tinker/exit",
      what: `\`${label}\` ${said[exit] ?? `answers \`${exit}\``}, and no test reaches it`,
    }));
}
