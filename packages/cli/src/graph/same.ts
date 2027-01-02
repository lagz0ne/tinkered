import { posix } from "node:path";

import { SyntaxKind } from "typescript-api/ast";
import type {
  AsExpression,
  Identifier,
  ImportDeclaration,
  NamedImportBindings,
  Node,
  NonNullExpression,
  ParenthesizedExpression,
  SatisfiesExpression,
} from "typescript-api/ast";
import {
  isArrowFunction,
  isAsExpression,
  isBindingElement,
  isClassDeclaration,
  isForStatement,
  isFunctionDeclaration,
  isHeritageClause,
  isIdentifier,
  isImportDeclaration,
  isJsxText,
  isLiteralExpression,
  isNamedImports,
  isNonNullExpression,
  isObjectBindingPattern,
  isParenthesizedExpression,
  isPostfixUnaryExpression,
  isPrefixUnaryExpression,
  isPrivateIdentifier,
  isSatisfiesExpression,
  isShorthandPropertyAssignment,
  isTemplateLiteralToken,
  isTypeParameterDeclaration,
  isVariableDeclaration,
} from "typescript-api/ast/is";

import { declaredUnder, ownNames, reads } from "@/closure";
import type { Exits } from "@/exits";
import type { Graph } from "@/graph";
import { hashOf } from "@/hash";
import { enclosingFn, isFn } from "@/tree";
import type { Fn } from "@/tree";
import { codeIn, isStringLiteralLike, isType, once, put } from "@/typed";

export declare namespace Same {
  /**
   * One function of a file, as a kept fact (ADR 0245). `key` names its code: two functions with
   * one key have the same code but for the names of their own variables (Baker's parameterized
   * match). `size` counts its nodes, with no types. `owner` is the top declaration that holds it,
   * or `""`. `start` and `end` say which function holds which.
   */
  type Place = {
    key: string;
    size: number;
    path: string;
    owner: string;
    line: number;
    start: number;
    end: number;
  };
  /** A same line: its `places` are the functions, as `<path>#<owner>`, and `size` is of each. */
  type Row = Graph.Row & { size: number; places: string[] };
}

/**
 * The least size of a function that a same line names. A smaller one is an idiom: a find by one
 * field, `(one) => one.id === input.id` (12 nodes), or a sort by one, `(a, b) => a.at - b.at`
 * (14). Many files have it, and no shared function makes the code better. A key of two fields
 * has 15 nodes or more (ADR 0245).
 */
const sizeMin = 15;

/** What a name means at the top of a file: an import as its module and name, or the file's own. */
type Top = { imports: Map<string, string>; own: Set<string> };

/** A module as two files name it the same way: a relative one by its path from the root. */
const moduleOf = (path: string, from: string) =>
  from.startsWith(".") ? posix.join(posix.dirname(path), from) : from;

/** The names of `{ a, b as c }` or of `* as d`, each with its name in the module. */
const boundBy = (bindings: NamedImportBindings) =>
  isNamedImports(bindings)
    ? bindings.elements.map(
        ({ name, propertyName }) => [name.text, (propertyName ?? name).text] as const,
      )
    : [[bindings.name.text, "*"] as const];

/** The names an import gives, each as its module and its name there. */
function importsOf(path: string, { importClause: clause, moduleSpecifier }: ImportDeclaration) {
  if (!clause || !isStringLiteralLike(moduleSpecifier)) return [];

  const module = moduleOf(path, moduleSpecifier.text);
  const first = clause.name ? [[clause.name.text, "default"] as const] : [];
  const rest = clause.namedBindings ? boundBy(clause.namedBindings) : [];
  return [...first, ...rest].map(([name, there]) => [name, `${module}#${there}`] as const);
}

function topOf({ path, source }: Exits.File): Top {
  const own = new Set<string>();
  const imports = source.statements.flatMap((statement) => {
    if (isImportDeclaration(statement)) return importsOf(path, statement);
    declaredUnder(statement, own);
    return [];
  });
  return { imports: new Map(imports), own };
}

const namesOf = once(ownNames, new WeakMap<Fn, { answer: Set<string> }>());

/** A name or a literal: its text. */
const textOf = (node: Node) =>
  isIdentifier(node) ||
  isPrivateIdentifier(node) ||
  isLiteralExpression(node) ||
  isTemplateLiteralToken(node) ||
  isJsxText(node)
    ? JSON.stringify(node.text)
    : undefined;

/** An operator that is no child of its node: of `-a` and `a++`. */
const operatorOf = (node: Node) =>
  isPrefixUnaryExpression(node) || isPostfixUnaryExpression(node)
    ? `:${SyntaxKind[node.operator]}`
    : undefined;

/** A part that only the types read: a type, a type parameter, and what a class `implements`. */
const isTypeOnly = (node: Node) =>
  isType(node) ||
  isTypeParameterDeclaration(node) ||
  (isHeritageClause(node) && node.token === SyntaxKind.ImplementsKeyword);

/** The name of a short form, which is a key too: `{ a }` as a value, and as a parameter. */
function shortOf(node: Node) {
  if (isShorthandPropertyAssignment(node)) return node.name;
  const isShort = isBindingElement(node) && isObjectBindingPattern(node.parent);
  return isShort && !node.propertyName ? node.name : undefined;
}

function keyOf(node: Node) {
  const name = shortOf(node);
  return name && isIdentifier(name) ? JSON.stringify(name.text) : undefined;
}

/** Which of a `for`'s three parts are there: no child says it. */
function partsOf(node: Node) {
  if (!isForStatement(node)) return undefined;
  const parts = [node.initializer, node.condition, node.incrementor];
  return `:${parts.map((part) => (part ? 1 : 0)).join("")}`;
}

/** What a node says that none of its children says: a text, an operator, a key, a loop's parts. */
const markOf = (node: Node) =>
  textOf(node) ?? operatorOf(node) ?? keyOf(node) ?? partsOf(node) ?? "";

/** Code that is the same with it or without it: parens, `as`, `satisfies`, `!`. */
function isWrap(
  node: Node,
): node is ParenthesizedExpression | AsExpression | SatisfiesExpression | NonNullExpression {
  return (
    isParenthesizedExpression(node) ||
    isAsExpression(node) ||
    isSatisfiesExpression(node) ||
    isNonNullExpression(node)
  );
}

/**
 * The code of one function as a text. A name is what it stands for, not how it is spelled:
 * `$n` is the nth variable, its own or one that a function around it gives (an input: it has no
 * declaration in the text), `@…` an import, `~…` a name of its file, and `:…` a name of the
 * language. So two functions
 * with one text do the same work with the same things. A node goes by the name of its kind, not
 * by its number: the number may change with the engine, and the line must not.
 */
class Text {
  /** The nodes read, with no types. */
  size = 0;
  private root: Fn;
  private path: string;
  private top: Top;
  private count = 0;
  private numbers = new Map<Fn, Map<string, string>>();

  constructor(root: Fn, path: string, top: Top) {
    this.root = root;
    this.path = path;
    this.top = top;
  }

  of(node: Node): string {
    if (isTypeOnly(node) || node === this.ownName()) return "";
    if (isWrap(node)) return this.of(node.expression);

    this.size += 1;
    if (reads(node)) return this.nameOf(node);

    const parts: string[] = [];
    node.forEachChild((child) => {
      parts.push(this.of(child));
    });
    return `${SyntaxKind[node.kind]}${markOf(node)}(${parts.filter(Boolean).join(",")})`;
  }

  /** The function's own name is no part of its code: `keyOf` and `idOf` may be one function. */
  private ownName() {
    return isArrowFunction(this.root) ? undefined : this.root.name;
  }

  private nameOf(node: Identifier) {
    const name = node.text;
    const imported = this.top.imports.get(name);
    if (imported) return this.variableOf(node) ?? `@${imported}`;
    return this.variableOf(node) ?? (this.top.own.has(name) ? `~${this.path}#${name}` : `:${name}`);
  }

  /** A name that a function around the node declares, or the root's own name. */
  private variableOf(node: Identifier) {
    const name = node.text;
    const self = isFunctionDeclaration(this.root) ? this.root.name?.text : undefined;

    for (let fn = enclosingFn(node); fn; fn = enclosingFn(fn)) {
      if (namesOf(fn).has(name)) return this.numberOf(fn, name);
      if (fn === this.root && name === self) return "$self";
    }
    return undefined;
  }

  /** The number of a variable: one for each function that declares the name. */
  private numberOf(fn: Fn, name: string) {
    const known = this.numbers.get(fn) ?? new Map<string, string>();
    const number = known.get(name);
    if (number) return number;

    const next = `$${(this.count += 1)}`;
    this.numbers.set(fn, known.set(name, next));
    return next;
  }
}

/** The name a declaration gives, when it is a plain one: a variable's, a function's, a class's. */
function declaredName(node: Node) {
  if (!isVariableDeclaration(node) && !isFunctionDeclaration(node) && !isClassDeclaration(node)) {
    return undefined;
  }
  return node.name && isIdentifier(node.name) ? node.name.text : undefined;
}

/** The top declaration around a node: its name, or `""`. */
function ownerOf(node: Node) {
  let owner = "";
  for (let at = node; at; at = at.parent) owner = declaredName(at) ?? owner;
  return owner;
}

/** Each function of a file that is big enough for a same line. */
export function sameIn(file: Exits.File): Same.Place[] {
  const { path, source } = file;
  const top = topOf(file);

  return codeIn(source)
    .filter(isFn)
    .flatMap((fn) => {
      const text = new Text(fn, path, top);
      const code = text.of(fn);
      if (text.size < sizeMin) return [];

      const line = source.getLineAndCharacterOfPosition(fn.getStart()).line + 1;
      const at = { path, owner: ownerOf(fn), line, start: fn.pos, end: fn.end };
      return [{ key: hashOf(code), size: text.size, ...at }];
    });
}

/** The keys of the copies that hold a place: the functions around it that have a copy too. */
function holdersOf(place: Same.Place, copies: readonly Same.Place[]) {
  const around = copies.filter(
    (other) =>
      other !== place &&
      other.path === place.path &&
      other.start <= place.start &&
      other.end >= place.end,
  );
  return new Set(around.map(({ key }) => key));
}

/** Whether one bigger copy holds every place of this copy (Baxter): then only the bigger one shows. */
function isHeldByOne(places: readonly Same.Place[], copies: readonly Same.Place[]) {
  const [first, ...rest] = places.map((place) => holdersOf(place, copies));
  return [...(first ?? [])].some((holder) => rest.every((holders) => holders.has(holder)));
}

const byPlace = (a: Same.Place, b: Same.Place) =>
  a.path === b.path ? a.start - b.start : a.path < b.path ? -1 : 1;

/** The line of one function's places: it points at the first, so a warning can too. */
function rowOf(places: readonly Same.Place[]): Same.Row[] {
  const [first] = places;
  if (!first) return [];

  const names = places.map(({ path, owner }) => (owner ? `${path}#${owner}` : path));
  const label = `same ${first.key.slice(0, 8)} ${names.join(" ")}`;
  return [
    { path: first.path, line: first.line, label, parts: [], size: first.size, places: names },
  ];
}

/**
 * The same lines (ADR 0245): a function in two places or more. A copy that one bigger copy holds
 * in each of its places is left out, as with the copy lines. Each line is a short name of the
 * code, then each place, in the order of the code.
 */
export function sameOf(found: readonly Same.Place[]): Same.Row[] {
  const byKey = new Map<string, Same.Place[]>();
  for (const place of found) put(byKey, place.key, place);
  const groups = [...byKey.values()].filter((places) => places.length >= 2);
  const copies = groups.flat();

  return groups
    .filter((places) => !isHeldByOne(places, copies))
    .flatMap((places) => rowOf(places.toSorted(byPlace)));
}
