import { realpathSync } from "node:fs";

import { SyntaxKind } from "typescript-api/ast";
import type { Identifier, ImportClause, Node, SourceFile } from "typescript-api/ast";
import {
  isBlock,
  isCatchClause,
  isExportDeclaration,
  isForInStatement,
  isForOfStatement,
  isForStatement,
  isIdentifier,
  isImportDeclaration,
  isNamespaceExport,
  isNamespaceImport,
  isShorthandPropertyAssignment,
  isSourceFile,
  isStringLiteral,
  isTypeNode,
} from "typescript-api/ast/is";

import { declares } from "./closure";
import { importPath, library, takenPath, wholePath } from "./lazy";
import { factoryOptions, unitOf } from "./module";
import { appFile, lineOf, unitLabel } from "./plain";
import type { File } from "./plain";
import type { Tools } from "./tools";
import { enclosingFn, isFn, walk } from "./tree";
import type { Fn } from "./tree";
import { inNodeModules } from "./typed";

export declare namespace Where {
  /**
   * Where the start code's app files use one package (ADR 0199 decision 4). `files` counts the
   * files that use it at top level; `labels` are the units whose bodies use it, sorted.
   */
  type Use =
    | { kind: "top level"; files: number }
    | { kind: "in components" }
    | { kind: "in units"; labels: string[] }
    | { kind: "with another package" };
}

/** What the files say of one package so far: the files that use it at top level, and the rest. */
type Seen = { top: Set<string>; components: boolean; labels: Set<string> };

/** What a statement takes from a package: value names, or `top` for code that runs at import. */
type Taken = { specifier: string; names: string[] | "top" };

/** A module's package: the folder after its last `node_modules/`, with its scope, as the sizer reads it. */
export function packageOf(path: string) {
  const at = path.lastIndexOf("node_modules/");
  if (at < 0) return "(app)";
  const [scope = "", name = ""] = path.slice(at + "node_modules/".length).split("/");
  return scope.startsWith("@") ? `${scope}/${name}` : scope;
}

/**
 * The package an import names, as the build counts it: `zod/mini` is `zod`, and an alias is the
 * folder it links to, so `typescript-api` may be `typescript`. A package linked from the
 * workspace is the app's own. One the app has not installed keeps its name.
 */
function packageNamed(root: string, specifier: string) {
  const [first = "", second = ""] = specifier.split("/");
  const name = first.startsWith("@") ? `${first}/${second}` : first;
  const folder = inNodeModules(root, name);
  return folder ? packageOf(`${realpathSync(folder)}/`) : name;
}

/** `@tinkered/core` is app code to the rules, but the build counts it as a package. */
const isPackage = (specifier: string) => library(specifier) || specifier === "@tinkered/core";

/**
 * A name that declares or keys, and reads nothing: a parameter, a variable, a function, a class
 * or a member by its name, a key, the name after a dot, a JSX attribute. `{ draw }` reads.
 */
function declaredAt(node: Identifier) {
  const { parent } = node;
  if (isShorthandPropertyAssignment(parent)) return false;
  if ("name" in parent && parent.name === node) return true;
  return "propertyName" in parent && parent.propertyName === node;
}

/** A node whose own names hide the file's for the code inside it. */
const isScope = (node: Node) =>
  isFn(node) ||
  isBlock(node) ||
  isForStatement(node) ||
  isForInStatement(node) ||
  isForOfStatement(node) ||
  isCatchClause(node);

/** The names a scope declares for itself: an inner function or block keeps its own. */
function scopeNames(scope: Node) {
  const names = new Set<string>();
  const visit = (node: Node) => {
    declares(node, names);
    if (!isFn(node) && !isBlock(node)) node.forEachChild(visit);
  };
  scope.forEachChild(visit);
  return names;
}

/**
 * A name read as the import's value: not a declaration, not in a type, and not hidden by a
 * function, block, loop or catch around it that declares the same name.
 */
function valueAt(node: Identifier) {
  if (declaredAt(node)) return false;
  for (let at: Node = node.parent; !isSourceFile(at); at = at.parent) {
    if (isTypeNode(at)) return false;
    if (isScope(at) && scopeNames(at).has(node.text)) return false;
  }
  return true;
}

/** Each value use of a name in a file, outside its imports and re-exports. */
function usesIn(source: SourceFile, name: string) {
  const found: Identifier[] = [];
  for (const statement of source.statements) {
    if (isImportDeclaration(statement) || isExportDeclaration(statement)) continue;
    walk(statement, (node) => {
      if (isIdentifier(node) && node.text === name && valueAt(node)) found.push(node);
    });
  }
  return found;
}

/** `export ... from "pkg"` runs the package at import, unless it re-exports only types. */
function reexported(statement: Node): Taken | undefined {
  if (!isExportDeclaration(statement) || statement.isTypeOnly) return undefined;
  const from = statement.moduleSpecifier;
  if (!from || !isStringLiteral(from)) return undefined;

  const clause = statement.exportClause;
  const values =
    !clause || isNamespaceExport(clause) || clause.elements.some((item) => !item.isTypeOnly);
  return values ? { specifier: from.text, names: "top" } : undefined;
}

/** The value names a clause binds: its default, its namespace, each named one not a type. */
function valueNames({ name, namedBindings }: ImportClause) {
  const names = name ? [name.text] : [];
  if (!namedBindings) return names;
  if (isNamespaceImport(namedBindings)) return [...names, namedBindings.name.text];
  const values = namedBindings.elements.filter((item) => !item.isTypeOnly);
  return [...names, ...values.map((item) => item.name.text)];
}

/** The value names an import takes. `import "pkg"` runs at import; a type-only one takes none. */
function imported(statement: Node): Taken | undefined {
  if (!isImportDeclaration(statement) || !isStringLiteral(statement.moduleSpecifier)) {
    return reexported(statement);
  }
  const specifier = statement.moduleSpecifier.text;
  const clause = statement.importClause;
  if (!clause) return { specifier, names: "top" };
  if (clause.phaseModifier === SyntaxKind.TypeKeyword) return undefined;

  const names = valueNames(clause);
  return names.length ? { specifier, names } : undefined;
}

/** One use of a name: in a unit body, by its unit's label; in another function; or at top level. */
function recordUse(file: File, seen: Seen, use: Node) {
  const unit = unitOf(file, use);
  if (unit) seen.labels.add(unitLabel(file, unit) ?? `${file.path}:${lineOf(file, unit)}`);
  else if (enclosingFn(use)) seen.components = true;
  else seen.top.add(file.path);
}

/**
 * Where one file uses what it takes. A name never used reads as top level: its import still
 * loads the package at start. A unit with no name the syntax can read is its file and line.
 */
function record(file: File, seen: Seen, names: string[] | "top") {
  if (names === "top") {
    seen.top.add(file.path);
    return;
  }
  for (const name of names) {
    const uses = usesIn(file.source, name);
    if (!uses.length) seen.top.add(file.path);
    for (const use of uses) recordUse(file, seen, use);
  }
}

function useOf({ top, components, labels }: Seen): Where.Use {
  if (top.size) return { kind: "top level", files: top.size };
  if (components) return { kind: "in components" };
  return { kind: "in units", labels: [...labels].sort() };
}

/**
 * Where the app uses each package (ADR 0199 decision 4), by syntax only, over the app files in
 * an entry's start code, `own`. Only an import of a value counts. A package no such file
 * imports is not in the answer: another package brings it.
 */
export function readUses(root: string, files: readonly File[], own: ReadonlySet<string>) {
  const seen = new Map<string, Seen>();
  for (const file of files.filter(({ path }) => own.has(path))) {
    for (const statement of file.source.statements) {
      const taken = imported(statement);
      if (!taken || !isPackage(taken.specifier)) continue;

      const name = packageNamed(root, taken.specifier);
      const one = seen.get(name) ?? { top: new Set(), components: false, labels: new Set() };
      seen.set(name, one);
      record(file, one, taken.names);
    }
  }
  const uses = new Map<string, Where.Use>();
  for (const [name, one] of seen) uses.set(name, useOf(one));
  return uses;
}

/** A path with no ending and no `/index`: `cmds/later.ts` and `./later` name one file. */
const stem = (path: string) => path.replace(/\.[mc]?[jt]sx?$/, "").replace(/\/index$/, "");

/** The `import()` in a file that loads `to`: its path names that module's package, or that file. */
function loaderIn(root: string, file: File, to: string) {
  let found: Node | undefined;
  walk(file.source, (node) => {
    const path = found ? undefined : importPath(node);
    if (path === undefined) return;
    const own = stem(appFile(file, path)) === stem(to);
    if (library(path) ? packageNamed(root, path) === packageOf(to) : own) found = node;
  });
  return found;
}

/** A lazy module (ADR 0198, or the whole `import()` before it): a resource's factory of that shape. */
function isLazyModule(file: File, fn: Fn) {
  if (!factoryOptions(file, fn)) return false;
  return (takenPath(fn) ?? wholePath(fn)) !== undefined;
}

/**
 * Who loads a lazy chunk, for its `by` (ADR 0199 decision 7): the label of the lazy module whose
 * factory holds the `import()`, else the file and line of the `import()`. An `import()` inside a
 * package names the package; one the syntax cannot find, as `import(name)`, names its file.
 */
export function byOf(root: string, files: readonly File[], { from, to }: Tools.Edge) {
  const owner = packageOf(from);
  if (owner !== "(app)") return owner;
  const file = files.find(({ path }) => path === from);
  const call = file && loaderIn(root, file, to);
  if (!file || !call) return from;

  const fn = enclosingFn(call);
  const label = fn && isLazyModule(file, fn) ? unitLabel(file, fn) : undefined;
  return label ?? `${from}:${lineOf(file, call)}`;
}
