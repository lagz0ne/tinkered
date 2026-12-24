import { SyntaxKind } from "typescript-api/ast";
import type {
  BindingElement,
  Expression,
  Identifier,
  Node,
  ParameterDeclaration,
  PropertyAccessExpression,
} from "typescript-api/ast";
import {
  isArrowFunction,
  isAwaitExpression,
  isBinaryExpression,
  isCallExpression,
  isClassDeclaration,
  isClassExpression,
  isFunctionDeclaration,
  isFunctionExpression,
  isGetAccessorDeclaration,
  isIdentifier,
  isInterfaceDeclaration,
  isMethodDeclaration,
  isModuleDeclaration,
  isNewExpression,
  isObjectBindingPattern,
  isParenthesizedExpression,
  isPropertyAccessExpression,
  isPropertyAssignment,
  isTaggedTemplateExpression,
  isTypeNode,
  isVariableDeclaration,
} from "typescript-api/ast/is";
import type { NodeHandle } from "typescript-api/sync";

import { isCoreFile, ownSymbol } from "@/core-code";
import type { Exits } from "@/exits";
import { packageOf } from "@/place";
import { isStringLiteralLike, once } from "@/typed";
import type { Typed } from "@/typed";

import { isFunction } from "./change";
import { isDatabase } from "./database";
import { unseen } from "./file";
import { functionOf } from "./reader";
import { keyText } from "./units";

/** Where code outside the app comes from, by its file: the word a need of it gets. */
const sources: readonly { file: RegExp; word: string }[] = [
  { file: /[/\\]lib\.es[^/\\]*\.d\.ts$/, word: "language" },
  { file: /[/\\]lib\.[^/\\]*\.d\.ts$/, word: "page" },
  { file: /[/\\]bun-types[/\\]sqlite\.d\.ts$/, word: "bun:sqlite" },
  { file: /[/\\]bun-types[/\\]sql\.d\.ts$/, word: "bun:sql" },
  { file: /[/\\](bun-types|@types[/\\]bun)[/\\]/, word: "bun" },
  { file: /[/\\]@types[/\\]node[/\\]/, word: "node" },
];

/** Core makes the units; zod is its own peer, and only makes and checks values. */
const free = new Set(["language", "@tinkered/core", "zod"]);

/** The host or the package a file is of; none for a file of the app. */
const sourceOf = once(
  (path: string) =>
    sources.find(({ file }) => file.test(path))?.word ??
    (isCoreFile(path) ? "@tinkered/core" : packageOf(path)?.replace("@types/", "")),
);

/** What the language gives that is not the same on each call. */
const changing = new Set(["Date.now", "Math.random", "Temporal.Now"]);

/** What a host gives that only makes a value from its arguments. */
const values = new Set([
  "AbortController",
  "Blob",
  "Bun",
  "Body",
  "bun.CryptoHasher",
  "bun.TOML",
  "bun.escapeHTML",
  "bun.hash",
  "Buffer",
  "BufferConstructor",
  "PlatformPath",
  "path.join",
  "BodyInit",
  "CryptoHasher",
  "File",
  "FormData",
  "Headers",
  "Request",
  "Response",
  "TextDecoder",
  "TextEncoder",
  "URL",
  "URLSearchParams",
  "atob",
  "btoa",
  "structuredClone",
]);

/** A name in code that is a use of what it names: not a member's name, nor a property's key. */
function isUse(name: Identifier) {
  const { parent } = name;
  if (isPropertyAccessExpression(parent)) return parent.expression === name;
  return !(isPropertyAssignment(parent) && parent.name === name);
}

/** `Date.now` for `Date` when the code calls its `now`, else the name. */
function wordOf(name: Identifier) {
  const { parent } = name;
  return isPropertyAccessExpression(parent) && parent.expression === name
    ? `${name.text}.${parent.name.text}`
    : name.text;
}

/**
 * `new Date` and `Date` with no input read the clock; `new Date(at)`, `Date.parse(text)` and
 * `at instanceof Date` do not. Any other use may: `const { now } = Date`.
 */
function readsClock(name: Identifier) {
  const { parent } = name;
  if (name.text !== "Date") return false;
  if (isNewExpression(parent)) return !parent.arguments?.length;
  return !isPropertyAccessExpression(parent) && !isBinaryExpression(parent);
}

/** `format()` of `Intl.DateTimeFormat`, given no time. */
const formatsNow = (node: Node) =>
  isCallExpression(node) &&
  isPropertyAccessExpression(node.expression) &&
  /^format(?:ToParts)?$/.test(node.expression.name.text) &&
  !node.arguments.length;

const isWithin = (node: Node, body: Node) =>
  node.getSourceFile() === body.getSourceFile() && node.pos >= body.pos && node.end <= body.end;

/** The forms of code the app writes outside an operation: a guard, a helper, a getter, a class. */
const written = [
  isFunctionDeclaration,
  isArrowFunction,
  isFunctionExpression,
  isMethodDeclaration,
  isGetAccessorDeclaration,
  isClassDeclaration,
  isClassExpression,
];

const helperOf = (node: Node | undefined) =>
  node && written.some((is) => is(node)) ? node : undefined;

/**
 * What a host's member is a part of: `HTMLElement` for `focus`, `URL` for `createObjectURL` of
 * `declare var URL: { … }`, `Bun.file` for a function of the namespace `Bun`.
 */
function ownerOf(member: Node | undefined): string | undefined {
  const parent = member?.parent;
  if (!parent) return undefined;
  if (isModuleDeclaration(parent)) return parent.name.text;

  const named =
    isInterfaceDeclaration(parent) || isClassDeclaration(parent) || isVariableDeclaration(parent);
  return named ? parent.name?.getText() : ownerOf(parent);
}

/** The value a member's or a const's declaration holds, or the declaration. */
const valueIn = (node: Node | undefined) =>
  node && (isPropertyAssignment(node) || isVariableDeclaration(node)) ? node.initializer : node;

/** State of a module, or of a function that made the value. */
export const state = "state";

/** A callee the reader can follow: a member, or a function written in place. */
function isFollowed(callee: Expression): boolean {
  if (isParenthesizedExpression(callee)) return isFollowed(callee.expression);
  return (
    isPropertyAccessExpression(callee) ||
    isFunction(callee) ||
    callee.kind === SyntaxKind.SuperKeyword
  );
}

/** What a call names, when the code cannot say which function it is: one handed in. */
const handedIn = "given";

/** Whether a member is called, or made with `new`. */
const isCalled = (access: PropertyAccessExpression) =>
  (isCallExpression(access.parent) || isNewExpression(access.parent)) &&
  access.parent.expression === access;

/**
 * Reads one `run` for what it takes from outside. The app's own plain functions are read too, in
 * place: a guard that reads the clock is a run that reads the clock.
 */
class Needs {
  found = new Set<string>();
  /** The code read so far: the `run`, then each helper it reaches. */
  readonly read = new Set<Node>();
  private checker: Typed.Checker;
  /** The declarations that a run takes a value from, and that may keep what a call left in them. */
  readonly holds = new Set<Node>();
  private tools = new Set<string>();

  constructor(checker: Typed.Checker) {
    this.checker = checker;
  }

  /** The tools a `run` takes from its second parameter, past its input. */
  takes(param: ParameterDeclaration | undefined) {
    if (!param) return;
    if (!isObjectBindingPattern(param.name)) return void this.found.add(unseen);
    for (const element of param.name.elements) this.tool(element);
  }

  private tool({ propertyName, name, dotDotDotToken }: BindingElement) {
    const key = dotDotDotToken ? undefined : keyText(propertyName ?? name);
    if (key !== "input") this.found.add(key ?? unseen);
    if (name && isIdentifier(name)) this.tools.add(name.text);
  }

  code(body: Node) {
    if (this.read.has(body)) return;
    this.read.add(body);

    const visit = (node: Node) => {
      if (isTypeNode(node)) return;
      this.at(node, body);
      node.forEachChild(visit);
    };
    visit(body);
  }

  private at(node: Node, body: Node) {
    if (isAwaitExpression(node)) this.found.add("await");
    if (formatsNow(node)) this.found.add("Date.now");
    if (isPropertyAccessExpression(node)) this.member(node);
    if (isIdentifier(node) && isUse(node)) this.name(node, body);
    this.calls(node);
  }

  private calls(node: Node) {
    if (isTaggedTemplateExpression(node)) this.called(node.tag);
    if (isCallExpression(node) || isNewExpression(node)) {
      this.called(node.expression, node.arguments);
    }
  }

  /** The declaration of a name or a member, and where it comes from. */
  private origin(name: Node) {
    const [declared] = ownSymbol(this.checker, name)?.declarations ?? [];
    return declared && { declared, source: sourceOf(declared.path) };
  }

  /**
   * A call the code cannot follow: a function handed in (a tag's value, a part of the input, a
   * `const` a call made), or one picked at run time, as `table[input]()`. An argument that is such
   * a function counts too: `texts.map(say)`. A call of an `import(…)` runs its package.
   */
  private called(callee: Expression, given: readonly Expression[] = []) {
    if (callee.kind === SyntaxKind.ImportKeyword) return this.imported(given[0]);
    if (isIdentifier(callee)) this.handed(callee);
    else if (!this.canFollow(callee)) this.found.add(handedIn);
    for (const each of given.filter(isIdentifier)) if (this.isCallable(each)) this.handed(each);
  }

  /** A callee the reader has. `db.transaction(() => …)()` gives back the function it was given. */
  private canFollow(callee: Expression) {
    if (isFollowed(callee)) return true;
    if (!isCallExpression(callee) || !isPropertyAccessExpression(callee.expression)) return false;
    return this.origin(callee.expression.name)?.source === "bun:sqlite";
  }

  private isCallable(name: Identifier) {
    return this.checker.getTypeAtLocation(name).getCallSignatures().length > 0;
  }

  private handed(name: Identifier) {
    const from = this.origin(name);
    if (!from || from.source || this.tools.has(name.text)) return;
    if (!helperOf(valueIn(this.checker.nodeOf(from.declared)))) this.found.add(handedIn);
  }

  private imported(from: Expression | undefined) {
    const name = from && isStringLiteralLike(from) ? from.text : undefined;
    if (name === undefined) this.found.add(handedIn);
    else if (!/^[.@~]\//.test(name)) this.found.add(name.startsWith("node:") ? "node" : name);
  }

  /**
   * A member of a value: what the language or a plain value has is free, the rest is a need. A
   * method that hands on the database is not read: what is done with it is in `tables{}`.
   */
  private member(access: PropertyAccessExpression) {
    const from = this.origin(access.name);
    if (!from) return;
    const { declared, source } = from;
    if (source) return this.outside(source, declared, access.name.text);

    const made = this.checker.nodeOf(declared);
    const node = valueIn(made);
    if (made) this.kept(made);
    if (node && isGetAccessorDeclaration(node)) this.code(node);
    else if (isCalled(access) && !isDatabase(this.checker, access.parent)) {
      this.body(node, handedIn);
    }
  }

  /** A `const` of a module, by the module's name: `all.hits`. */
  private kept(made: Node) {
    if (isVariableDeclaration(made)) this.holds.add(made);
  }

  /** What the host or a package gives, but for a type that only makes and holds a value. */
  private outside(source: string, declared: NodeHandle, name: string) {
    if (free.has(source) || values.has(name)) return;
    const owner = ownerOf(this.checker.nodeOf(declared));
    if (owner && (values.has(owner) || values.has(`${owner}.${name}`))) return;
    this.found.add(source);
  }

  /** The code of an app function, read in place; `other` for a value that is none. */
  private body(value: Node | undefined, other: string | undefined) {
    const code = helperOf(value);
    if (code) this.code(code);
    else if (other) this.found.add(other);
  }

  /** Whether a declaration is in code this run makes anew: its state is the run's own. */
  private isOwn(node: Node, body: Node) {
    return isWithin(node, body) || [...this.read].some((each) => isWithin(node, each));
  }

  private name(name: Identifier, body: Node) {
    this.word(name);
    const from = this.origin(name);
    if (!from) return;
    const { declared, source } = from;
    if (source) return this.outside(source, declared, name.text);

    const node = this.checker.nodeOf(declared);
    if (!node || this.isOwn(node, body)) return;
    this.body(valueIn(node), undefined);
    this.holds.add(node);
  }

  /** What the language's own names give that is not the same on each call. */
  private word(name: Identifier) {
    const word = wordOf(name);
    if (readsClock(name)) this.found.add("Date.now");
    if (changing.has(word)) this.found.add(word);
    if (name.text === "globalThis") this.found.add(state);
  }
}

/**
 * What a `run` takes from outside its deps and its input: a tool of its second parameter
 * (`clock`, `raise`), a wait, or something of the host or a package. With no `reads{}`,
 * `writes{}` or `uses{}`, and calls that are the same, an operation that needs nothing gives the
 * same answer for the same input. `helpers` is the code it reads: its own, and each plain function
 * it reaches. It needs `state` too when one of `holds` is: that hangs on the whole app.
 */
export function needsOf(checker: Typed.Checker, { run }: Exits.Operation) {
  const fn = functionOf(run);
  if (!fn?.body) return { needs: [unseen], helpers: [], holds: [] };

  const needs = new Needs(checker);
  needs.takes(fn.parameters[1]);
  if (fn.modifiers?.some(({ kind }) => kind === SyntaxKind.AsyncKeyword)) needs.found.add("await");
  needs.code(fn);
  return { needs: [...needs.found], helpers: [...needs.read], holds: [...needs.holds] };
}
