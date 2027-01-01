import { dirname, join } from "node:path";

import { ScriptKind, SyntaxKind } from "typescript-api/ast";
import type {
  ArrayLiteralExpression,
  BindingElement,
  BindingName,
  CallExpression,
  Expression,
  FunctionDeclaration,
  ImportClause,
  ImportDeclaration,
  NewExpression,
  Node,
  ObjectLiteralExpression,
  ParameterDeclaration,
  SourceFile,
  Statement,
  StringLiteral,
  TypeNode,
  VariableDeclaration,
} from "typescript-api/ast";
import {
  isArrayLiteralExpression,
  isArrowFunction,
  isAsExpression,
  isBinaryExpression,
  isBindingElement,
  isBlock,
  isCallExpression,
  isConditionalExpression,
  isExportAssignment,
  isExpressionStatement,
  isFunctionDeclaration,
  isFunctionExpression,
  isGetAccessorDeclaration,
  isIdentifier,
  isImportDeclaration,
  isJsxElement,
  isJsxExpression,
  isJsxFragment,
  isJsxSelfClosingElement,
  isMethodDeclaration,
  isNamespaceImport,
  isNewExpression,
  isNonNullExpression,
  isObjectBindingPattern,
  isObjectLiteralExpression,
  isParameterDeclaration,
  isParenthesizedExpression,
  isPrivateIdentifier,
  isPropertyAccessExpression,
  isPropertyAssignment,
  isPropertyDeclaration,
  isQualifiedName,
  isReturnStatement,
  isSatisfiesExpression,
  isSetAccessorDeclaration,
  isShorthandPropertyAssignment,
  isSpreadElement,
  isStringLiteral,
  isTypeReferenceNode,
  isVariableDeclaration,
  isVariableStatement,
} from "typescript-api/ast/is";

import type { Check } from "./check";
import { bindingNames, holds } from "./closure";
import type { Closure } from "./closure";
import { library, outsideImport } from "./lazy";
import { enclosingFn, isFn, outermostFn, ownWalk, walk } from "./tree";
import type { Fn } from "./tree";
import { memberName, sourceOf } from "./typed";
import type { Typed } from "./typed";

/** The hooks Core 0.10.0's `capsule()` accepts (`Capsule.Hooks`). */
const hookNames = new Set(["start", "resolve", "run", "write", "close", "session"]);

/** Core calls whose direct options are graph bodies. */
const unitNames = new Set(["operation", "resource", "keyedResource", "tag", "data", "keyedData"]);

/** Calls that register a listener: the event source calls it, never app code by name. */
const listenNames = new Set([
  "addEventListener",
  "removeEventListener",
  "on",
  "once",
  "off",
  "defer",
  "dispose",
]);

/**
 * What one file knows: its path, its Core imports, its library imports, its app imports (by the
 * file they come from), the `defineMain` it imports, its hooks objects, its top-level consts, and
 * its top-level function declarations.
 */
export type File = {
  pass: Pass;
  path: string;
  source: SourceFile;
  core: Map<string, string>;
  library: Set<string>;
  app: Map<string, { from: string; name: string }>;
  mains: Set<string>;
  hooks: Set<string>;
  consts: Map<string, Expression>;
  fns: Map<string, FunctionDeclaration>;
};

/**
 * What one run shares: every file by its path without the extension, each verdict once, and the
 * state each function holds for the closures inside it.
 */
type Pass = {
  files: Map<string, File>;
  verdicts: Map<Node, boolean>;
  scopes: Closure.Scopes;
  entries: Check.Entries;
};

/**
 * Wrappers that keep the value: parens, casts, `Object.freeze(v)`, and the branches of `a || b`
 * or `c ? a : b`.
 */
function wraps(parent: Node, node: Node) {
  if (frozen(parent)) return parent.arguments[0] === node;
  if (casts.has(parent.kind)) return true;
  if (isConditionalExpression(parent)) return parent.condition !== node;
  return isBinaryExpression(parent) && logical.has(parent.operatorToken.kind);
}

/** Parens and casts: each holds the value it wraps. */
const casts = new Set([
  SyntaxKind.ParenthesizedExpression,
  SyntaxKind.AsExpression,
  SyntaxKind.SatisfiesExpression,
  SyntaxKind.NonNullExpression,
  SyntaxKind.TypeAssertionExpression,
]);

const logical = new Set([
  SyntaxKind.BarBarToken,
  SyntaxKind.QuestionQuestionToken,
  SyntaxKind.AmpersandAmpersandToken,
]);

/**
 * `Object.freeze(v)`: it hands back `v`, so it names and calls `v` as parens do (ADR 0186).
 * A frozen function stays a function.
 */
export function frozen(node: Node): node is CallExpression {
  return isCallExpression(node) && node.expression.getText() === "Object.freeze";
}

/** The outermost node that still holds this value. */
function outer(node: Node) {
  while (node.parent && wraps(node.parent, node)) node = node.parent;
  return node;
}

function textOf(name: Node | undefined) {
  if (!name) return undefined;
  if (isIdentifier(name) || isStringLiteral(name) || isPrivateIdentifier(name)) {
    return name.text;
  }
  return name.getText();
}

/** The name a function is bound to: its declaration, variable, property, or assignment. */
export function nameOf(fn: Fn) {
  if (!isFunctionExpression(fn) && !isArrowFunction(fn)) return textOf(fn.name);
  return holderName(outer(fn).parent);
}

function holderName(holder: Node) {
  if (isVariableDeclaration(holder) || isPropertyAssignment(holder)) {
    return textOf(holder.name);
  }
  if (isPropertyDeclaration(holder)) return textOf(holder.name);

  if (isBinaryExpression(holder) && holder.operatorToken.kind === SyntaxKind.EqualsToken) {
    return holder.left.getText();
  }
  return isExportAssignment(holder) ? "default" : undefined;
}

/** The object literal a named function is a member of, if any. */
export function memberOf(fn: Fn) {
  const member = isFunctionExpression(fn) || isArrowFunction(fn) ? outer(fn).parent : fn;
  const isMember =
    isPropertyAssignment(member) ||
    isMethodDeclaration(member) ||
    isGetAccessorDeclaration(member) ||
    isSetAccessorDeclaration(member);
  return isMember && isObjectLiteralExpression(member.parent) ? member.parent : undefined;
}

/**
 * The identifier a value is built from: `Bun` in `Bun.serve` or `new Bun.Glob("*").scanSync()`,
 * `f` in `f<T>()(...)`, the shared root of an array's spreads in `[...xs].map`.
 */
function calleeRoot(expression: Expression): string | undefined {
  if (isIdentifier(expression)) return expression.text;
  if (isArrayLiteralExpression(expression)) return spreadRoot(expression);
  const next = builtOn(expression);
  return next && calleeRoot(next);
}

/** What an expression builds on: a receiver, a called or constructed value, a cast's value. */
function builtOn(expression: Expression) {
  const steps =
    isPropertyAccessExpression(expression) ||
    isCallExpression(expression) ||
    isNewExpression(expression) ||
    isParenthesizedExpression(expression) ||
    isAsExpression(expression) ||
    isSatisfiesExpression(expression) ||
    isNonNullExpression(expression);
  return steps ? expression.expression : undefined;
}

/** `[...xs, ...ys]`: the root every spread shares, when each item is a spread. */
function spreadRoot(array: ArrayLiteralExpression) {
  const roots = array.elements.map((item) =>
    isSpreadElement(item) ? calleeRoot(item.expression) : undefined,
  );
  const [first] = roots;
  return first && roots.every((root) => root === first) ? first : undefined;
}

/** The file an app import names, by its path without the extension. */
export function appFile(file: File, specifier: string) {
  const path = specifier.startsWith("~/")
    ? `tinker/${specifier.slice(2)}`
    : specifier.startsWith("@/")
      ? `src/${specifier.slice(2)}`
      : join(dirname(file.path), specifier);
  return stem(path);
}

function stem(path: string) {
  return path.replace(/\.[mc]?tsx?$/, "");
}

/**
 * Platform classes whose options the platform calls. Only the direct callee counts:
 * `new ReadableStream({...})` is a library call, but a const built on one is not a library
 * value (a Proxy returns its app target). Only the ones the app uses; add one with its reason.
 */
const platformNames = new Set([
  /** A stream source: the stream calls `start`, `pull` and `cancel`. */
  "ReadableStream",
  /** A proxy handler: the proxy calls its traps (`get`, `set`, ...). */
  "Proxy",
  /** A stream step: the stream calls `transform` and `flush`. */
  "TransformStream",
]);

/** `new X({...})` with X on the platform list, as the direct callee. */
function platformCall(call: CallExpression | NewExpression) {
  return (
    isNewExpression(call) &&
    isIdentifier(call.expression) &&
    platformNames.has(call.expression.text)
  );
}

/**
 * A name whose value comes from a library: imported from a package, the `Bun` global, or a
 * top-level const built on one, here or in the app file it is imported from (no barrels).
 */
function libraryValue(file: File, name: string, depth = 0): boolean {
  if (name === "Bun" || file.library.has(name)) return true;
  if (depth > 8) return false;

  const value = file.consts.get(name);
  const root = value && calleeRoot(value);
  return root ? libraryValue(file, root, depth + 1) : importedValue(file, name, depth);
}

function importedValue(file: File, name: string, depth: number) {
  const from = file.app.get(name);
  const target =
    from && (file.pass.files.get(from.from) ?? file.pass.files.get(`${from.from}/index`));
  return !!target && libraryValue(target, from.name, depth + 1);
}

/**
 * A library value where `at` stands: a library value of the file, or a local of a function
 * around it that comes from a module resource, as `x` in `depends: { x: betterAuthModule }`,
 * `betterAuth` in `const { betterAuth } = x`, or `db` in `const db = new x.Kysely({...})`.
 */
function libraryAt(file: File, name: string, at: Node, depth = 0): boolean {
  if (libraryValue(file, name)) return true;
  if (depth > 8) return false;

  for (let fn = enclosingFn(at); fn; fn = enclosingFn(fn)) {
    const bound = bindingIn(file, fn, name);
    if (bound === undefined) continue;
    if (typeof bound === "boolean") return bound;
    const root = calleeRoot(bound.value);
    return !!root && libraryAt(file, root, bound.at, depth + 1);
  }
  return false;
}

/**
 * How a function binds a name: a module-resource dependency (true), another parameter (false),
 * a local built on a value (that value), or not at all (undefined).
 */
function bindingIn(file: File, fn: Fn, name: string) {
  for (const [index, parameter] of fn.parameters.entries()) {
    const item = bindsName(parameter.name, name);
    if (!item) continue;
    return index === 0 && isBindingElement(item) && moduleDependency(file, fn, item);
  }

  const found: VariableDeclaration[] = [];
  if (fn.body) {
    ownWalk(fn.body, (node) => {
      if (isVariableDeclaration(node) && bindsName(node.name, name)) found.push(node);
    });
  }
  const [local] = found;
  return local && (local.initializer ? { value: local.initializer, at: local } : false);
}

/** The binding of a name in `name` or in `{ name }`, if it binds it. */
function bindsName(binding: BindingName, name: string) {
  if (isIdentifier(binding)) return binding.text === name ? binding : undefined;
  if (!isObjectBindingPattern(binding)) return undefined;
  return binding.elements.find(
    (item) => item.name && isIdentifier(item.name) && item.name.text === name,
  );
}

/** A dependency of a Core unit's option, taken from its first parameter: a module resource. */
function moduleDependency(file: File, fn: Fn, item: BindingElement) {
  const object = memberOf(fn);
  if (!object || !unitNames.has(coreCall(file, object) ?? "")) return false;

  const key = textOf(item.propertyName ?? item.name);
  const value = property(property(object, "depends"), key);
  return !!value && isIdentifier(value) && moduleResource(file, value.text);
}

/** The value of a property of an object literal: `{ name: value }` or `{ name }`. */
export function property(object: Node | undefined, name: string | undefined) {
  if (!object || !isObjectLiteralExpression(object)) return undefined;
  for (const item of object.properties) {
    if (textOf(memberName(item)) !== name) continue;
    if (isPropertyAssignment(item)) return item.initializer;
    if (isShorthandPropertyAssignment(item)) return item.name;
    if (isMethodDeclaration(item)) return item;
  }
}

/**
 * A Core `resource` whose factory returns `import("<package>")`, here or in the app file it is
 * imported from. An app path (`~/x`, `./x`) is app code, not a library.
 */
function moduleResource(file: File, name: string, depth = 0): boolean {
  if (depth > 8) return false;
  const value = file.consts.get(name);
  if (value) return libraryResource(file, value);

  const from = file.app.get(name);
  const target =
    from && (file.pass.files.get(from.from) ?? file.pass.files.get(`${from.from}/index`));
  return !!target && moduleResource(target, from.name, depth + 1);
}

/**
 * A `resource({ factory })` call whose factory imports a package, in any shape. `tinker/module`
 * owns the shape (ADR 0198), so a wrong one is read as a library here: one mistake, one finding.
 */
function libraryResource(file: File, value: Node) {
  if (!isCallExpression(value) || !isIdentifier(value.expression)) return false;
  const maker = file.core.get(value.expression.text);
  if (maker !== "resource" && maker !== "keyedResource") return false;

  const factory = property(value.arguments.at(0), "factory");
  return !!factory && isFn(factory) && outsideImport(factory) !== undefined;
}

/** The call this node is a direct argument of. */
function argumentOf(node: Node) {
  const call = outer(node).parent;
  if (!isCallExpression(call) && !isNewExpression(call)) return undefined;
  return call.arguments?.includes(outer(node) as Expression) ? call : undefined;
}

/** The Core name a call's callee is imported as: `operation`, `capsule`, ... */
export function coreCall(file: File, node: Node) {
  const call = argumentOf(node);
  return call && isIdentifier(call.expression) ? file.core.get(call.expression.text) : undefined;
}

/** A capsule's hooks: `capsule({ hooks: {...} })`, or an object typed or passed as hooks. */
function isHooks(file: File, object: ObjectLiteralExpression) {
  const holder = outer(object).parent;
  if (isPropertyAssignment(holder) && textOf(holder.name) === "hooks") {
    return coreCall(file, holder.parent) === "capsule";
  }
  if (!isVariableDeclaration(holder) || !isIdentifier(holder.name)) return false;
  return file.hooks.has(holder.name.text) || hooksType(file, holder.type);
}

function hooksType(file: File, type: TypeNode | undefined) {
  if (!type || !isTypeReferenceNode(type) || !isQualifiedName(type.typeName)) return false;
  const { left, right } = type.typeName;
  return isIdentifier(left) && file.core.get(left.text) === "Capsule" && right.text === "Hooks";
}

/** A direct option of a Core unit, or a hook of a capsule. */
export function graphOption(file: File, fn: Fn) {
  const object = memberOf(fn);
  if (!object) return false;
  if (unitNames.has(coreCall(file, object) ?? "")) return true;
  return hookNames.has(nameOf(fn) ?? "") && isHooks(file, object);
}

/**
 * The unit a graph body belongs to, by name (ADR 0199): the `label` string of its Core call,
 * else the `const` that holds the call. A capsule hook takes its capsule's; a hooks object held
 * by a name of its own takes that name. None: the unit has no name the syntax can read.
 */
export function unitLabel(file: File, fn: Fn) {
  const object = memberOf(fn);
  const holder = object && outer(object).parent;
  const options = capsuleOptions(holder) ?? object;
  const label = property(options, "label");
  if (label && isStringLiteral(label)) return label.text;

  const call = options && argumentOf(options);
  return heldName(call ? outer(call).parent : holder);
}

/** Hooks written in place, `capsule({ hooks: { … } })`: the capsule's options. */
function capsuleOptions(holder: Node | undefined) {
  if (!holder || !isPropertyAssignment(holder) || textOf(holder.name) !== "hooks") return undefined;
  return holder.parent;
}

/** The name of a `const`, when the node is its declaration. */
function heldName(node: Node | undefined) {
  return node && isVariableDeclaration(node) && isIdentifier(node.name)
    ? node.name.text
    : undefined;
}

/** The list an object is an item of, written in place, or the object itself. */
function listOf(node: Node) {
  const item = outer(node).parent;
  return isArrayLiteralExpression(item) ? item : node;
}

/**
 * Inside the options of a library call, at any depth, through a list written in place too
 * (`Bun.build({ plugins: [{ setup }] })`, #70). Core calls are graph options instead.
 */
function nativeOption(file: File, fn: Fn) {
  let node: Node | undefined = memberOf(fn);
  while (node && isObjectLiteralExpression(node)) {
    const at = listOf(node);
    const holder = outer(at).parent;
    if (!isPropertyAssignment(holder)) {
      node = at;
      break;
    }
    node = holder.parent;
  }

  const call = node && argumentOf(node);
  if (!call) return false;
  const name = calleeRoot(call.expression);
  return platformCall(call) || (!!name && libraryAt(file, name, call));
}

/** A use of a name as a value: not a callee, not a property's receiver or key. */
function valueUse(node: Node, name: string) {
  if (!isIdentifier(node) || node.text !== name) return false;
  const parent = node.parent;
  if (isCallExpression(parent) && parent.expression === node) return false;
  if (isPropertyAccessExpression(parent)) return false;
  return !(isPropertyAssignment(parent) && parent.name === node);
}

/** The values a function returns: each `return` of its own, or its expression body. */
function returnsOf(owner: Fn) {
  const found: Node[] = [];
  if (owner.body && !isBlock(owner.body)) found.push(owner.body);
  if (owner.body) {
    ownWalk(owner.body, (node) => {
      if (isReturnStatement(node) && node.expression) found.push(node.expression);
    });
  }
  return found;
}

function returnsName(owner: Fn, name: string) {
  let found = false;
  for (const value of returnsOf(owner)) {
    walk(value, (node) => {
      found ||= valueUse(node, name);
    });
  }
  return found;
}

/** The owner returns this object: directly, inside a returned object, or through a local name. */
function returned(owner: Fn, object: Node) {
  let node = outer(object);
  while (isPropertyAssignment(node.parent) && isObjectLiteralExpression(node.parent.parent)) {
    node = outer(node.parent.parent);
  }
  if (returnsOf(owner).includes(node)) return true;

  const holder = node.parent;
  return isVariableDeclaration(holder) && isIdentifier(holder.name)
    ? returnsName(owner, holder.name.text)
    : false;
}

/** Handed to a call: an argument, a property of an argument, or a JSX attribute. */
function handed(node: Node) {
  const parent = outer(node).parent;
  if (argumentOf(node) || isJsxExpression(parent)) return true;
  if (!isShorthandPropertyAssignment(parent) && !isPropertyAssignment(parent)) return false;
  return isObjectLiteralExpression(parent.parent) && !!argumentOf(parent.parent);
}

function handsName(owner: Fn, name: string) {
  let found = false;
  walk(owner.body!, (node) => {
    found ||= valueUse(node, name) && handed(node);
  });
  return found;
}

/** Named inside a passing function, which returns it or hands it to a call. */
function owned(file: File, fn: Fn, name: string) {
  const object = memberOf(fn);
  const owner = enclosingFn(object ?? fn);
  if (!owner || !passes(file, owner)) return false;
  if (object) return returned(owner, object);
  return returnsName(owner, name) || handsName(owner, name);
}

function hasJsx(node: Node) {
  let found = false;
  ownWalk(node, (child) => {
    found ||= isJsxElement(child) || isJsxSelfClosingElement(child) || isJsxFragment(child);
  });
  return found;
}

/** A React component: capitalized, at most one parameter (its props), and it returns JSX. */
function component(file: File, fn: Fn, name: string) {
  const own = isFunctionExpression(fn) ? (textOf(fn.name) ?? name) : name;
  if (!file.path.endsWith(".tsx") || !/^[A-Z]/.test(own)) return false;
  return fn.parameters.length <= 1 && !!fn.body && hasJsx(fn.body);
}

/**
 * Written where it is used: a JSX attribute, a returned value, or an argument of a call that
 * takes callbacks. An array item stands where its array stands, so `const [f] = [() => 1]` is
 * named.
 */
function inline(file: File, node: Node): boolean {
  node = outer(node);
  const parent = node.parent;
  if (isArrayLiteralExpression(parent)) return inline(file, parent);
  if (isJsxExpression(parent) || isReturnStatement(parent)) return true;
  if (isArrowFunction(parent) && parent.body === node) return true;

  const call = argumentOf(node);
  return !!call && callbackCall(file, call);
}

/**
 * A call that may take an unnamed function: one inside a function (that function is judged
 * itself), a Core call, `defineMain`, a library call, or an event registration.
 */
function callbackCall(file: File, call: CallExpression | NewExpression) {
  if (enclosingFn(call) || platformCall(call)) return true;
  const name = calleeRoot(call.expression);
  if (name && (file.core.has(name) || file.mains.has(name) || libraryValue(file, name))) {
    return true;
  }
  return isPropertyAccessExpression(call.expression) && listenNames.has(call.expression.name.text);
}

/** A Workflow SDK file: `*.flow.ts` or `*.flow.server.ts` (ADR 0148). */
const flowFile = /\.flow(\.server)?\.ts$/;

/** The directives the Workflow SDK finds a workflow and a step by. */
const flowDirectives = new Set(["use workflow", "use step"]);

/**
 * A workflow or a step in a flow file: the SDK finds it by its directive, not by a call. A
 * directive is one of the body's leading string statements, as ECMAScript reads `"use strict"`.
 */
function flowFunction(file: File, fn: Fn) {
  if (!flowFile.test(file.path) || !fn.body || !isBlock(fn.body)) return false;
  for (const statement of fn.body.statements) {
    if (!isExpressionStatement(statement) || !isStringLiteral(statement.expression)) break;
    if (flowDirectives.has(statement.expression.text)) return true;
  }
  return false;
}

function exempt(file: File, name: string) {
  return Object.hasOwn(file.pass.entries[file.path] ?? {}, name);
}

function judge(file: File, fn: Fn) {
  if (flowFunction(file, fn)) return true;
  const name = nameOf(fn);
  if (name === undefined) return inline(file, fn);
  if (exempt(file, name)) return true;

  return (
    component(file, fn, name) ||
    graphOption(file, fn) ||
    nativeOption(file, fn) ||
    owned(file, fn, name) ||
    kept(file, fn)
  );
}

/**
 * A closure: named inside a passing function, and it holds state of a function around it, so it
 * cannot live at the top level (ADR 0205). It may be called by name.
 */
function kept(file: File, fn: Fn) {
  const owner = enclosingFn(fn);
  return !!owner && passes(file, owner) && holds(fn, file.pass.scopes);
}

function passes(file: File, fn: Fn): boolean {
  const verdicts = file.pass.verdicts;
  if (!verdicts.has(fn)) verdicts.set(fn, judge(file, fn));
  return verdicts.get(fn)!;
}

/** Library calls that hand back the function they take: the name they bind is still that function. */
const keepNames = new Set(["useCallback"]);

/** A function the syntax can name, in the file that holds it. */
type Found = { file: File; fn: Fn };

/** What a name is bound to: an initializer or a function declaration, in the file that holds it. */
type Bound = { file: File; node: Node };

/** The value under the wrappers that keep it: parens, casts, `!`, `Object.freeze(v)`. */
function unwrap(node: Node): Node {
  if (frozen(node)) return node.arguments[0] ? unwrap(node.arguments[0]) : node;
  if (
    isParenthesizedExpression(node) ||
    isAsExpression(node) ||
    isSatisfiesExpression(node) ||
    isNonNullExpression(node)
  ) {
    return unwrap(node.expression);
  }
  return node;
}

/** Whether a variable or a parameter declares this name, alone or inside a pattern. */
function names(node: VariableDeclaration | ParameterDeclaration, name: string) {
  const found = new Set<string>();
  bindingNames(node.name, found);
  return found.has(name);
}

/** What a variable gives a name: its value, or "hidden" when it comes out of a pattern. */
function variable(node: VariableDeclaration, name: string) {
  if (!names(node, name)) return undefined;
  return (isIdentifier(node.name) && node.initializer) || "hidden";
}

/** What a declaration gives a name: its value, "hidden" when the syntax cannot say, or nothing. */
function declared(node: Node, name: string): Node | "hidden" | undefined {
  if (isFunctionDeclaration(node)) return node.name?.text === name ? node : undefined;
  if (isParameterDeclaration(node)) return names(node, name) ? "hidden" : undefined;
  return isVariableDeclaration(node) ? variable(node, name) : undefined;
}

/** How a function binds a name for the code inside it: a parameter, a local, an inner function. */
function localBinding(owner: Fn, name: string) {
  let found: Node | "hidden" | undefined;
  const visit = (node: Node) => {
    found ??= declared(node, name);
    if (!isFn(node)) node.forEachChild(visit);
  };
  for (const parameter of owner.parameters) visit(parameter);
  if (owner.body) visit(owner.body);

  return found;
}

/** The file an app import comes from, and the name it has there. */
function importedFrom(file: File, name: string) {
  const from = file.app.get(name);
  if (!from) return undefined;
  const target = file.pass.files.get(from.from) ?? file.pass.files.get(`${from.from}/index`);
  return target && { file: target, name: from.name };
}

/** A top-level name of a file: a function, a const, or an app import followed to its file. */
function topBinding(file: File, name: string, depth = 0): Bound | undefined {
  const node = file.fns.get(name) ?? file.consts.get(name);
  if (node) return { file, node };

  const from = importedFrom(file, name);
  return from && depth < 8 ? topBinding(from.file, from.name, depth + 1) : undefined;
}

/** What a name is bound to where `at` stands: the nearest local, else a top-level name. */
function boundTo(file: File, name: string, at: Node): Bound | undefined {
  for (let owner = enclosingFn(at); owner; owner = enclosingFn(owner)) {
    const node = localBinding(owner, name);
    if (node === "hidden") return undefined;
    if (node) return { file, node };
  }
  return topBinding(file, name);
}

/** Follow `const b = a` to the value behind the names. */
function settle(bound: Bound | undefined, depth = 0): Bound | undefined {
  if (!bound) return undefined;
  const node = unwrap(bound.node);
  if (!isIdentifier(node)) return { file: bound.file, node };
  return depth < 8 ? settle(boundTo(bound.file, node.text, node), depth + 1) : undefined;
}

/** The function a keeping call takes: the `fn` of `useCallback(fn)`, imported from a library. */
function keptFn(file: File, node: Node) {
  if (!isCallExpression(node) || !isIdentifier(node.expression)) return undefined;
  const name = node.expression.text;
  if (!keepNames.has(name) || !file.library.has(name)) return undefined;
  return node.arguments[0] && unwrap(node.arguments[0]);
}

/** The function a value is: itself, or the one a keeping call takes. */
function fnOf(bound: Bound | undefined): Found | undefined {
  const value = settle(bound);
  if (!value) return undefined;
  const fn = isFn(value.node) ? value.node : keptFn(value.file, value.node);
  return fn && isFn(fn) ? { file: value.file, fn } : undefined;
}

/** The member `name` of a value that is an object literal. */
function memberFn(bound: Bound | undefined, name: string): Found | undefined {
  const value = settle(bound);
  const item = value && property(value.node, name);
  const member = item && unwrap(item);
  return member && isFn(member) ? { file: value.file, fn: member } : undefined;
}

/** The app function a call names, when the syntax shows it: `f()` or `object.f()`. */
function calleeFn(file: File, call: CallExpression): Found | undefined {
  const callee = unwrap(call.expression);
  if (isIdentifier(callee)) return fnOf(boundTo(file, callee.text, call));
  if (!isPropertyAccessExpression(callee) || !isIdentifier(callee.expression)) {
    return undefined;
  }
  return memberFn(boundTo(file, callee.expression.text, call), callee.name.text);
}

/** A flow function called from inside a flow function: a workflow calls its steps by name. */
function flowCall(file: File, call: CallExpression, found: Found) {
  const caller = outermostFn(call);
  return flowFunction(found.file, found.fn) && caller !== undefined && flowFunction(file, caller);
}

/**
 * A helper behind a pass: a passing function that a call names, that holds no state of a
 * function around it, and that is no entry. Something else is meant to call a passing function
 * (Core, a library, React); a call by name makes it a plain function again (ADR 0149). A flow
 * function may call a flow function by name (ADR 0148).
 */
function helperOf(file: File, call: CallExpression) {
  const found = calleeFn(file, call);
  if (!found?.fn.body || !passes(found.file, found.fn)) return undefined;

  const name = nameOf(found.fn);
  if (name !== undefined && exempt(found.file, name)) return undefined;
  if (flowCall(file, call, found)) return undefined;
  return holds(found.fn, file.pass.scopes) ? undefined : found;
}

/** The line a node starts on, from 1. */
export function lineOf(file: File, node: Node) {
  return file.source.getLineAndCharacterOfPosition(node.getStart()).line + 1;
}

/** Each helper the calls of a file name, as a finding at the helper, with the call that names it. */
function called(file: File): Check.Finding[] {
  const hits: Check.Finding[] = [];
  walk(file.source, (node) => {
    const found = isCallExpression(node) ? helperOf(file, node) : undefined;
    if (!found) return;

    const what = `a helper, called by name at ${file.path}:${lineOf(file, node)}`;
    const line = lineOf(found.file, found.fn);
    hits.push({ path: found.file.path, line, rule: "tinker/plain", what });
  });
  return hits;
}

/** One finding for each helper: its first call in file order. */
function calledOnce(files: Iterable<File>) {
  const first = new Map<string, Check.Finding>();
  for (const file of files) {
    for (const hit of called(file)) {
      const key = `${hit.path}:${hit.line}`;
      if (!first.has(key)) first.set(key, hit);
    }
  }
  return [...first.values()];
}

/** Each local name an import binds, with the name it has in its module. */
function importNames(clause: ImportClause): [string, string][] {
  const names: [string, string][] = clause.name ? [[clause.name.text, "default"]] : [];
  const bindings = clause.namedBindings;
  if (!bindings) return names;
  if (isNamespaceImport(bindings)) return [...names, [bindings.name.text, "*"]];

  for (const item of bindings.elements) {
    names.push([item.name.text, (item.propertyName ?? item.name).text]);
  }
  return names;
}

function readImport(file: File, node: ImportDeclaration) {
  const specifier = (node.moduleSpecifier as StringLiteral).text;
  if (!node.importClause) return;

  for (const [local, name] of importNames(node.importClause)) {
    if (specifier === "@tinkered/core") file.core.set(local, name);
    else if (library(specifier)) file.library.add(local);
    else readAppImport(file, local, { from: appFile(file, specifier), name });
  }
}

/** An app import; the `defineMain` of tinker/base/main.ts may take the command's main. */
function readAppImport(file: File, local: string, from: { from: string; name: string }) {
  file.app.set(local, from);
  if (from.name === "defineMain" && from.from === "tinker/base/main") file.mains.add(local);
}

/** Top-level consts and what they hold: `const batch = z.object({...})`. */
function readConsts(file: File, node: Statement) {
  if (!isVariableStatement(node)) return;
  for (const item of node.declarationList.declarations) {
    if (isIdentifier(item.name) && item.initializer) {
      file.consts.set(item.name.text, item.initializer);
    }
  }
}

/** Hooks objects passed by name: `capsule({ hooks: queueSink })`. */
function readHooks(file: File, node: Node) {
  if (!isPropertyAssignment(node) || textOf(node.name) !== "hooks") return;
  if (isIdentifier(node.initializer) && coreCall(file, node.parent) === "capsule") {
    file.hooks.add(node.initializer.text);
  }
}

function readFile(app: Typed.App, pass: Pass, path: string, text: string): File {
  const kind = path.endsWith(".tsx") ? ScriptKind.TSX : ScriptKind.TS;
  const source = sourceOf(app, path, text, kind);
  const file: File = {
    pass,
    path,
    source,
    core: new Map(),
    library: new Set(),
    app: new Map(),
    mains: new Set(),
    hooks: new Set(),
    consts: new Map(),
    fns: new Map(),
  };

  for (const node of source.statements) {
    if (isImportDeclaration(node)) readImport(file, node);
    if (isFunctionDeclaration(node) && node.name) file.fns.set(node.name.text, node);
    readConsts(file, node);
  }
  walk(source, (node) => readHooks(file, node));
  return file;
}

/**
 * A function that is a value of an object literal, `{ send: async () => … }` or a method, where
 * the object is a value of its own: not the options of a call, at any depth.
 */
function inObject(node: Node) {
  const { parent } = node;
  let at = isPropertyAssignment(parent) ? parent.parent : parent;
  if (!isObjectLiteralExpression(at)) return false;
  if (at === parent && !isMethodDeclaration(node)) return false;

  while (isPropertyAssignment(at.parent) && isObjectLiteralExpression(at.parent.parent)) {
    at = at.parent.parent;
  }
  const holder = outer(listOf(at)).parent;
  return !isCallExpression(holder) && !isNewExpression(holder);
}

/**
 * The finding names a function in an object, so its fix is the adapter section of the capsule
 * skill: an adapter is a backend capsule whose operation fills an op slot (#67).
 */
const objectWhat = "a plain function in an object, `{ key: fn }`";

function check(file: File): Check.Finding[] {
  const hits: Check.Finding[] = [];
  walk(file.source, (node) => {
    if (!isFn(node) || !node.body || passes(file, node)) return;
    hits.push({
      path: file.path,
      line: lineOf(file, node),
      rule: "tinker/plain",
      what: inObject(node) ? objectWhat : "a plain function",
    });
  });
  return hits;
}

/**
 * The plain-function check (Duke 2026-10-31, tinker-app #44). App code has no plain helper
 * functions: every named function is an operation, so every call is a span and its dependencies
 * come through the graph. It reads the syntax tree only, no types.
 *
 * A function passes when it is one of these:
 * - inline: no name of its own, written where it is used: a JSX attribute, a returned value, or
 *   an argument of a call inside a function, a Core call, `defineMain`, a library call, or an
 *   event registration. An IIFE, or a function in an array bound to a name, is not inline.
 *   `Object.freeze(v)` is `v`, as parens are: `const f = Object.freeze(() => 1)` names `f`;
 * - a graph body: a direct option of a Core `operation`, `resource`, `tag` or `data`, or a hook
 *   of a capsule (in `capsule({ hooks })`, or in an object typed `Capsule.Hooks`);
 * - a native option: inside the options of a library call (`Bun.serve`, `createRoute`, ...).
 *   A library may come through a lazy module (a Core `resource` whose factory imports a
 *   package, in any shape): `depends: { x: thatResource }`, then `x.f({...})`,
 *   `const { f } = x; f({...})` or `new x.C({...})`;
 * - owned: named inside a passing function that returns it or hands it to a call;
 * - a closure: named inside a passing function, and it holds state of a function around it: a
 *   parameter, a local that is not a `const`, a `const` of a made value, or `this` (ADR 0205);
 * - a React component: a capitalized function in a .tsx file that returns JSX;
 * - a flow function: in a `*.flow.ts` or `*.flow.server.ts` file, a body that starts with the
 *   directive `"use workflow"` or `"use step"` (the Workflow SDK's workflow and step);
 * - exempt: an item of the app's `entries`.
 *
 * A pass says who calls the function: Core, a library, React. So a call by name takes the pass
 * away (ADR 0149). A passing function that a call names is a finding, unless it is a closure
 * (it holds state of a function around it) or an entry.
 */
export function findPlain(files: readonly File[]) {
  return [...files.flatMap(check), ...calledOnce(files)];
}

/** Parse the app's code once, for `tinker/plain` and `tinker/module`; `entries` are its exempt functions. */
export function readFiles(
  app: Typed.App,
  sources: readonly Check.Source[],
  entries: Check.Entries,
) {
  const pass: Pass = { files: new Map(), verdicts: new Map(), scopes: new Map(), entries };
  for (const { path, text } of sources) pass.files.set(stem(path), readFile(app, pass, path, text));
  return [...pass.files.values()];
}
