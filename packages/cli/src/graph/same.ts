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
  isBinaryExpression,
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
import type { Tools } from "@/tools";
import { enclosingFn, isFn } from "@/tree";
import type { Fn } from "@/tree";
import { codeIn, isStringLiteralLike, isType, once, put } from "@/typed";

export declare namespace Same {
  /**
   * One function of a file, as a kept fact (ADR 0245). `key` names its code: two functions with
   * one key have the same code but for the names of their own variables (Baker's parameterized
   * match). `size` counts its nodes, with no types. `tokens` and `lines` are of its text, as a
   * copy finder counts them (ADR 0247). `owner` is the top declaration that holds it, or `""`.
   * `start` and `end` say which function holds which. `shape` names its code with each of its
   * `marks` left out: two functions with one shape and one other mark are look-alikes (ADR 0248).
   */
  type Place = {
    key: string;
    shape: string;
    marks: string[];
    size: number;
    tokens: number;
    lines: number;
    path: string;
    owner: string;
    line: number;
    start: number;
    end: number;
  };
  /**
   * A same line: `key` names the code, its `places` are the functions, as `<path>#<owner>`, each
   * at its `spots` entry, and `size` is of each. `tokens` and `lines` are of its smallest
   * place: two copies may differ in their types and comments.
   */
  type Row = Graph.Row & {
    key: string;
    size: number;
    tokens: number;
    lines: number;
    places: string[];
    spots: Spot[];
  };
  type Spot = { path: string; line: number };
  /** A same line of the committed file: a copy that the app has agreed to (ADR 0246). */
  type Known = { key: string; places: string[] };
  /** What a name means at the top of a file: an import as its module and name, or the file's own. */
  type Top = { imports: Map<string, string>; own: Set<string> };
  /**
   * The code of one function. `shape` is its text with a hole for each of its `marks`: a text, a
   * key, an operator, or a name that is no variable. `given` is the first read of each variable
   * that a function around it gives, and `names` are the names of the language that it reads.
   * `isClosed` says that it reads no name of a file: no import, and none of its own file.
   */
  type Code = {
    text: string;
    shape: string;
    marks: string[];
    size: number;
    given: Identifier[];
    names: string[];
    isClosed: boolean;
  };
}

/**
 * The least size of a function that a same line names. A smaller one is an idiom: a find by one
 * field, `(one) => one.id === input.id` (12 nodes), or a sort by one, `(a, b) => a.at - b.at`
 * (14). Many files have it, and no shared function makes the code better. A key of two fields
 * has 15 nodes or more (ADR 0245).
 */
const sizeMin = 15;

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

export function topOf({ path, source }: Exits.File): Same.Top {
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

/** What a node says that none of its children says, and that another function may say another way. */
const markOf = (node: Node) => textOf(node) ?? operatorOf(node) ?? keyOf(node);

/** The operator of `a + b`: a child of its node, and a mark as that of `-a` is. */
const isOperator = ({ parent, pos }: Node) =>
  isBinaryExpression(parent) && parent.operatorToken.pos === pos;

/** The place of a mark in a shape. No text of code has it: `JSON.stringify` writes it escaped. */
const hole = String.fromCharCode(0);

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
  /** What fills each hole of the shape, in its order. */
  marks: string[] = [];
  /** The first read of each variable that a function around the root gives. */
  given: Identifier[] = [];
  /** The names of the language that the code reads. */
  names: string[] = [];
  /** Whether the code reads no name of a file. */
  isClosed = true;
  private root: Fn;
  private path: string;
  private top: Same.Top;
  private count = 0;
  private numbers = new Map<Fn, Map<string, string>>();

  constructor(root: Fn, path: string, top: Same.Top) {
    this.root = root;
    this.path = path;
    this.top = top;
  }

  /** The shape of the code under a node: its text, with a hole where each mark goes. */
  of(node: Node): string {
    if (isTypeOnly(node) || node === this.ownName()) return "";
    if (isWrap(node)) return this.of(node.expression);

    this.size += 1;
    if (reads(node)) return this.nameOf(node);
    if (isOperator(node)) return this.spot(`${SyntaxKind[node.kind]}()`);

    const mark = markOf(node);
    const head = `${SyntaxKind[node.kind]}${mark === undefined ? "" : this.spot(mark)}`;
    const parts: string[] = [];
    node.forEachChild((child) => {
      parts.push(this.of(child));
    });
    return `${head}${partsOf(node) ?? ""}(${parts.filter(Boolean).join(",")})`;
  }

  private spot(mark: string) {
    this.marks.push(mark);
    return hole;
  }

  /** The function's own name is no part of its code: `keyOf` and `idOf` may be one function. */
  private ownName() {
    return isArrowFunction(this.root) ? undefined : this.root.name;
  }

  private nameOf(node: Identifier) {
    return this.variableOf(node) ?? this.spot(this.outerOf(node.text));
  }

  /** A name that no function declares: an import, a name of the file, or one of the language. */
  private outerOf(name: string) {
    const imported = this.top.imports.get(name);
    const isOwn = this.top.own.has(name);
    if (imported || isOwn) this.isClosed = false;
    else this.names.push(name);

    if (imported) return `@${imported}`;
    return isOwn ? `~${this.path}#${name}` : `:${name}`;
  }

  /** A name that a function around the node declares, or the root's own name. */
  private variableOf(node: Identifier) {
    const name = node.text;
    const self = isFunctionDeclaration(this.root) ? this.root.name?.text : undefined;

    let isInside = true;
    for (let fn = enclosingFn(node); fn; fn = enclosingFn(fn)) {
      if (namesOf(fn).has(name)) return this.numberOf(fn, node, isInside);
      if (fn === this.root && name === self) return "$self";
      if (fn === this.root) isInside = false;
    }
    return undefined;
  }

  /** The number of a variable: one for each function that declares the name. */
  private numberOf(fn: Fn, node: Identifier, isInside: boolean) {
    const known = this.numbers.get(fn) ?? new Map<string, string>();
    const number = known.get(node.text);
    if (number) return number;

    if (!isInside) this.given.push(node);
    const next = `$${(this.count += 1)}`;
    this.numbers.set(fn, known.set(node.text, next));
    return next;
  }
}

/** A shape with each of its holes filled: the text of the code. */
function filled(shape: string, marks: readonly string[]) {
  let at = 0;
  return shape.replaceAll(hole, () => marks[at++] ?? "");
}

/** The code of one function of a file (ADR 0245, ADR 0248). */
export function codeOf(path: string, top: Same.Top, fn: Fn): Same.Code {
  const text = new Text(fn, path, top);
  const shape = text.of(fn);
  const { marks, size, given, names, isClosed } = text;
  return { text: filled(shape, marks), shape, marks, size, given, names, isClosed };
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

/**
 * The least size of a copy that fails the check as a new one (ADR 0247): the defaults of jscpd,
 * the common copy finder for JavaScript. A copy must have both.
 */
const bigMin = { tokens: 50, lines: 5 };

/**
 * One token of a text: a text or a comment first, so `//` in a text starts no comment; then a
 * name or a number, an operator of two or three marks, or one mark.
 */
const token =
  /`(?:\\[^]|[^`\\])*`|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|\/\*[^]*?\*\/|\/\/.*|[\w$]+|=>|[=!]==?|[<>]=|&&|\|\||\?\?|\?\.|\.{3}|\S/g;

const isComment = (text: string) => /^\/[*/]/.test(text);

/** The size of a function's text as a copy finder counts it: its tokens, with no comment, and its lines. */
function measured(text: string) {
  const tokens = Array.from(text.matchAll(token)).filter(([one]) => !isComment(one));
  return { tokens: tokens.length, lines: text.split("\n").length };
}

/** Each function of a file that is big enough for a same line. */
export function sameIn(file: Exits.File): Same.Place[] {
  const { path, source } = file;
  const top = topOf(file);

  return codeIn(source)
    .filter(isFn)
    .flatMap((fn) => {
      const { text, shape, marks, size } = codeOf(path, top, fn);
      if (size < sizeMin) return [];

      const line = source.getLineAndCharacterOfPosition(fn.getStart()).line + 1;
      const at = { path, owner: ownerOf(fn), line, start: fn.pos, end: fn.end };
      const sized = measured(source.text.slice(fn.getStart(), fn.end));
      return [{ key: hashOf(text), shape: hashOf(shape), marks, size, ...sized, ...at }];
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

const labelOf = (key: string, places: readonly string[]) => `same ${key} ${places.join(" ")}`;

const byPlace = (a: Same.Place, b: Same.Place) =>
  a.path === b.path ? a.start - b.start : a.path < b.path ? -1 : 1;

/** The line of one function's places: it points at the first, so a warning can too. */
function rowOf(places: readonly Same.Place[]): Same.Row[] {
  const [first] = places;
  if (!first) return [];

  const names = places.map(({ path, owner }) => (owner ? `${path}#${owner}` : path));
  const key = first.key.slice(0, 8);
  const spots = places.map(({ path, line }) => ({ path, line }));
  const at = { path: first.path, line: first.line, label: labelOf(key, names), parts: [] };
  const tokens = Math.min(...places.map((place) => place.tokens));
  const lines = Math.min(...places.map((place) => place.lines));
  return [{ ...at, key, size: first.size, tokens, lines, places: names, spots }];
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

/**
 * The same lines of a committed `tinker.graph`. An op labelled `same` has `exits{…}` as its
 * second word, so it is none.
 */
export function knownSame(text: string): Same.Known[] {
  return text.split("\n").flatMap((line) => {
    const [word, key, ...places] = line.trim().split(" ");
    return word === "same" && key && !key.startsWith("exits{") ? [{ key, places }] : [];
  });
}

/** Where `places` has a place more than `known` has: `a a b` against `a b` is the second `a`. */
function extraIn(places: readonly string[], known: readonly string[]) {
  const left = [...known];
  return places.flatMap((place, index) => {
    const at = left.indexOf(place);
    if (at < 0) return [index];

    left.splice(at, 1);
    return [];
  });
}

/**
 * Whether the file agrees to a line (ADR 0246): it has the same code in as many places or more,
 * or it has each of the places. The first holds through a move or a new name of a holder, the
 * second through one edit of every copy. A copy under the least size is a fact only: the file
 * takes it (ADR 0247).
 */
const agrees = (row: Same.Row, known: readonly Same.Known[]) =>
  row.tokens < bigMin.tokens ||
  row.lines < bigMin.lines ||
  known.some(
    ({ key, places }) =>
      (key === row.key && row.places.length <= places.length) ||
      extraIn(row.places, places).length === 0,
  );

/** The known line that a new copy grew from: the one of its code, or one whose places it has. */
const grewFrom = (row: Same.Row, known: readonly Same.Known[]) =>
  known.find(({ key }) => key === row.key) ??
  known.find(({ places }) => extraIn(places, row.places).length === 0);

/** The finding of a new copy: at its first place that the known line does not have. */
function newCopy({ places, spots }: Same.Row, old: Same.Known | undefined): Tools.Found[] {
  const [at = 0] = extraIn(places, old?.places ?? places);
  const spot = spots[at];
  const place = places[at];
  if (!spot || !place) return [];

  const others = places.filter((_, index) => index !== at).join(" and ");
  const what = `a new copy: ${place} has the code of ${others}`;
  return [
    { ...spot, rule: "tinker/same", what, help: "keep one of them, and use it in each place" },
  ];
}

/**
 * The same lines as `tinker.graph` may hold them, and a finding for each new copy (ADR 0246).
 * The file is the list of the copies that the app has: a line that it does not agree to is not
 * written, and the line it grew from stays as the file has it. `known` is `undefined` for a file
 * that can hold no same line (none yet, or one of an older format): then each line is known.
 */
export function sameAgainst(rows: readonly Same.Row[], known: readonly Same.Known[] | undefined) {
  if (!known) return { kept: [...rows], fresh: [] };

  const fresh = rows.filter((row) => !agrees(row, known));
  const kept = rows.flatMap((row): Graph.Row[] => {
    if (!fresh.includes(row)) return [row];
    const old = grewFrom(row, known);
    const { path, line } = row;
    return old ? [{ path, line, label: labelOf(old.key, old.places), parts: [] }] : [];
  });
  return { kept, fresh: fresh.flatMap((row) => newCopy(row, grewFrom(row, known))) };
}
