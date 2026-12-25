import { NodeFlags, SyntaxKind } from "typescript-api/ast";
import type {
  CallExpression,
  ClassDeclaration,
  ConstructorDeclaration,
  Expression,
  FunctionDeclaration,
  Identifier,
  NewExpression,
  Node,
  ParameterDeclaration,
  PropertyAssignment,
  PropertyDeclaration,
  VariableDeclaration,
} from "typescript-api/ast";
import {
  isArrowFunction,
  isAsExpression,
  isBindingElement,
  isBindingPattern,
  isBlock,
  isCallExpression,
  isClassDeclaration,
  isConstructorDeclaration,
  isExportSpecifier,
  isFunctionDeclaration,
  isIdentifier,
  isImportSpecifier,
  isNewExpression,
  isNonNullExpression,
  isParameterDeclaration,
  isParenthesizedExpression,
  isPropertyAccessExpression,
  isPropertyAssignment,
  isPropertyDeclaration,
  isReturnStatement,
  isSatisfiesExpression,
  isSpreadElement,
  isVariableDeclaration,
  isVariableDeclarationList,
} from "typescript-api/ast/is";

import { isCallback } from "./syntax";
import type { Syntax } from "./syntax";

export declare namespace Functions {
  /** A function of the app, with its code. */
  type Fn = Syntax.Callback | FunctionDeclaration | ConstructorDeclaration;

  /** What a use of a function sends. `isAny`: each parameter may get any part of all `args`. */
  type Sends = { args: readonly Node[]; isAny: boolean };
}

export const isFn = (node: Node): node is Functions.Fn =>
  isCallback(node) || isFunctionDeclaration(node) || isConstructorDeclaration(node);

export const isThis = (node: Node) => node.kind === SyntaxKind.ThisKeyword;

/** A declaration that gives a name the value of an expression. */
export const isGiven = (
  node: Node,
): node is VariableDeclaration | PropertyAssignment | PropertyDeclaration =>
  isVariableDeclaration(node) || isPropertyAssignment(node) || isPropertyDeclaration(node);

/** The code of a function: of one that a name is given, or that has a name itself. */
export function fnOf(node: Node): Functions.Fn | undefined {
  if (isFn(node)) return node.body ? node : undefined;
  const made = isGiven(node) ? node.initializer : undefined;
  return made && isCallback(made) ? made : undefined;
}

/**
 * The function that `new` runs for a class: `false` when it has none. A class that extends some
 * other one, with no `constructor` of its own, runs that one's.
 */
export function makerOf(node: ClassDeclaration): Functions.Fn | false | undefined {
  return node.members.find(isConstructorDeclaration) ?? (node.heritageClauses ? undefined : false);
}

/** The parameter that a name is, or that it is taken out of. */
export function paramOf(node: Node): ParameterDeclaration | undefined {
  if (isParameterDeclaration(node)) return node;
  const isTaken = isBindingElement(node) || isBindingPattern(node);
  return isTaken ? paramOf(node.parent) : undefined;
}

/** Whether a name keeps the value it is declared with: any but a `let` or a `var`. */
export const isFixedName = ({ parent }: Node) =>
  !isVariableDeclarationList(parent) || (parent.flags & NodeFlags.Const) !== 0;

/** What a function gives back: the value of an arrow, or of each `return` in it. */
export function answersOf(node: Node): Expression[] {
  if (isArrowFunction(node) && !isBlock(node.body)) return [node.body];
  const found: Expression[] = [];
  node.forEachChild((child) => {
    if (isReturnStatement(child)) found.push(...(child.expression ? [child.expression] : []));
    else if (!isFn(child)) found.push(...answersOf(child));
  });
  return found;
}

/** The name a function is called by. A constructor's is that of its class. */
export function nameOfFn(fn: Functions.Fn): Identifier | undefined {
  const { parent } = fn;
  const isMaker = isConstructorDeclaration(fn);
  const own = isArrowFunction(fn) || isMaker ? undefined : fn.name;
  const name = isGiven(parent) || (isMaker && isClassDeclaration(parent)) ? parent.name : own;
  return name && isIdentifier(name) ? name : undefined;
}

/** The object in a `const` that has a method: what `this` is in the method. */
export function holderOf(node: Node): Node | undefined {
  const method = upTo(node, (each) => isFn(each) && !isArrowFunction(each));
  const held = method && upTo(method, (each) => isVariableDeclaration(each) || isBlock(each));
  return held && isVariableDeclaration(held) ? held.name : undefined;
}

/** The nearest node around this one that passes a test. */
function upTo({ parent }: Node, isIt: (node: Node) => boolean): Node | undefined {
  return !parent || isIt(parent) ? parent : upTo(parent, isIt);
}

/** Whether a node has the value of its `expression`. */
export const isWrapped = (node: Node) =>
  isParenthesizedExpression(node) ||
  isAsExpression(node) ||
  isSatisfiesExpression(node) ||
  isNonNullExpression(node);

/** A use of a function's name: `open`, or `tools.open`, with what is only written around it. */
export function useOf(name: Identifier): Node {
  const { parent } = name;
  let use: Node = isPropertyAccessExpression(parent) && parent.name === name ? parent : name;
  while (isWrapped(use.parent)) use = use.parent;
  return use;
}

/** The other name a function gets: `const start = open`, `{ start: open }`, `open as start`. */
export function otherName(use: Node): Identifier | undefined {
  const { parent } = use;
  const isRenamed =
    (isGiven(parent) && parent.initializer === use) ||
    isImportSpecifier(parent) ||
    isExportSpecifier(parent);
  return isRenamed && isIdentifier(parent.name) ? parent.name : undefined;
}

/** What a call or a `new` gives. */
export const argumentsOf = (call: CallExpression | NewExpression): readonly Expression[] =>
  call.arguments ?? [];

/** What a call gives the function in one of its arguments: a part of its object or the others. */
export const besides = (call: CallExpression | NewExpression, own: Node): readonly Node[] => [
  call.expression,
  ...argumentsOf(call).filter((each) => each !== own),
];

/** What a use of a function gives its parameters: as a call, or in a call as an argument. */
export function sentAt(use: Node): Functions.Sends {
  const { parent } = use;
  if (isCallExpression(parent) || isNewExpression(parent)) {
    if (parent.expression !== use) return { args: besides(parent, use), isAny: true };
    const args = argumentsOf(parent);
    return { args, isAny: args.some(isSpreadElement) };
  }
  const isSentOn = isPropertyAccessExpression(parent) && isCallExpression(parent.parent);
  return { args: isSentOn ? parent.parent.arguments : [], isAny: true };
}
