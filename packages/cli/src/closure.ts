import { NodeFlags, SyntaxKind } from "typescript-api/ast";
import type {
  BindingName,
  ClassDeclaration,
  EnumDeclaration,
  EnumMember,
  GetAccessorDeclaration,
  Identifier,
  MethodDeclaration,
  Node,
  PropertyAssignment,
  PropertyDeclaration,
  SetAccessorDeclaration,
  VariableDeclaration,
} from "typescript-api/ast";
import {
  isArrayLiteralExpression,
  isArrowFunction,
  isAsExpression,
  isAwaitExpression,
  isBinaryExpression,
  isBindingElement,
  isBreakStatement,
  isCallExpression,
  isClassDeclaration,
  isClassExpression,
  isContinueStatement,
  isEnumDeclaration,
  isEnumMember,
  isExpressionStatement,
  isForInStatement,
  isForOfStatement,
  isFunctionDeclaration,
  isFunctionExpression,
  isGetAccessorDeclaration,
  isIdentifier,
  isJsxAttribute,
  isJsxClosingElement,
  isJsxOpeningElement,
  isJsxSelfClosingElement,
  isLabeledStatement,
  isMetaProperty,
  isMethodDeclaration,
  isNewExpression,
  isNonNullExpression,
  isObjectLiteralExpression,
  isOmittedExpression,
  isParameterDeclaration,
  isParenthesizedExpression,
  isPostfixUnaryExpression,
  isPrefixUnaryExpression,
  isPropertyAccessExpression,
  isPropertyAssignment,
  isPropertyDeclaration,
  isSatisfiesExpression,
  isSetAccessorDeclaration,
  isShorthandPropertyAssignment,
  isSpreadAssignment,
  isSpreadElement,
  isTypeNode,
  isVariableDeclaration,
  isVoidExpression,
} from "typescript-api/ast/is";

import { enclosingFn, isFn } from "./tree";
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

/**
 * Adds the names declared at a node and under it, outside the functions there: variables,
 * functions, classes and enums.
 */
export function declaredUnder(node: Node, names: Set<string>) {
  declares(node, names);
  if ((isClassDeclaration(node) || isEnumDeclaration(node)) && node.name) {
    names.add(node.name.text);
  }
  if (!isFn(node)) node.forEachChild((child) => declaredUnder(child, names));
}

/**
 * The names a function declares for the code inside it: its parameters, its locals, its inner
 * functions, classes and enums, and a function expression's own name. Not the names of the
 * functions inside it. Classes and enums are added here, not in `declares`, which `where.ts`
 * shares.
 */
export function ownNames(fn: Fn) {
  const names = new Set<string>();
  for (const parameter of fn.parameters) bindingNames(parameter.name, names);
  if (isFunctionExpression(fn) && fn.name) names.add(fn.name.text);

  if (fn.body) declaredUnder(fn.body, names);
  return names;
}

/** The names hidden inside a function: those hidden around it, and those it declares. */
function hiding(hidden: Set<string>, fn: Fn) {
  const inner = new Set(hidden);
  for (const name of ownNames(fn)) inner.add(name);
  return inner;
}

/** A member's own name: of a property, a method, a field, an accessor. */
function member(
  node: Node,
): node is
  | PropertyAssignment
  | MethodDeclaration
  | PropertyDeclaration
  | GetAccessorDeclaration
  | SetAccessorDeclaration {
  return (
    isPropertyAssignment(node) ||
    isMethodDeclaration(node) ||
    isPropertyDeclaration(node) ||
    isGetAccessorDeclaration(node) ||
    isSetAccessorDeclaration(node)
  );
}

/**
 * A declaration whose name is its own: a class, an enum, an enum member. A class expression's
 * own name is hidden under it instead (`hiddenUnder`), as a function expression's is.
 */
function named(node: Node): node is ClassDeclaration | EnumDeclaration | EnumMember {
  return isClassDeclaration(node) || isEnumDeclaration(node) || isEnumMember(node);
}

/** A name that is a label: a statement's label, a `break` or `continue` target, `new.target`. */
function label(node: Node) {
  return (
    isLabeledStatement(node) ||
    isBreakStatement(node) ||
    isContinueStatement(node) ||
    isMetaProperty(node)
  );
}

/** A lowercase JSX tag, such as `<input />`: a host element, not a name. */
function hostTag(parent: Node, node: Identifier) {
  const tag =
    isJsxOpeningElement(parent) || isJsxSelfClosingElement(parent) || isJsxClosingElement(parent)
      ? parent.tagName
      : undefined;
  return tag === node && /^[a-z]/.test(node.text);
}

/**
 * A name in a place that reads no value: a property's name, a member's key, a declaration's own
 * name, a label, a JSX attribute or host tag.
 */
function keyOnly(node: Identifier) {
  const parent = node.parent;
  if (isPropertyAccessExpression(parent) || member(parent) || named(parent)) {
    return parent.name === node;
  }
  if (isBindingElement(parent)) return parent.propertyName === node;
  return isJsxAttribute(parent) || label(parent) || hostTag(parent, node);
}

/** A name read as a value. */
export function reads(node: Node): node is Identifier {
  return isIdentifier(node) && !keyOnly(node);
}

/**
 * A read the body uses: not a name alone as a statement, not under `void` (ADR 0205 d4). Parens,
 * `!`, `as` and `satisfies` keep a name alone.
 */
function used(node: Node) {
  let at = node.parent;
  while (
    isParenthesizedExpression(at) ||
    isNonNullExpression(at) ||
    isAsExpression(at) ||
    isSatisfiesExpression(at)
  ) {
    at = at.parent;
  }
  return !isExpressionStatement(at) && !isVoidExpression(at);
}

/**
 * Whether a function gives `this` to the code at a node: the nearest function around it that is
 * not an arrow is a `function`, a method, an accessor or a constructor, with no class between.
 */
function givesThis(node: Node) {
  for (let at = node.parent; at; at = at.parent) {
    if (isArrowFunction(at)) continue;
    if (isClassDeclaration(at) || isClassExpression(at)) return false;
    if (isFn(at) || at.kind === SyntaxKind.Constructor) return true;
  }
  return false;
}

/** A node with a `this` of its own: a function that is not an arrow, or a class. */
function ownsThis(node: Node) {
  return (
    (isFn(node) && !isArrowFunction(node)) || isClassDeclaration(node) || isClassExpression(node)
  );
}

/** A `this` that counts: a function around gives it (`outer`), and its value is used. */
function readsThis(at: Node, outer: boolean) {
  return outer && at.kind === SyntaxKind.ThisKeyword && used(at);
}

/** Code that names only types: a type, a type alias, an interface, a type parameter. */
function typeOnly(node: Node) {
  return (
    isTypeNode(node) ||
    node.kind === SyntaxKind.TypeAliasDeclaration ||
    node.kind === SyntaxKind.InterfaceDeclaration ||
    node.kind === SyntaxKind.TypeParameter
  );
}

/** The names hidden under a node: a function's own, and a class expression's own name. */
function hiddenUnder(at: Node, own: Set<string>) {
  if (isFn(at)) return hiding(own, at);
  if (!isClassExpression(at) || !at.name) return own;
  const inner = new Set(own);
  inner.add(at.name.text);
  return inner;
}

/**
 * The names the code under a node reads and uses, each but where a function around the read,
 * up to the node, declares it: `hidden` holds those at the node. A name in a type, or in a
 * type's own declaration, does not count. `this` counts as the name "this" (no identifier has
 * that text) when `outerThis` says a function around gives it, and only outside a function or
 * class with its own (ADR 0205 d2).
 */
function readNames(node: Node, hidden: Set<string>, outerThis: boolean) {
  const names = new Set<string>();
  const visit = (at: Node, own: Set<string>, outer: boolean) => {
    if (typeOnly(at)) return;
    if (readsThis(at, outer)) names.add("this");
    if (reads(at) && used(at) && !own.has(at.text)) names.add(at.text);

    const inner = hiddenUnder(at, own);
    const keeps = outer && !ownsThis(at);
    at.forEachChild((child) => visit(child, inner, keeps));
  };
  visit(node, hidden, outerThis);
  return names;
}

/** A destructuring target, or what holds one: a list, an object, parens, a spread. */
function pattern(node: Node) {
  return (
    isArrayLiteralExpression(node) ||
    isObjectLiteralExpression(node) ||
    isParenthesizedExpression(node) ||
    isSpreadElement(node) ||
    isSpreadAssignment(node)
  );
}

/** The names a target writes: `a`, `[a, ...b]`, `({ a, b: c })`, with defaults. */
function targetNames(target: Node, into: Set<string>) {
  if (isIdentifier(target)) into.add(target.text);
  else if (isShorthandPropertyAssignment(target)) targetNames(target.name, into);
  else if (isPropertyAssignment(target)) targetNames(target.initializer, into);
  else if (isBinaryExpression(target)) targetNames(target.left, into);
  else if (pattern(target)) target.forEachChild((child) => targetNames(child, into));
}

/** The target of `=` and each compound form, such as `+=` and `??=`. */
function assignedLeft(at: Node) {
  if (!isBinaryExpression(at)) return undefined;
  const kind = at.operatorToken.kind;
  return kind >= SyntaxKind.FirstAssignment && kind <= SyntaxKind.LastAssignment
    ? at.left
    : undefined;
}

/** The operand of `++` or `--`. */
function counted(at: Node) {
  if (!isPrefixUnaryExpression(at) && !isPostfixUnaryExpression(at)) return undefined;
  const step =
    at.operator === SyntaxKind.PlusPlusToken || at.operator === SyntaxKind.MinusMinusToken;
  return step ? at.operand : undefined;
}

/**
 * The head of a `for in` or `for of`. A declaration there (`for (const x of …)`) names no
 * target, so only a variable written without one counts.
 */
function loopTarget(at: Node) {
  if (!isForInStatement(at) && !isForOfStatement(at)) return undefined;
  return at.initializer;
}

/**
 * The names the code under a function assigns again, at any depth, but where a function inside
 * declares that name for itself: that is another variable. One walk.
 */
function assignedNames(owner: Fn) {
  const names = new Set<string>();
  const visit = (at: Node, own: Set<string>) => {
    const target = assignedLeft(at) ?? counted(at) ?? loopTarget(at);
    if (target) {
      const written = new Set<string>();
      targetNames(target, written);
      for (const name of written) if (!own.has(name)) names.add(name);
    }
    const inner = isFn(at) ? hiding(own, at) : own;
    at.forEachChild((child) => visit(child, inner));
  };
  if (owner.body) visit(owner.body, new Set());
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
 * The value a variable keeps: a `const`'s, or a `let`'s or `var`'s that nothing assigns
 * again, as ESLint's `prefer-const` reads it. A local with none is state: `using` and
 * `await using` (which carries the `const` flag too), a loop's own variable, a `catch` name.
 */
function keptValue(node: VariableDeclaration, names: Set<string>, assigned: Set<string>) {
  const { flags } = node.parent;
  if (flags & NodeFlags.Using) return undefined;
  const again = !(flags & NodeFlags.Const) && [...names].some((name) => assigned.has(name));
  return again ? undefined : node.initializer;
}

/** A declaration of an owner: the names it binds, whether it is state, the names it is made of. */
type Source = { names: Set<string>; state: boolean; reads: Set<string> };

/** A variable's source. A function's value is made of its body: its parameters do not count. */
function variableSource(node: VariableDeclaration, assigned: Set<string>): Source {
  const names = new Set<string>();
  bindingNames(node.name, names);

  const value = keptValue(node, names, assigned);
  if (!value || makes(value)) return { names, state: true, reads: new Set() };
  const reads =
    isArrowFunction(value) || isFunctionExpression(value)
      ? readNames(value.body, ownNames(value), isArrowFunction(value) && givesThis(value))
      : readNames(value, new Set(), givesThis(value));
  return { names, state: false, reads };
}

/**
 * A named function, class or enum that a function declares: no state by itself, made of what
 * it reads, as a `const` of a function is.
 */
function declarationSource(node: Node): Source | undefined {
  const names = new Set<string>();
  if (isFunctionDeclaration(node) && node.name && node.body) {
    names.add(node.name.text);
    return { names, state: false, reads: readNames(node.body, ownNames(node), false) };
  }
  if ((isClassDeclaration(node) || isEnumDeclaration(node)) && node.name) {
    names.add(node.name.text);
    return { names, state: false, reads: readNames(node, new Set(), false) };
  }
  return undefined;
}

/**
 * Each declaration a function makes for the code inside it: parameters, locals, functions,
 * classes, enums.
 */
function sourcesOf(owner: Fn) {
  const sources: Source[] = owner.parameters.map((parameter) => {
    const names = new Set<string>();
    bindingNames(parameter.name, names);
    return { names, state: true, reads: new Set<string>() };
  });

  const assigned = assignedNames(owner);
  const visit = (node: Node) => {
    if (isVariableDeclaration(node)) sources.push(variableSource(node, assigned));
    const declared = declarationSource(node);
    if (declared) sources.push(declared);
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
 * A closure: its body reads and uses state of a function around it (ADR 0205). The `this` of a
 * function around is state too, so only an arrow reads `this` as state: a method's or a
 * `function`'s own `this` is not. A name it declares itself does not count, nor one that a
 * function inside it declares, where it does; nor does a default parameter, since only the body
 * is read. A top-level name is no state. Syntax only, as ADR 0149: a read that throws its value
 * away later, or multiplies it by zero, still counts.
 */
export function holds(fn: Fn, scopes: Closure.Scopes) {
  const owner = enclosingFn(fn);
  if (!owner || !fn.body) return false;

  const outerThis = isArrowFunction(fn) && givesThis(fn);
  for (const name of readNames(fn.body, ownNames(fn), outerThis)) {
    if (stateIn(name, owner, scopes)) return true;
  }
  return false;
}
