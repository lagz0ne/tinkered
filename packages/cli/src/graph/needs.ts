import { NodeFlags, SyntaxKind } from "typescript-api/ast";
import type {
  BindingElement,
  Identifier,
  Node,
  ParameterDeclaration,
  PropertyAccessExpression,
} from "typescript-api/ast";
import {
  isArrowFunction,
  isAwaitExpression,
  isCallExpression,
  isClassDeclaration,
  isFunctionDeclaration,
  isFunctionExpression,
  isIdentifier,
  isInterfaceDeclaration,
  isMethodDeclaration,
  isModuleDeclaration,
  isNewExpression,
  isObjectBindingPattern,
  isPropertyAccessExpression,
  isPropertyAssignment,
  isTypeNode,
  isVariableDeclaration,
} from "typescript-api/ast/is";
import type { NodeHandle } from "typescript-api/sync";

import { isCoreFile, ownSymbol } from "@/core-code";
import type { Exits } from "@/exits";
import { packageOf } from "@/place";
import type { Typed } from "@/typed";

import { unseen } from "./file";
import { functionOf } from "./reader";
import { isDatabase } from "./tables";
import { keyText } from "./units";

/** Where code outside the app comes from, by its file: the word a need of it gets. */
const sources: readonly (readonly [RegExp, string])[] = [
  [/[/\\]lib\.es[^/\\]*\.d\.ts$/, "language"],
  [/[/\\]lib\.[^/\\]*\.d\.ts$/, "page"],
  [/[/\\](bun-types|@types[/\\]bun)[/\\]/, "bun"],
  [/[/\\]@types[/\\]node[/\\]/, "node"],
];

/** Core makes the units; zod is its own peer, and only makes and checks values. */
const free = new Set(["language", "@tinkered/core", "zod"]);

/** The host or the package a file is of; none for a file of the app. */
const sourceOf = (path: string) =>
  sources.find(([file]) => file.test(path))?.[1] ??
  (isCoreFile(path) ? "@tinkered/core" : packageOf(path)?.replace("@types/", ""));

/** What the language gives that is not the same on each call. */
const changing = new Set(["Date.now", "Math.random"]);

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

/** `Date.now` for `Date` in `Date.now()`, else the name. */
function wordOf(name: Identifier) {
  const { parent } = name;
  return isPropertyAccessExpression(parent) && parent.expression === name
    ? `${name.text}.${parent.name.text}`
    : name.text;
}

/** `new Date()` and `Date()` read the clock; `new Date(at)` makes a value. */
function readsClock(name: Identifier) {
  const { parent } = name;
  if (name.text !== "Date") return false;
  if (isNewExpression(parent)) return !parent.arguments?.length;
  return isCallExpression(parent) && parent.expression === name;
}

const isWithin = (node: Node, body: Node) =>
  node.getSourceFile() === body.getSourceFile() && node.pos >= body.pos && node.end <= body.end;

/** A function the app writes outside an operation: a guard, or a helper. */
function helperOf(node: Node | undefined) {
  if (!node) return undefined;
  const written =
    isFunctionDeclaration(node) || isArrowFunction(node) || isFunctionExpression(node);
  return written ? node : undefined;
}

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

/** Whether a declaration is a `let` or a `var` at the top of a module: state of the module. */
const isLoose = (node: Node | undefined) =>
  node !== undefined && isVariableDeclaration(node) && !(node.parent.flags & NodeFlags.Const);

/** The value a member's or a const's declaration holds, or the declaration. */
const valueIn = (node: Node | undefined) =>
  node && (isPropertyAssignment(node) || isVariableDeclaration(node)) ? node.initializer : node;

/** What a call names, when the code cannot say which function it is: one handed in. */
const given = "given";

/**
 * Reads one `run` for what it takes from outside. The app's own plain functions are read too, in
 * place: a guard that reads the clock is a run that reads the clock.
 */
class Needs {
  found = new Set<string>();
  private checker: Typed.Checker;
  private read = new Set<Node>();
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
    if (isCallExpression(node) && isIdentifier(node.expression)) this.called(node.expression);
    if (isPropertyAccessExpression(node)) this.member(node);
    if (isIdentifier(node) && isUse(node)) this.name(node, body);
  }

  /** The declaration of a name or a member, and where it comes from. */
  private origin(name: Node) {
    const [declared] = ownSymbol(this.checker, name)?.declarations ?? [];
    return declared && { declared, source: sourceOf(declared.path) };
  }

  /** A call of a function handed in: a tag's value, a part of the input, a `const` a call made. */
  private called(callee: Identifier) {
    const from = this.origin(callee);
    if (!from || from.source || this.tools.has(callee.text)) return;
    const node = from.declared.resolve();
    const known = node && (isFunctionDeclaration(node) || helperOf(valueIn(node)));
    if (!known) this.found.add(given);
  }

  /** A member of a value: what the language or a plain value has is free, the rest is a need. */
  private member(access: PropertyAccessExpression) {
    const from = this.origin(access.name);
    if (!from) return;
    const { declared, source } = from;
    if (source) return this.outside(source, declared, access.name.text);

    const called = isCallExpression(access.parent) && access.parent.expression === access;
    // A method that hands on the database: what is done with it is in `tables{}`.
    if (called && !isDatabase(this.checker, access.parent)) {
      this.body(valueIn(declared.resolve()), given);
    }
  }

  /** What the host or a package gives, but for a type that only makes and holds a value. */
  private outside(source: string, declared: NodeHandle, name: string) {
    if (free.has(source) || values.has(name)) return;
    const owner = ownerOf(declared.resolve());
    if (owner && (values.has(owner) || values.has(`${owner}.${name}`))) return;
    this.found.add(source);
  }

  /** The code of an app function, read in place; `other` for a value that is none. */
  private body(value: Node | undefined, other: string | undefined) {
    const code = value && (isMethodDeclaration(value) ? value : helperOf(value))?.body;
    if (code) this.code(code);
    else if (other) this.found.add(other);
  }

  private name(name: Identifier, body: Node) {
    const word = wordOf(name);
    if (readsClock(name)) this.found.add("Date.now");
    if (changing.has(word)) this.found.add(word);

    const from = this.origin(name);
    if (!from) return;
    const { declared, source } = from;
    if (source) return this.outside(source, declared, name.text);
    const node = declared.resolve();
    if (!node || isWithin(node, body)) return;
    this.body(valueIn(node), isLoose(node) ? "state" : undefined);
  }
}

/**
 * What a `run` takes from outside its deps and its input: a tool of its second parameter
 * (`clock`, `raise`), a wait, or something of the host or a package. With no `reads{}`,
 * `writes{}` or `uses{}`, and calls that are the same, an operation that needs nothing gives the
 * same answer for the same input.
 */
export function needsOf(checker: Typed.Checker, { run }: Exits.Operation) {
  const fn = functionOf(run);
  if (!fn?.body) return new Set([unseen]);

  const needs = new Needs(checker);
  needs.takes(fn.parameters[1]);
  if (fn.modifiers?.some(({ kind }) => kind === SyntaxKind.AsyncKeyword)) needs.found.add("await");
  needs.code(fn.body);
  return needs.found;
}
