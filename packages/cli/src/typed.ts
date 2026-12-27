import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, relative } from "node:path";

import { version, versionMajorMinor } from "typescript-api";
import type {
  CallExpression,
  Expression,
  Identifier,
  NoSubstitutionTemplateLiteral,
  Node,
  ObjectLiteralElementLike,
  PropertyName,
  ScriptKind,
  SourceFile,
  StringLiteral,
} from "typescript-api/ast";
import {
  isCallExpression,
  isExportSpecifier,
  isExpressionWithTypeArguments,
  isIdentifier,
  isImportClause,
  isImportSpecifier,
  isJsxClosingElement,
  isNoSubstitutionTemplateLiteral,
  isPropertyAccessExpression,
  isPropertyAssignment,
  isShorthandPropertyAssignment,
  isSpreadAssignment,
  isStringLiteral,
  isTypeNode,
} from "typescript-api/ast/is";
import { API, SymbolFlags } from "typescript-api/sync";
import type {
  APIRequestGenerator,
  Checker as TsChecker,
  NodeHandle,
  Project,
  Symbol as TsSymbol,
  Type,
} from "typescript-api/sync";

import { withPipes } from "./bun-pipes";
import type { Check } from "./check";
import { configOf } from "./config";
import { raise } from "./errors";

export declare namespace Typed {
  /**
   * The app as TS 7 reads it, for one run (ADR 0190). `project` is the app's `tsconfig.json`,
   * when it has one; `held` are the files its program holds, by full path. `config` is
   * `tinker.json`, read once for the run. `engine` names the engine and its version.
   */
  type App = {
    root: string;
    engine: string;
    config: Check.Config;
    api: API;
    project?: Project;
    held: ReadonlySet<string>;
  };
  /**
   * The checker calls the CLI makes. One call is one round trip to TS 7's process, so
   * `getSymbolAtLocation` reads each name of the app's files from one batch per file, asked
   * before the walk (ADR 0190 decision 3). What an import or a `{ name }` stands for comes from a
   * batch too, and the types of the code in `askTypes`. Any other node or symbol it asks for on
   * its own, each once.
   */
  type Checker = Pick<
    TsChecker,
    | "getAwaitedType"
    | "getNonNullableType"
    | "getSignatureFromDeclaration"
    | "getTypeOfSymbolAtLocation"
    | "getTypePredicateOfSignature"
    | "isTypeAssignableTo"
    | "typeToString"
  > & {
    /** The app's folder: a unit with no label is named by its file's path from here. */
    root: string;
    /** Asks the type of each value in some code, in one batch: a reader asks most of them. */
    askTypes(code: readonly Node[]): void;
    /** Asks the types of these expressions in one batch. */
    askTypesOf(nodes: readonly Node[]): void;
    /**
     * Asks what some names of each file stand for, one batch per file. For a reader that needs few
     * of the names in a file that no other reader asks about.
     */
    askNames(files: readonly (readonly Identifier[])[]): void;
    /**
     * Answers one question for each thing, where an answer may lead to a next question: the
     * first ones of all things go in one round trip, then the next ones.
     */
    inRounds<Of, Answer>(
      all: readonly Of[],
      ask: (checker: TsChecker, of: Of) => APIRequestGenerator<Answer>,
    ): Answer[];
    /**
     * The code of a declaration. A reader takes code of another file only here, or by its place
     * (`Code`): so each kept fact knows the files that it hangs on (`Trace`).
     */
    nodeOf<Kind extends Node>(handle: NodeHandle<Kind> | undefined): Kind | undefined;
    getSymbolAtLocation(node: Node): TsSymbol | undefined;
    getAliasedSymbol(symbol: TsSymbol): TsSymbol;
    getShorthandAssignmentValueSymbol(node: Node): TsSymbol | undefined;
    getTypeAtLocation(node: Node): Type;
    getTypeOfSymbol(symbol: TsSymbol): Type;
  };
}

/** Why the app needs `tsrs`: the same words for each of its three uses. */
export const tsrsWhy = "`types` in tinker.json names it; add its package";

/**
 * The app's own copy: the nearest `node_modules/<path>` at or above `root`. `NODE_PATH` is
 * not read: a pnpm shim sets it to the store of the repo that runs the CLI, not the app's
 * (ADR 0190). The types stage, lint and the graph all find their tool this way.
 */
export function inNodeModules(root: string, path: string): string | undefined {
  for (let dir = root; ; dir = dirname(dir)) {
    const found = join(dir, "node_modules", path);
    if (existsSync(found)) return found;
    if (dirname(dir) === dir) return undefined;
  }
}

/**
 * Where the app's own `tsrs/sync` is. No `tsrs` folder means the app has no `tsrs`. Node
 * loads the entry from the folder found, so any other failure, such as a `tsrs` with no
 * `./sync` export, is Node's own error: "add its package" would be wrong.
 */
function tsrsAt(root: string) {
  const folder = inNodeModules(root, "tsrs");
  if (!folder) return undefined;

  const manifest = join(folder, "package.json");
  const { version } = JSON.parse(readFileSync(manifest, "utf8"));
  const require = createRequire(manifest);
  return { require, path: require.resolve("tsrs/sync"), version: String(version) };
}

/**
 * Whether a `tsrs` reads nodes with the kinds of the CLI's TypeScript line (`7.1`): only a
 * release of that line does. A beta, an rc or another line numbers its kinds otherwise, so
 * the graph would find no operation and still exit 0 (ADR 0216).
 */
function onOurLine(version: string) {
  return version.startsWith(`${versionMajorMinor}.`) && !version.includes("-");
}

/**
 * The engine's API (ADR 0190 decision 5): TS 7 from the CLI's own copy, or `tsrs/sync` from
 * the app's, when `types` in `tinker.json` names `tsrs`. `tsrs` ships TS 7.1's API files
 * as they are, kinds and flags too, so the CLI reads its nodes with its own `typescript-api`.
 *
 * @throws `MissingTool` when `types` names `tsrs` and the app has no `tsrs`, or a `tsrs` that
 * is no release of the CLI's TypeScript line.
 */
function engineOf(root: string, types: Check.Types) {
  if (types === "tsc") return { name: `tsc ${version}`, API };
  const tsrs = tsrsAt(root);
  if (!tsrs) return raise("MissingTool", { tool: "tsrs", reason: tsrsWhy });
  if (!onOurLine(tsrs.version)) {
    const reason = `the app has tsrs ${tsrs.version}; the graph reads TypeScript ${versionMajorMinor}'s nodes, so upgrade tsrs to the latest ${versionMajorMinor}.x`;
    return raise("MissingTool", { tool: `tsrs ${versionMajorMinor}`, reason });
  }

  const engine: { API: typeof API } = tsrs.require(tsrs.path);
  return { name: `tsrs ${tsrs.version}`, API: engine.API };
}

/**
 * Open the engine `types` in `tinker.json` names at the app's root, give `read` the app,
 * then close the engine's process, also on a throw: one process serves one run (ADR 0190).
 * With `runExternalCode` in `tinker.json`, the engine runs the app's content mappers, so a
 * mapped file, such as a `.sql` query, has its real type in the graph (ADR 0216).
 *
 * @throws `NeedsNode` under Bun on Windows, before any work: see `withPipes`.
 * @throws `BadConfig` when `tinker.json` is not the shape `Check.Config` names.
 * @throws `MissingTool` when `types` names `tsrs` and the app has no `tsrs`.
 */
export function withTypes<T>(root: string, read: (app: Typed.App) => T): T {
  const config = configOf(root);
  const engine = engineOf(root, config.types ?? "tsc");
  const api = withPipes(
    () => new engine.API({ cwd: root, runExternalCode: config.runExternalCode ?? false }),
  );
  try {
    return read(openApp({ root, config, api, engine: engine.name }));
  } finally {
    api.close();
  }
}

/** The app with its `tsconfig.json` open: TS 7 reads the config, as `tsc` does. */
function openApp(app: Omit<Typed.App, "project" | "held">): Typed.App {
  const tsconfig = join(app.root, "tsconfig.json");
  if (!existsSync(tsconfig)) return { ...app, held: new Set() };

  const [project] = app.api.createSnapshot({ openProjects: [tsconfig] }).getProjects();
  const held = new Set(project?.program.getSourceFileNames());
  return { ...app, project, held };
}

/**
 * The parse of a file of the app, by its path from the root: the program's own, so no file is
 * parsed twice, or a parse of `text` for a file the program does not hold.
 */
export function sourceOf(
  { root, api, project, held }: Typed.App,
  path: string,
  text: string,
  scriptKind?: ScriptKind,
): SourceFile {
  const name = join(root, path);
  const file = held.has(name) ? project?.program.getSourceFile(name) : undefined;
  return file ?? api.createSourceFile(name, text, { scriptKind }).sourceFile;
}

/** A type, but for what a class extends: that is code, and may be a call. */
export const isType = (node: Node) => isTypeNode(node) && !isExpressionWithTypeArguments(node);

/**
 * Each node of a file, in code order, with no types. Most readers of the graph want a few kinds
 * of node in every file, so each file is walked once for all of them.
 */
export const codeIn = once((source: SourceFile) => {
  const nodes: Node[] = [];
  const visit = (node: Node): void => {
    if (isType(node)) return;
    nodes.push(node);
    node.forEachChild(visit);
  };

  visit(source);
  return nodes;
}, new WeakMap<SourceFile, { answer: Node[] }>());

/** The calls in a file, in code order. */
export const callsIn = once(
  (source: SourceFile) => codeIn(source).filter(isCallExpression),
  new WeakMap<SourceFile, { answer: CallExpression[] }>(),
);

/**
 * The name of an import, of an export list, or at the end of a tag: no line of the graph starts
 * from it. A reader that does want one asks for it alone.
 */
export const isSeldomAsked = ({ parent }: Node) =>
  isImportSpecifier(parent) ||
  isImportClause(parent) ||
  isExportSpecifier(parent) ||
  isJsxClosingElement(parent);

/** A value the code reads: what a call gives, a member that is not called, or a name. */
function isValue(node: Node): node is Expression {
  const { parent } = node;
  if (isCallExpression(node)) return true;
  if (isPropertyAccessExpression(node)) {
    return !isCallExpression(parent) || parent.expression !== node;
  }
  const hasName = isPropertyAccessExpression(parent) || isPropertyAssignment(parent);
  return isIdentifier(node) && !(hasName && parent.name === node);
}

/** Where `once` keeps its answers. */
type Known<Of, Answer> = {
  get(of: Of): { answer: Answer } | undefined;
  set(of: Of, found: { answer: Answer }): unknown;
};

/** Asks a question once for each thing: `known` are the answers so far. */
export function once<Of, Answer>(ask: (of: Of) => Answer, known: Known<Of, Answer> = new Map()) {
  return (of: Of) => {
    const found = known.get(of);
    if (found) return found.answer;

    const answer = ask(of);
    known.set(of, { answer });
    return answer;
  };
}

/** Whether a type has a `then`, as a promise has. Each question is a round trip. */
export const isThenable = once(
  (type: Type) => type.getProperty("then") !== undefined,
  new WeakMap<Type, { answer: boolean }>(),
);

/** Adds an item to the list of a key. */
export function put<Key, Item>(all: Map<Key, Item[]>, key: Key, item: Item) {
  const known = all.get(key);
  if (known) known.push(item);
  else all.set(key, [item]);
}

/** The files that a reader takes code from. What it says holds while those stay the same. */
export class Trace {
  private open: Set<string>[] = [];
  /** The path of a file from the root, as it is written. */
  readonly pathOf: (file: string) => string;

  /**
   * On a disk that ignores case, as a Mac's does, the engine names the file of a declaration in
   * lower case. `held` has each name as it is written.
   */
  constructor({ root, held }: Pick<Typed.App, "root" | "held">) {
    const written = new Map([...held].map((file) => [file.toLowerCase(), file]));
    this.pathOf = once((file) => {
      const own = held.has(file) ? file : (written.get(file) ?? file);
      return relative(root, own).replaceAll("\\", "/");
    });
  }

  /** Notes that the reader that runs now has code of a file, by its path from the root. */
  add(path: string) {
    this.open.at(-1)?.add(path);
  }

  /** The same for a file by its full path. The files of packages are one thing to a fact. */
  addFile(file: string) {
    if (this.open.length && !file.includes("/node_modules/")) this.add(this.pathOf(file));
  }

  /** Runs a reader, and puts each file it takes code from in `files`. */
  of<Answer>(files: Set<string>, read: () => Answer): Answer {
    this.open.push(files);
    const answer = read();
    this.open.pop();
    return answer;
  }

  /** As `once`: a reader that asks again hangs on the same files as the first one. */
  once<Of, Answer>(ask: (of: Of) => Answer) {
    const read = once((of: Of) => {
      const files = new Set<string>();
      return { files, answer: this.of(files, () => ask(of)) };
    });
    return (of: Of) => {
      const { files, answer } = read(of);
      for (const path of files) this.add(path);
      return answer;
    };
  }
}

/** Each value that the code reads. */
function valuesIn(code: Node) {
  const values: Expression[] = [];
  const visit = (node: Node): void => {
    if (isValue(node)) values.push(node);
    node.forEachChild(visit);
  };
  visit(code);
  return values;
}

/** One question of a batch, with its answer beside what it asks about, as `once` keeps it. */
function* answered<Of, Answer>(of: Of, asked: APIRequestGenerator<Answer>) {
  const answer = yield* asked;
  return [of, { answer }] as const;
}

/** The names of files, asked in batches: what each stands for, and through an import. */
class Asked {
  readonly symbols = new Map<Node, { answer: TsSymbol | undefined }>();
  readonly targets = new Map<TsSymbol, { answer: TsSymbol }>();
  readonly values = new Map<Node, { answer: TsSymbol | undefined }>();
  private api: API;
  private checker: TsChecker;
  private files = new Set<SourceFile>();

  constructor(api: API, checker: TsChecker) {
    this.api = api;
    this.checker = checker;
  }

  has(file: SourceFile) {
    return this.files.has(file);
  }

  /** One batch per file for its names, then one for what each import and `{ name }` stands for. */
  ask(files: readonly SourceFile[]) {
    for (const file of files) this.files.add(file);
    this.askNames(
      files.map((file) =>
        codeIn(file)
          .filter(isIdentifier)
          .filter((name) => !isSeldomAsked(name)),
      ),
    );
  }

  askNames(files: readonly (readonly Identifier[])[]) {
    const names = files.flatMap((all) => this.symbolsOf(all));
    const symbols = names.flatMap((name) => this.symbols.get(name)?.answer ?? []);
    const shorthands = names.map(({ parent }) => parent).filter(isShorthandPropertyAssignment);

    const aliases = new Set(symbols.filter(({ flags }) => flags & SymbolFlags.Alias));
    this.batch(this.targets, aliases, (alias) => this.checker.getAliasedSymbol.gen(alias));
    this.batch(this.values, shorthands, (each) =>
      this.checker.getShorthandAssignmentValueSymbol.gen(each),
    );
  }

  private symbolsOf(all: readonly Identifier[]) {
    const names = all.filter((name) => !this.symbols.has(name));
    const found = names.length ? this.checker.getSymbolAtLocation(names) : [];
    names.forEach((name, at) => this.symbols.set(name, { answer: found[at] }));
    return names;
  }

  private batch<Of, Answer>(
    known: Map<Of, { answer: Answer }>,
    all: Iterable<Of>,
    ask: (of: Of) => APIRequestGenerator<Answer>,
  ) {
    const asked = [...all].filter((each) => !known.has(each)).map((of) => answered(of, ask(of)));
    if (!asked.length) return;
    for (const [of, answer] of this.api.batch(...asked)) known.set(of, answer);
  }
}

/** Whether a file is the app's own code: under its root, and in no package. */
const isOwn = (root: string, { fileName, isDeclarationFile }: SourceFile) =>
  !isDeclarationFile && fileName.startsWith(root) && !fileName.includes("/node_modules/");

/**
 * The project's checker, with the symbol of each name in `files` asked first, one batch per
 * file. Any other file of the app is asked in one batch too, at the first name of it. What the
 * checker says of a node or a symbol is asked once: it interns symbols, so one symbol is one
 * object. The answers are the checker's own: only the round trips are fewer.
 */
export function checkerOf(
  { root, api }: Typed.App,
  { checker }: Project,
  trace: Trace,
  files: readonly SourceFile[],
): Typed.Checker {
  const asked = new Asked(api, checker);
  asked.ask(files);
  const symbolAt = once((node: Node) => checker.getSymbolAtLocation(node), asked.symbols);
  const types = new Map<Node, { answer: Type }>();
  const askTypesOf = (all: readonly Node[]) => {
    const nodes = [...new Set(all)].filter((node) => !types.has(node));
    const found = nodes.length ? checker.getTypeAtLocation(nodes) : [];
    nodes.forEach((node, at) => {
      const answer = found[at];
      if (answer) types.set(node, { answer });
    });
  };

  return {
    root,
    askTypes: (code) => askTypesOf(code.flatMap(valuesIn)),
    askTypesOf,
    askNames: (names) => asked.askNames(names),
    inRounds: (all, ask) => (all.length ? api.batch(...all.map((of) => ask(checker, of))) : []),
    nodeOf(handle) {
      if (handle) trace.addFile(handle.path);
      return handle?.resolve();
    },
    getSymbolAtLocation(node) {
      const file = node.getSourceFile();
      const isKnown = asked.symbols.has(node) || asked.has(file);
      if (isIdentifier(node) && !isKnown && isOwn(root, file)) asked.ask([file]);
      return symbolAt(node);
    },
    getAliasedSymbol: once((symbol: TsSymbol) => checker.getAliasedSymbol(symbol), asked.targets),
    getAwaitedType: checker.getAwaitedType,
    getNonNullableType: checker.getNonNullableType,
    getShorthandAssignmentValueSymbol: once(
      (node: Node) => checker.getShorthandAssignmentValueSymbol(node),
      asked.values,
    ),
    getSignatureFromDeclaration: checker.getSignatureFromDeclaration,
    getTypeAtLocation: once((node: Node) => checker.getTypeAtLocation(node), types),
    getTypeOfSymbol: once((symbol: TsSymbol) => checker.getTypeOfSymbol(symbol)),
    getTypeOfSymbolAtLocation: checker.getTypeOfSymbolAtLocation,
    getTypePredicateOfSignature: checker.getTypePredicateOfSignature,
    isTypeAssignableTo: checker.isTypeAssignableTo,
    typeToString: checker.typeToString,
  };
}

/**
 * The name of an object literal's member. TS 7 types a spread with no `name`; TS 5.9 gave it an
 * absent one.
 */
export function memberName(member: ObjectLiteralElementLike): PropertyName | undefined {
  return isSpreadAssignment(member) ? undefined : member.name;
}

/** A string written as a literal: `"a"`, or a template with no `\${}`. TS 7 has no such guard. */
export function isStringLiteralLike(
  node: Node,
): node is StringLiteral | NoSubstitutionTemplateLiteral {
  return isStringLiteral(node) || isNoSubstitutionTemplateLiteral(node);
}
