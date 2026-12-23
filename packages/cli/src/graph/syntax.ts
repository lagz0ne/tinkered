import { SyntaxKind } from "typescript-api/ast";
import type {
  ArrowFunction,
  BinaryExpression,
  BreakStatement,
  CallExpression,
  ContinueStatement,
  Expression,
  FunctionDeclaration,
  FunctionExpression,
  GetAccessorDeclaration,
  MethodDeclaration,
  Node,
  PrefixUnaryExpression,
  SetAccessorDeclaration,
  Statement,
  ThrowStatement,
} from "typescript-api/ast";
import {
  isArrayLiteralExpression,
  isArrowFunction,
  isAsExpression,
  isAwaitExpression,
  isBinaryExpression,
  isBlock,
  isBreakStatement,
  isCallExpression,
  isConditionalExpression,
  isContinueStatement,
  isDoStatement,
  isForInStatement,
  isForOfStatement,
  isForStatement,
  isFunctionExpression,
  isGetAccessorDeclaration,
  isIdentifier,
  isIfStatement,
  isLabeledStatement,
  isMethodDeclaration,
  isNonNullExpression,
  isParenthesizedExpression,
  isPrefixUnaryExpression,
  isPropertyAccessExpression,
  isReturnStatement,
  isSatisfiesExpression,
  isSetAccessorDeclaration,
  isSwitchStatement,
  isTaggedTemplateExpression,
  isThrowStatement,
  isTryStatement,
  isWhileStatement,
} from "typescript-api/ast/is";

export declare namespace Syntax {
  /** A function in the code of a run. */
  type Callback =
    | ArrowFunction
    | FunctionExpression
    | FunctionDeclaration
    | MethodDeclaration
    | GetAccessorDeclaration
    | SetAccessorDeclaration;

  /** Code that leaves the block it is in. */
  type Leaving = BreakStatement | ContinueStatement | ThrowStatement;

  /**
   * The calls after a call in its chain, by method: `update(t)` gives `set` and `where`. `end` is
   * the last one of them.
   */
  type Chain = { calls: Map<string, readonly Expression[]>; end: Node };
}

/** `null`, or `undefined`. */
export const isNothing = (node: Expression) =>
  node.kind === SyntaxKind.NullKeyword || (isIdentifier(node) && node.text === "undefined");

/** A statement whose code runs only sometimes, or that ends the code after it. */
export const isBranching = (node: Node): node is Statement =>
  isIfStatement(node) ||
  isBlock(node) ||
  isReturnStatement(node) ||
  isSwitchStatement(node) ||
  isTryStatement(node) ||
  isForOfStatement(node);

/** Code that runs any number of times. */
export const isRepeating = (node: Node) =>
  isWhileStatement(node) || isDoStatement(node) || isForStatement(node) || isForInStatement(node);

/** `break`, `continue` and `throw`. */
export const isLeaving = (node: Node): node is Syntax.Leaving =>
  isBreakStatement(node) || isContinueStatement(node) || isThrowStatement(node);

/** The label of a loop: `held` in `held: for (…)`. */
export const labelOf = ({ parent }: Node) =>
  isLabeledStatement(parent) ? parent.label.text : undefined;

/** The methods that run a callback where they are called, before the code after them. */
const running = new Set(
  "map forEach filter some every flatMap find findIndex findLast reduce sort toSorted".split(" "),
);

/** Whether a callback runs where it is written: for the items of a list, or for a promise. */
export function isRunHere({ parent }: Syntax.Callback) {
  if (!isCallExpression(parent) || !isPropertyAccessExpression(parent.expression)) return false;
  const { text } = parent.expression.name;
  return running.has(text) || settling.includes(text) || text === "transaction";
}

/** A function in the code of a run: nothing says that it runs, or how many times. */
export const isCallback = (node: Node): node is Syntax.Callback =>
  isArrowFunction(node) ||
  isFunctionExpression(node) ||
  isMethodDeclaration(node) ||
  isGetAccessorDeclaration(node) ||
  isSetAccessorDeclaration(node);

/** `!test`. */
export const isNot = (node: Expression): node is PrefixUnaryExpression =>
  isPrefixUnaryExpression(node) && node.operator === SyntaxKind.ExclamationToken;

export const ands = [SyntaxKind.AmpersandAmpersandToken, SyntaxKind.AmpersandAmpersandEqualsToken];
export const ors = [SyntaxKind.BarBarToken, SyntaxKind.BarBarEqualsToken];
export const fallbacks = [SyntaxKind.QuestionQuestionToken, SyntaxKind.QuestionQuestionEqualsToken];

export const isOneOf = (node: Node, operators: SyntaxKind[]): node is BinaryExpression =>
  isBinaryExpression(node) && operators.includes(node.operatorToken.kind);

/** `left && right`, `left || right`, `left ?? right`, and their `&&=` kind: right may not run. */
export const isShort = (node: Node): node is BinaryExpression =>
  isOneOf(node, [...ands, ...ors, ...fallbacks]);

/** `op.settle(…)`: it answers also when the operation fails, so its checks need not hold. */
export const isSettled = ({ expression }: CallExpression) =>
  isPropertyAccessExpression(expression) && expression.name.text === "settle";

/** An expression whose value is that of a part of it. */
const isAround = (node: Node) =>
  isParenthesizedExpression(node) ||
  isAsExpression(node) ||
  isSatisfiesExpression(node) ||
  isNonNullExpression(node) ||
  isConditionalExpression(node) ||
  isShort(node);

/** The methods of a promise. */
const settling = ["then", "catch", "finally"];

/**
 * Whether the run waits for a promise where it is made, or hands it on to its caller. With
 * `catch` in `through`, the code after it runs also when the promise fails.
 */
export function isWaitedFor(node: Node, through = ["then", "finally"]): boolean {
  const { parent } = node;
  if (isAround(parent)) return isWaitedFor(parent, through);

  const next = calledAfter(node);
  if (next && through.includes(next.method)) return isWaitedFor(next.call, through);
  const isResult = isArrowFunction(parent) && parent.body === node;
  return isResult || isAwaitExpression(parent) || isReturnStatement(parent);
}

/** Whether a statement goes to the database here: a query that nothing waits for may go later. */
export const isSentHere = (end: Node) =>
  isWaitedFor(end, settling) || isArrayLiteralExpression(end.parent);

/** Where the statement of an SQL text is given: ``tx.execute(sql`…`)`` for its tag. */
export const statementOf = (at: Node) => {
  const isRaw =
    isCallExpression(at) &&
    isPropertyAccessExpression(at.expression) &&
    at.expression.name.text === "raw";
  return isRaw || isTaggedTemplateExpression(at) ? at.parent : at;
};

/** `.where(…)` after `update(t).set(…)`: the next call on a value. */
function calledAfter({ parent }: Node) {
  if (!isPropertyAccessExpression(parent) || !isCallExpression(parent.parent)) return undefined;
  return { method: parent.name.text, call: parent.parent };
}

/** The calls of a statement, from the one that names its table to its last one. */
export function chainOf(at: Node): Syntax.Chain {
  const calls: Syntax.Chain["calls"] = new Map();
  let end = statementOf(at);
  let next = calledAfter(end);
  while (next && !settling.includes(next.method)) {
    calls.set(next.method, next.call.arguments);
    end = next.call;
    next = calledAfter(end);
  }
  return { calls, end };
}

/** Whether an insert by SQL text also updates a row that is there. */
export const isUpsertText = (at: Node) =>
  (isTaggedTemplateExpression(at) || isCallExpression(at)) &&
  /\bdo\s+update\b|\bor\s+replace\b|\breplace\s+into\b/i.test(at.getText());

/** The value a chain starts from: `tx` in `tx.select(…).from(t)`. */
export function startOf(call: Node): Expression | undefined {
  if (!isCallExpression(call) || !isPropertyAccessExpression(call.expression)) return undefined;
  const on = call.expression.expression;
  return isCallExpression(on) ? startOf(on) : on;
}
