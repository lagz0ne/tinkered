import { NodeFlags, SyntaxKind } from "typescript-api/ast";
import type { BindingName, Identifier, Node, VariableDeclaration } from "typescript-api/ast";
import {
  isArrayLiteralExpression,
  isArrowFunction,
  isAwaitExpression,
  isBindingElement,
  isCallExpression,
  isExpressionStatement,
  isFunctionDeclaration,
  isFunctionExpression,
  isIdentifier,
  isJsxAttribute,
  isMethodDeclaration,
  isNewExpression,
  isObjectLiteralExpression,
  isOmittedExpression,
  isParameterDeclaration,
  isPropertyAccessExpression,
  isPropertyAssignment,
  isTypeNode,
  isVariableDeclaration,
  isVoidExpression,
} from "typescript-api/ast/is";

import { enclosingFn, isFn, walk } from "./tree";
import type { Fn } from "./tree";

export declare namespace Closure {
  /**
   * For each function the check has asked about: each name it declares for the code inside it,
   * and whether that name is state (ADR 0205 d2). One check owns it, so a function's names are
   * read once per check, however many closures it holds.
   */
  type Scopes = Map<Fn, Map<string, boolean>>;
}

/** The names a binding declares: `a`, `{ a, b: c }`, `[a, ...b]`. */
export function bindingNames(binding: BindingName, into: Set<string>) {
  if (isIdentifier(binding)) {
    into.add(binding.text);
    return;
  }
  for (const item of binding.elements) {
    if (!isOmittedExpression(item) && item.name) bindingNames(item.name, into);
  }
}

/** The names a parameter, a variable or a function declaration declares. */
export function declares(node: Node, into: Set<string>) {
  if (isParameterDeclaration(node) || isVariableDeclaration(node)) bindingNames(node.name, into);
  if (isFunctionDeclaration(node) && node.name) into.add(node.name.text);
}

/** Every name declared inside a function, at any depth. A read of one is not a capture. */
function innerNames(fn: Fn) {
  const names = new Set<string>();
  walk(fn, (node) => declares(node, names));
  return names;
}

/** A name in a place that reads no value: a property's name, a member's key, a JSX attribute. */
function keyOnly(node: Identifier) {
  const parent = node.parent;
  if (isPropertyAccessExpression(parent)) return parent.name === node;
  if (isPropertyAssignment(parent) || isMethodDeclaration(parent)) {
    return parent.name === node;
  }
  return isJsxAttribute(parent) || (isBindingElement(parent) && parent.propertyName === node);
}

/** A name read as a value. */
function reads(node: Node): node is Identifier {
  return isIdentifier(node) && !keyOnly(node);
}

/** A read the body uses: not a name alone as a statement, not under `void` (ADR 0205 d4). */
function used(node: Node) {
  return !isExpressionStatement(node.parent) && !isVoidExpression(node.parent);
}

/**
 * The names the code under a node reads and uses, but those in `skip`. A name in a type does
 * not count. `this` counts as the name "this": no identifier has that text.
 */
function readNames(node: Node, skip: Set<string>) {
  const names = new Set<string>();
  const visit = (at: Node) => {
    if (isTypeNode(at)) return;
    if (at.kind === SyntaxKind.ThisKeyword && used(at)) names.add("this");
    if (reads(at) && used(at) && !skip.has(at.text)) names.add(at.text);
    at.forEachChild(visit);
  };
  visit(node);
  return names;
}

/**
 * A value made when the code runs: a list, an object, a `new`, a call (a tagged template is
 * one), an `await`, at any depth outside a function. Literals and operators make none; a regex
 * is a literal (ADR 0205 d2, d3).
 */
function makes(value: Node) {
  let found = false;
  const visit = (at: Node) => {
    if (found || isFn(at)) return;
    found =
      isArrayLiteralExpression(at) ||
      isObjectLiteralExpression(at) ||
      isNewExpression(at) ||
      isCallExpression(at) ||
      at.kind === SyntaxKind.TaggedTemplateExpression ||
      isAwaitExpression(at);
    at.forEachChild(visit);
  };
  visit(value);
  return found;
}

/**
 * The value of a `const`. Any other local has none here, so it is state: `let`, `var`,
 * `using`, a loop's variable, a `catch` name. `await using` carries the `const` flag too.
 */
function constValue(node: VariableDeclaration) {
  const { flags } = node.parent;
  const fixed = (flags & NodeFlags.Const) !== 0 && (flags & NodeFlags.Using) === 0;
  return fixed ? node.initializer : undefined;
}

/** A declaration of an owner: the names it binds, whether it is state, the names it is made of. */
type Source = { names: Set<string>; state: boolean; reads: Set<string> };

/** A variable's source. A function's value is made of its body: its parameters do not count. */
function variableSource(node: VariableDeclaration): Source {
  const names = new Set<string>();
  bindingNames(node.name, names);

  const value = constValue(node);
  if (!value || makes(value)) return { names, state: true, reads: new Set() };
  const reads =
    isArrowFunction(value) || isFunctionExpression(value)
      ? readNames(value.body, innerNames(value))
      : readNames(value, new Set());
  return { names, state: false, reads };
}

/** Each declaration a function makes for the code inside it: parameters, locals, functions. */
function sourcesOf(owner: Fn) {
  const sources: Source[] = owner.parameters.map((parameter) => {
    const names = new Set<string>();
    bindingNames(parameter.name, names);
    return { names, state: true, reads: new Set<string>() };
  });

  const visit = (node: Node) => {
    if (isVariableDeclaration(node)) sources.push(variableSource(node));
    if (isFunctionDeclaration(node) && node.name && node.body) {
      const names = new Set<string>();
      names.add(node.name.text);
      sources.push({ names, state: false, reads: readNames(node.body, innerNames(node)) });
    }
    if (!isFn(node)) node.forEachChild(visit);
  };
  if (owner.body) visit(owner.body);
  return sources;
}

/** Who reads each name of a scope: the sources made from it. */
function readersOf(sources: readonly Source[], scope: Map<string, boolean>) {
  const readers = new Map<string, Source[]>();
  for (const source of sources) {
    for (const name of source.reads) {
      if (!scope.has(name)) continue;
      const list = readers.get(name) ?? [];
      list.push(source);
      readers.set(name, list);
    }
  }
  return readers;
}

/** Marks each name of the queued sources as state, then each source made from one, once. */
function spread(scope: Map<string, boolean>, queue: Source[], readers: Map<string, Source[]>) {
  for (let source = queue.pop(); source; source = queue.pop()) {
    for (const name of source.names) {
      if (scope.get(name)) continue;
      scope.set(name, true);
      queue.push(...(readers.get(name) ?? []));
    }
  }
}

/**
 * Each name a function declares for the code inside it, and whether it is state (ADR 0205 d2).
 * A `const` or a function made from state is state, in any order of lines: a function used
 * above the line that declares it, or two that call each other. Each name passes its state on
 * once, so the cost grows with the names, not with their order.
 */
function scopeOf(owner: Fn, scopes: Closure.Scopes) {
  const known = scopes.get(owner);
  if (known) return known;

  const sources = sourcesOf(owner);
  const scope = new Map<string, boolean>();
  for (const { names } of sources) for (const name of names) scope.set(name, false);

  const outer = (name: string) => !scope.has(name) && stateIn(name, enclosingFn(owner), scopes);
  const queue = sources.filter(({ state, reads }) => state || [...reads].some(outer));
  spread(scope, queue, readersOf(sources, scope));
  scopes.set(owner, scope);
  return scope;
}

/** Whether a name read inside `from` is state: the nearest function that declares it says. */
function stateIn(name: string, from: Fn | undefined, scopes: Closure.Scopes): boolean {
  if (name === "this") return true;
  for (let owner = from; owner; owner = enclosingFn(owner)) {
    const state = scopeOf(owner, scopes).get(name);
    if (state !== undefined) return state;
  }
  return false;
}

/**
 * A closure: its body reads and uses state of a function around it, or `this` (ADR 0205). A
 * name it declares itself does not count; nor does a default parameter, since only the body is
 * read. A top-level name is no state. Syntax only, as ADR 0149: a read that throws its value
 * away later, or multiplies it by zero, still counts.
 */
export function holds(fn: Fn, scopes: Closure.Scopes) {
  const owner = enclosingFn(fn);
  if (!owner || !fn.body) return false;

  for (const name of readNames(fn.body, innerNames(fn))) {
    if (stateIn(name, owner, scopes)) return true;
  }
  return false;
}
