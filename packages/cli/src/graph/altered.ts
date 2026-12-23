import { SyntaxKind } from "typescript-api/ast";
import type { CallExpression, Node, SourceFile } from "typescript-api/ast";
import {
  isBinaryExpression,
  isCallExpression,
  isDeleteExpression,
  isElementAccessExpression,
  isIdentifier,
  isNonNullExpression,
  isParenthesizedExpression,
  isPostfixUnaryExpression,
  isPrefixUnaryExpression,
  isPropertyAccessExpression,
} from "typescript-api/ast/is";
import type { Symbol as TsSymbol } from "typescript-api/sync";

import type { Typed } from "@/typed";

/** The methods of a list that change what is in it. */
const altering = new Set(["push", "unshift", "pop", "shift", "splice", "fill", "copyWithin"]);

const isCount = (operator: SyntaxKind) =>
  operator === SyntaxKind.PlusPlusToken || operator === SyntaxKind.MinusMinusToken;

const isAssignment = (operator: SyntaxKind) =>
  operator >= SyntaxKind.FirstAssignment && operator <= SyntaxKind.LastAssignment;

/** What a call changes: the list of `words.push(…)`, or the target of `Object.assign`. */
function alteredBy({ expression, arguments: [target] }: CallExpression) {
  if (!isPropertyAccessExpression(expression)) return undefined;
  const { name, expression: on } = expression;
  if (name.text === "assign" && isIdentifier(on) && on.text === "Object") return target;
  return altering.has(name.text) ? on : undefined;
}

/** What a node changes in place. */
function alteredAt(node: Node): Node | undefined {
  if (isCallExpression(node)) return alteredBy(node);
  if (isDeleteExpression(node)) return node.expression;
  if (isBinaryExpression(node)) {
    return isAssignment(node.operatorToken.kind) ? node.left : undefined;
  }
  const isUnary = isPrefixUnaryExpression(node) || isPostfixUnaryExpression(node);
  return isUnary && isCount(node.operator) ? node.operand : undefined;
}

/** The name a value is reached from: `patch` in `patch.items[0].word`. */
function rootOf(node: Node): Node {
  const isInside =
    isPropertyAccessExpression(node) ||
    isElementAccessExpression(node) ||
    isNonNullExpression(node) ||
    isParenthesizedExpression(node);
  return isInside ? rootOf(node.expression) : node;
}

/**
 * The names of a file whose value the code changes after it made it: `words.push("a")`, or
 * `patch.status = "b"`. A `const` with such a name does not hold what the code first gives it.
 */
export function alteredIn(checker: Typed.Checker, file: SourceFile): ReadonlySet<TsSymbol> {
  const altered = new Set<TsSymbol>();
  const visit = (node: Node) => {
    const target = alteredAt(node);
    const symbol = target && checker.getSymbolAtLocation(rootOf(target));
    if (symbol) altered.add(symbol);
    node.forEachChild(visit);
  };
  visit(file);
  return altered;
}
