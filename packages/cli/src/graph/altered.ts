import { SyntaxKind } from "typescript-api/ast";
import type {
  BinaryExpression,
  CallExpression,
  Expression,
  ForInStatement,
  ForOfStatement,
  Node,
  ParameterDeclaration,
  PostfixUnaryExpression,
  PrefixUnaryExpression,
  SourceFile,
} from "typescript-api/ast";
import {
  isArrayLiteralExpression,
  isArrowFunction,
  isAsExpression,
  isBinaryExpression,
  isCallExpression,
  isDeleteExpression,
  isElementAccessExpression,
  isForInStatement,
  isForOfStatement,
  isFunctionDeclaration,
  isIdentifier,
  isNonNullExpression,
  isObjectLiteralExpression,
  isParameterDeclaration,
  isParenthesizedExpression,
  isPostfixUnaryExpression,
  isPrefixUnaryExpression,
  isPropertyAccessExpression,
  isPropertyAssignment,
  isTypeNode,
  isVariableDeclaration,
  isVariableDeclarationList,
} from "typescript-api/ast/is";
import { SymbolFlags, TypeFlags } from "typescript-api/sync";
import type { Symbol as TsSymbol, Type } from "typescript-api/sync";

import { ownSymbol } from "@/core-code";
import type { Typed } from "@/typed";

import { symbolOf } from "./names";
import { isCallback } from "./syntax";
import type { Syntax } from "./syntax";

/** The methods that change what is in the list or the set they are called on, or its order. */
const altering = new Set(
  "push unshift pop shift splice fill copyWithin sort reverse add delete clear".split(" "),
);

/** `at += 1`, or `patch.status = "b"`. */
const isAssigned = (node: Node): node is BinaryExpression =>
  isBinaryExpression(node) &&
  node.operatorToken.kind >= SyntaxKind.FirstAssignment &&
  node.operatorToken.kind <= SyntaxKind.LastAssignment;

/** `at++`, or `--at`. */
const isCounted = (node: Node): node is PrefixUnaryExpression | PostfixUnaryExpression =>
  (isPrefixUnaryExpression(node) || isPostfixUnaryExpression(node)) &&
  (node.operator === SyntaxKind.PlusPlusToken || node.operator === SyntaxKind.MinusMinusToken);

/**
 * A place the code changes after it is made, and the values it puts there. `isNew` when it gives
 * the place a new value, and does not change the one it has: `whole` is all of that value.
 */
type Change = { target: Node; given: readonly Node[]; isNew: boolean; whole?: Expression };

/** What a call changes: the list of `words.push(…)`, or the target of `Object.assign`. */
function changedBy({ expression, arguments: args }: CallExpression): Change[] {
  if (!isPropertyAccessExpression(expression)) return [];
  const { name, expression: on } = expression;
  if (altering.has(name.text)) return [{ target: on, given: args, isNew: false }];

  const [target, ...given] = args;
  const isPatch = expression.getText() === "Object.assign";
  return isPatch && target ? [{ target, given, isNew: false }] : [];
}

/** The places of `[a, b.c] = …`, or the one place of `a = …`, and the value they get. */
const placedAt = (left: Node, value: Node): Change[] =>
  (isArrayLiteralExpression(left) || isObjectLiteralExpression(left)
    ? reachedIn(left)
    : [left]
  ).map((target) => ({ target, given: [value], isNew: true }));

/** What `next = "b"`, `next ??= "b"` or `patch.status = "b"` changes. */
function assignedAt({ left, operatorToken, right }: BinaryExpression): Change[] {
  const isWhole = isIdentifier(left) && operatorToken.kind === SyntaxKind.EqualsToken;
  if (!isWhole) return placedAt(left, right);
  return [{ target: left, given: [right], isNew: true, whole: right }];
}

/** What `for (word of words)` changes, when `word` is a name from before the loop. */
const loopedAt = ({ initializer, expression }: ForInStatement | ForOfStatement) =>
  isVariableDeclarationList(initializer) ? [] : placedAt(initializer, expression);

/** What a node changes: by a new value, or in place. */
function changesAt(node: Node): Change[] {
  if (isCallExpression(node)) return changedBy(node);
  if (isDeleteExpression(node)) return [{ target: node.expression, given: [], isNew: false }];
  if (isForOfStatement(node) || isForInStatement(node)) return loopedAt(node);

  if (isAssigned(node)) return assignedAt(node);
  return isCounted(node) ? [{ target: node.operand, given: [], isNew: true }] : [];
}

/** The names, and the members of names, that the value of a node may hold. */
function reachedIn(node: Node): Node[] {
  if (isIdentifier(node) || isPropertyAccessExpression(node)) return [node];
  if (isTypeNode(node) || isCallback(node)) return [];
  if (isPropertyAssignment(node)) return reachedIn(node.initializer);

  const found: Node[] = [];
  node.forEachChild((child) => {
    found.push(...reachedIn(child));
  });
  return found;
}

/** Whether a node is a part of the value of its `expression`, or that value. */
const isInside = (node: Node) =>
  isElementAccessExpression(node) ||
  isCallExpression(node) ||
  isNonNullExpression(node) ||
  isParenthesizedExpression(node) ||
  isAsExpression(node);

/** The variable or the parameter whose pattern has a name in it. */
function declarationOf(node: Node | undefined): Node | undefined {
  if (!node || isVariableDeclaration(node) || isParameterDeclaration(node)) return node;
  const isPattern =
    node.kind === SyntaxKind.BindingElement ||
    node.kind === SyntaxKind.ObjectBindingPattern ||
    node.kind === SyntaxKind.ArrayBindingPattern;
  return isPattern ? declarationOf(node.parent) : undefined;
}

const fnNameOf = (fn: Syntax.Callback) => (isArrowFunction(fn) ? undefined : fn.name);

/** Whether a value of this type can be changed in place: a text or a number cannot. */
const isChangeable = (type: Type): boolean =>
  type.isUnionType()
    ? type.getTypes().some(isChangeable)
    : (type.flags & (TypeFlags.Object | TypeFlags.Intersection | TypeFlags.Any)) !== 0 ||
      (type.flags & (TypeFlags.Unknown | TypeFlags.TypeParameter)) !== 0;

/**
 * The names of an app whose value the code changes after it made it: `words.push("a")`, or
 * `patch.status = "b"`. A change through another name counts for each name the value came from:
 * `const same = patch`, or a function that is given `patch`. What such a name holds is lost. A
 * `let` that only gets whole values, as in `next = "b"`, holds one of them.
 */
export class Altered {
  private checker: Typed.Checker;
  private lost = new Set<TsSymbol>();
  private changed = new Set<TsSymbol>();
  private later = new Map<TsSymbol, Expression[]>();
  /** What the code puts in a value later, by the name it is reached from. */
  private given = new Map<TsSymbol, Node[]>();
  private calls = new Map<string, CallExpression[]>();

  constructor(checker: Typed.Checker, files: readonly SourceFile[]) {
    this.checker = checker;
    const found = files.flatMap((file) => this.changesIn(file));
    for (const { name, given } of found) {
      this.given.set(name, [...(this.given.get(name) ?? []), ...given]);
    }

    for (const { name, target, isNew, whole } of found) {
      if (whole) this.later.set(name, [...(this.later.get(name) ?? []), whole]);
      else if (isNew && isIdentifier(target)) this.lost.add(name);
      else this.change(name);
    }
  }

  private changesIn(node: Node): Array<Change & { name: TsSymbol }> {
    if (isCallExpression(node) && isIdentifier(node.expression)) this.noteCall(node);
    const found = changesAt(node).flatMap((change) => {
      const name = this.reached(change.target);
      return name ? [{ ...change, name }] : [];
    });

    node.forEachChild((child) => {
      found.push(...this.changesIn(child));
    });
    return found;
  }

  has(name: TsSymbol) {
    return this.lost.has(name) || this.later.has(name);
  }

  /** The values a name gets after its first one; `undefined` when what it holds is lost. */
  laterOf(name: TsSymbol): readonly Expression[] | undefined {
    return this.lost.has(name) ? undefined : (this.later.get(name) ?? []);
  }

  private noteCall(call: CallExpression) {
    const name = call.expression.getText();
    this.calls.set(name, [...(this.calls.get(name) ?? []), call]);
  }

  /** The name a value is reached from, or the member of a module that has it. */
  private reached(node: Node): TsSymbol | undefined {
    if (isIdentifier(node)) return symbolOf(this.checker, node);
    if (isInside(node)) return this.reached(node.expression);
    if (!isPropertyAccessExpression(node)) return undefined;
    const on = this.reached(node.expression);
    return on && on.flags & SymbolFlags.Module ? ownSymbol(this.checker, node.name) : on;
  }

  /** A value that is changed through one name is changed for each name it came from. */
  private change(name: TsSymbol) {
    if (this.changed.has(name)) return;
    if (!isChangeable(this.checker.getTypeOfSymbol(name))) return;
    this.lost.add(name);
    this.changed.add(name);

    const { valueDeclaration: handle } = name;
    const isOwn = handle && !handle.path.includes("/node_modules/");
    const declared = isOwn ? declarationOf(handle.resolve()) : undefined;
    const sources = [...this.sourcesOf(declared), ...(this.given.get(name) ?? [])];
    for (const each of sources.flatMap(reachedIn)) {
      const source = this.reached(each);
      if (source) this.change(source);
    }
  }

  /** The code that a variable or a parameter has its value from. */
  private sourcesOf(declared: Node | undefined): Node[] {
    if (!declared) return [];
    if (isParameterDeclaration(declared)) return this.sentTo(declared);
    if (!isVariableDeclaration(declared)) return [];

    if (declared.initializer) return [declared.initializer];
    const loop = declared.parent.parent;
    return isForOfStatement(loop) ? [loop.expression] : [];
  }

  /** What the code gives a parameter: the list of `rows.map((row) => …)`, or a call's argument. */
  private sentTo(param: ParameterDeclaration): Node[] {
    const { parent: fn } = param;
    if (!isCallback(fn) && !isFunctionDeclaration(fn)) return [];
    if (isCallExpression(fn.parent)) return [fn.parent.expression];

    const name = isVariableDeclaration(fn.parent) ? fn.parent.name : fnNameOf(fn);
    if (!name || !isIdentifier(name)) return [];

    const own = symbolOf(this.checker, name);
    const calls = (this.calls.get(name.text) ?? []).filter(
      ({ expression }) => this.reached(expression) === own,
    );
    const at = fn.parameters.indexOf(param);
    return calls.flatMap(({ arguments: args }) => args.slice(at));
  }
}
