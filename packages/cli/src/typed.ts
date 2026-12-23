import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

import { versionMajorMinor } from "typescript-api";
import type {
  Identifier,
  Node,
  NoSubstitutionTemplateLiteral,
  ObjectLiteralElementLike,
  PropertyName,
  ScriptKind,
  SourceFile,
  StringLiteral,
} from "typescript-api/ast";
import {
  isIdentifier,
  isNoSubstitutionTemplateLiteral,
  isSpreadAssignment,
  isStringLiteral,
} from "typescript-api/ast/is";
import { API } from "typescript-api/sync";
import type { Checker as TsChecker, Project, Symbol as TsSymbol, Type } from "typescript-api/sync";

import type { Check } from "./check";
import { configOf } from "./config";
import { raise } from "./errors";

export declare namespace Typed {
  /**
   * The app as TS 7 reads it, for one run (ADR 0190). `project` is the app's `tsconfig.json`,
   * when it has one; `held` are the files its program holds, by full path. `config` is
   * `tinker.json`, read once for the run.
   */
  type App = {
    root: string;
    config: Check.Config;
    api: API;
    project?: Project;
    held: ReadonlySet<string>;
  };
  /**
   * The checker calls the CLI makes. One call is one round trip to TS 7's process, so
   * `getSymbolAtLocation` reads each name of the app's files from one batch per file, asked
   * before the walk (ADR 0190 decision 3). Any other node it asks for on its own, and the type
   * of a node or of a symbol: each once.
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
function apiOf(root: string, types: Check.Types) {
  if (types === "tsc") return API;
  const tsrs = tsrsAt(root);
  if (!tsrs) return raise("MissingTool", { tool: "tsrs", reason: tsrsWhy });
  if (!onOurLine(tsrs.version)) {
    const reason = `the app has tsrs ${tsrs.version}; the graph reads TypeScript ${versionMajorMinor}'s nodes, so upgrade tsrs to the latest ${versionMajorMinor}.x`;
    return raise("MissingTool", { tool: `tsrs ${versionMajorMinor}`, reason });
  }

  const engine: { API: typeof API } = tsrs.require(tsrs.path);
  return engine.API;
}

/**
 * Open the engine `types` in `tinker.json` names at the app's root, give `read` the app,
 * then close the engine's process, also on a throw: one process serves one run (ADR 0190).
 * With `runExternalCode` in `tinker.json`, the engine runs the app's content mappers, so a
 * mapped file, such as a `.sql` query, has its real type in the graph (ADR 0216).
 *
 * @throws `NeedsNode` under Bun, before any work: TS 7's sync API reads `stdout._handle.fd`,
 * which Bun does not have.
 * @throws `BadConfig` when `tinker.json` is not the shape `Check.Config` names.
 * @throws `MissingTool` when `types` names `tsrs` and the app has no `tsrs`.
 */
export function withTypes<T>(root: string, read: (app: Typed.App) => T): T {
  if (process.versions.bun) raise("NeedsNode", { runtime: "Bun" });
  const config = configOf(root);
  const Engine = apiOf(root, config.types ?? "tsc");
  const api = new Engine({ cwd: root, runExternalCode: config.runExternalCode ?? false });
  try {
    return read(openApp(root, config, api));
  } finally {
    api.close();
  }
}

/** The app with its `tsconfig.json` open: TS 7 reads the config, as `tsc` does. */
function openApp(root: string, config: Check.Config, api: API): Typed.App {
  const tsconfig = join(root, "tsconfig.json");
  if (!existsSync(tsconfig)) return { root, config, api, held: new Set() };

  const [project] = api.createSnapshot({ openProjects: [tsconfig] }).getProjects();
  const held = new Set(project?.program.getSourceFileNames());
  return { root, config, api, project, held };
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

/** Every name in a file, in code order. */
function namesIn(file: SourceFile) {
  const names: Identifier[] = [];
  const visit = (node: Node): void => {
    if (isIdentifier(node)) names.push(node);
    node.forEachChild(visit);
  };
  visit(file);
  return names;
}

/** Asks a question once for each thing: `known` are the answers so far. */
export function once<Of, Answer>(
  ask: (of: Of) => Answer,
  known = new Map<Of, { answer: Answer }>(),
) {
  return (of: Of) => {
    const found = known.get(of) ?? { answer: ask(of) };
    known.set(of, found);
    return found.answer;
  };
}

/**
 * The project's checker, with the symbol of each name in `files` asked first, one batch per
 * file. What it says of a node or a symbol is asked once: it interns symbols, so one symbol is
 * one object. The answers are the checker's own: only the round trips are fewer.
 */
export function checkerOf(
  root: string,
  { checker }: Project,
  files: readonly SourceFile[],
): Typed.Checker {
  const symbols = new Map<Node, { answer: TsSymbol | undefined }>();
  for (const file of files) {
    const names = namesIn(file);
    if (!names.length) continue;
    const found = checker.getSymbolAtLocation(names);
    names.forEach((name, at) => symbols.set(name, { answer: found[at] }));
  }

  return {
    root,
    getSymbolAtLocation: once((node: Node) => checker.getSymbolAtLocation(node), symbols),
    getAliasedSymbol: once((symbol: TsSymbol) => checker.getAliasedSymbol(symbol)),
    getAwaitedType: checker.getAwaitedType,
    getNonNullableType: checker.getNonNullableType,
    getShorthandAssignmentValueSymbol: once((node: Node) =>
      checker.getShorthandAssignmentValueSymbol(node),
    ),
    getSignatureFromDeclaration: checker.getSignatureFromDeclaration,
    getTypeAtLocation: once((node: Node) => checker.getTypeAtLocation(node)),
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
