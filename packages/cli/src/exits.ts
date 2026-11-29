import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

import ts from "typescript-api";

import type { Tools } from "./tools";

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
    options: ts.ObjectLiteralExpression;
    run: ts.ObjectLiteralElementLike;
    exits: string[];
  };
  /** A file of the app's own code, and its path from the app's root. */
  type File = { path: string; source: ts.SourceFile };
  /**
   * The app's own files, its operations, and the checker that read them: it resolves the names
   * they use.
   */
  type App = { checker: ts.TypeChecker; files: File[]; operations: Operation[] };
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

function kindsOf(checker: ts.TypeChecker, type: ts.Type) {
  const kind = type.getProperty("kind");
  if (!kind) return [];

  const of = checker.getTypeOfSymbol(kind);
  const parts = of.isUnion() ? of.types : [of];
  return parts.every((part) => part.isStringLiteral()) ? parts.map((part) => part.value) : [];
}

/** Each exit a return type holds: a union gives one per member, and a promise gives its value's. */
function exitsOf(checker: ts.TypeChecker, returned: ts.Type) {
  const type = checker.getAwaitedType(returned) ?? returned;
  if (type.flags & ts.TypeFlags.Never) return [];

  const exits = new Set<string>();
  for (const part of type.isUnion() ? type.types : [type]) {
    if (checker.typeToString(part) === refusal) {
      exits.add("refused");
      continue;
    }
    const kinds = kindsOf(checker, part);
    for (const kind of kinds.length ? kinds : [plain]) exits.add(kind);
  }
  return [...exits].sort();
}

/** The names a file imports from a package, by name: `import { a, b as c } from "…"`. */
export function importsOf(source: ts.SourceFile, from: string) {
  return source.statements.flatMap((statement) => {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) {
      return [];
    }
    const names = statement.importClause?.namedBindings;
    const named = statement.moduleSpecifier.text === from;
    return named && names && ts.isNamedImports(names) ? [...names.elements] : [];
  });
}

/** The names a file imports from Core. */
export const coreImports = (source: ts.SourceFile) => importsOf(source, "@tinkered/core");

/** The name `operation` has in this file, when it comes from Core. */
function coreOperation(source: ts.SourceFile) {
  return coreImports(source).find(
    (element) => (element.propertyName ?? element.name).text === "operation",
  )?.name.text;
}

function member(options: ts.ObjectLiteralExpression, name: string) {
  return options.properties.find(
    (property) => property.name && ts.isIdentifier(property.name) && property.name.text === name,
  );
}

/** The return type of an operation's `run`, written as a property or as a method. */
function returnOf(checker: ts.TypeChecker, run: ts.ObjectLiteralElementLike) {
  if (ts.isMethodDeclaration(run)) {
    return checker.getSignatureFromDeclaration(run)?.getReturnType();
  }
  if (!ts.isPropertyAssignment(run)) return undefined;
  return checker.getTypeAtLocation(run.initializer).getCallSignatures()[0]?.getReturnType();
}

/** The options of a call of `operation`, when the call has them as a literal. */
function optionsOf(node: ts.Node, operation: string) {
  if (!ts.isCallExpression(node) || !ts.isIdentifier(node.expression)) return undefined;
  const [options] = node.arguments;
  if (node.expression.text !== operation || !options) return undefined;
  return ts.isObjectLiteralExpression(options) ? options : undefined;
}

/** An operation's label, when it is a literal: a tool cannot name a label made at run time. */
export function labelOf(options: ts.ObjectLiteralExpression) {
  const label = member(options, "label");
  if (!label || !ts.isPropertyAssignment(label)) return undefined;
  return ts.isStringLiteralLike(label.initializer) ? label.initializer.text : undefined;
}

function operationsIn(checker: ts.TypeChecker, source: ts.SourceFile, path: string) {
  const operation = coreOperation(source);
  const found: Exits.Operation[] = [];
  if (!operation) return found;

  const visit = (node: ts.Node) => {
    ts.forEachChild(node, visit);
    const options = optionsOf(node, operation);
    const label = options && labelOf(options);
    const run = options && member(options, "run");
    if (!label || !run) return;

    const returned = returnOf(checker, run);
    const line = source.getLineAndCharacterOfPosition(node.getStart()).line + 1;
    const end = source.getLineAndCharacterOfPosition(node.getEnd()).line + 1;
    const exits = returned ? exitsOf(checker, returned) : [];
    found.push({ path, line, end, label, options, run, exits });
  };
  visit(source);
  return found;
}

/**
 * The app's own files and its operations, read with the types of the app's own `tsconfig.json`.
 * An app with no `tsconfig.json` has none.
 */
export function readOperations(root: string): Exits.App | undefined {
  const config = join(root, "tsconfig.json");
  if (!existsSync(config)) return undefined;

  const parsed = ts.getParsedCommandLineOfConfigFile(
    config,
    {},
    { ...ts.sys, onUnRecoverableConfigFileDiagnostic: () => undefined },
  );
  if (!parsed) return undefined;
  const program = ts.createProgram(parsed.fileNames, parsed.options);
  const checker = program.getTypeChecker();

  const files = program.getSourceFiles().flatMap((source): Exits.File[] => {
    const path = relative(root, source.fileName).replaceAll("\\", "/");
    if (source.isDeclarationFile || !appCode.test(path) || testFile.test(path)) return [];
    return [{ path, source }];
  });
  const operations = files.flatMap(({ path, source }) => operationsIn(checker, source, path));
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
 * The capsule's reads lines (ADR 0176): calls by id, ids read, the ways to each call that holds
 * an execution id, the place where each such call ends, and the runs below.
 */
type Reads = {
  calls: Map<string, Call>;
  read: Set<string>;
  ids: Map<string, Map<string, Way>>;
  ends: Map<string, number>;
  runs: Below[];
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
  id: ({ ids }, [key = "", execution = "", between = ""]) => {
    const ways = ids.get(execution) ?? new Map<string, Way>();
    ids.set(execution, ways.set(key, { key, between: listOf(between) }));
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
};

function readsOf(lines: readonly string[]) {
  const reads: Reads = {
    calls: new Map(),
    read: new Set(),
    ids: new Map(),
    ends: new Map(),
    runs: [],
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
  const way = run.by === "under" ? { key: run.key, between: [] } : servedBy(reads, run);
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
 * The way to the call a server run answers. A run with no `call` line is no test's call: an
 * in-process fetch makes one that holds the id too. A call in the run's own process counts only
 * while it is open when the server run starts: a seeded random gives each scope the same ids,
 * so an ended call may hold the id of a later one. With no call in the run's process (a server in
 * another one), the one call that holds the id. Not exactly one: no call (ADR 0176 point 3).
 */
function servedBy({ ids, ends, calls }: Reads, run: Below) {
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

/** What a finding of the reads check says: the exits stage's last line asks for it by these. */
export const unreadWhat = "no test reads the answer";

/** The finding for an exit no test read: it names the first test line that called it. */
function unreadAt({ path, line, label, exit }: Exits.Exit, at: string[]): Tools.Found {
  const [first] = at.sort((a, b) => byLine(a).localeCompare(byLine(b)));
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
