import { NodeFlags, SyntaxKind } from "typescript-api/ast";
import type { BindingName, Expression, MemberName, Node } from "typescript-api/ast";
import {
  isArrowFunction,
  isAsExpression,
  isBinaryExpression,
  isBindingElement,
  isConditionalExpression,
  isDeleteExpression,
  isElementAccessExpression,
  isFunctionDeclaration,
  isFunctionExpression,
  isGetAccessorDeclaration,
  isIdentifier,
  isMethodDeclaration,
  isNonNullExpression,
  isParenthesizedExpression,
  isPostfixUnaryExpression,
  isPrefixUnaryExpression,
  isPrivateIdentifier,
  isPropertyAccessExpression,
  isPropertyAssignment,
  isRegularExpressionLiteral,
  isSatisfiesExpression,
  isShorthandPropertyAssignment,
  isSpreadAssignment,
  isVariableDeclaration,
  isVariableDeclarationList,
} from "typescript-api/ast/is";

import { packageOf } from "@/place";
import { once } from "@/typed";

/** Whether a file is of the language or the host: what it gives may be changed in place. */
export const isHostFile = once(
  (path: string) =>
    /[/\\]lib\.[^/\\]*\.d\.ts$/.test(path) ||
    /^(?:bun-types$|@types\/)/.test(packageOf(path) ?? ""),
);

/** The methods of the language that change what they are called on. */
const changers = new Set(
  "set add delete clear push pop shift unshift splice sort reverse fill copyWithin append next getOrInsert getOrInsertComputed".split(
    " ",
  ),
);

/** Whether a method of the language changes what it is called on: `push`, `Date`'s `setHours`. */
export const isChanger = (method: string) => changers.has(method) || /^set[A-Z]/.test(method);

/** The members of a `/…/g` that go on from where the last call ended. */
export const stepping = new Set(["test", "exec", "lastIndex"]);

/** `++` and `--`. */
const steps = new Set([SyntaxKind.PlusPlusToken, SyntaxKind.MinusMinusToken]);

/** The operators whose answer is one of their sides. */
const choices = new Set([
  SyntaxKind.QuestionQuestionToken,
  SyntaxKind.BarBarToken,
  SyntaxKind.AmpersandAmpersandToken,
  SyntaxKind.CommaToken,
]);

/** The code around a value that gives the value, or holds it. */
const wraps = new Set([
  SyntaxKind.SpreadElement,
  SyntaxKind.AwaitExpression,
  SyntaxKind.YieldExpression,
  SyntaxKind.ArrayLiteralExpression,
]);

/** The code around a value that only looks at it. */
const looks = new Set([
  SyntaxKind.BinaryExpression,
  SyntaxKind.CaseClause,
  SyntaxKind.ComputedPropertyName,
  SyntaxKind.ConditionalExpression,
  SyntaxKind.ElementAccessExpression,
  SyntaxKind.ExportSpecifier,
  SyntaxKind.ExpressionStatement,
  SyntaxKind.ExpressionWithTypeArguments,
  SyntaxKind.ForInStatement,
  SyntaxKind.IfStatement,
  SyntaxKind.ImportClause,
  SyntaxKind.ImportSpecifier,
  SyntaxKind.JsxExpression,
  SyntaxKind.JsxSpreadAttribute,
  SyntaxKind.PrefixUnaryExpression,
  SyntaxKind.SwitchStatement,
  SyntaxKind.TaggedTemplateExpression,
  SyntaxKind.TemplateSpan,
  SyntaxKind.TypeOfExpression,
  SyntaxKind.VoidExpression,
  SyntaxKind.WhileStatement,
]);

/** Whether code only looks at the value in it. Any other place is one the reader has no rule for. */
export const isLook = ({ kind }: Node) => looks.has(kind);

export const isName = (node: Node): node is MemberName =>
  isIdentifier(node) || isPrivateIdentifier(node);

/** `=`, `+=`, `??=` and the rest. */
const isAssignment = (kind: SyntaxKind) =>
  kind >= SyntaxKind.FirstAssignment && kind <= SyntaxKind.LastAssignment;

/** Whether a value is given to a name or a member: `kept = hits`. */
export const isAssigned = ({ parent }: Node) =>
  isBinaryExpression(parent) && isAssignment(parent.operatorToken.kind);

/** Whether the code around a value changes it in place: `hits.n += 1`, `delete hits.n`. */
export function isChangedAt(node: Node) {
  const { parent } = node;
  if (isBinaryExpression(parent)) return parent.left === node && isAssigned(node);
  if (isPrefixUnaryExpression(parent) || isPostfixUnaryExpression(parent)) {
    return steps.has(parent.operator);
  }
  return isDeleteExpression(parent);
}

/** `(x as T)!`, `(x satisfies T)`: the words around a value that change nothing. */
const isWrapped = (node: Node) =>
  isParenthesizedExpression(node) ||
  isAsExpression(node) ||
  isSatisfiesExpression(node) ||
  isNonNullExpression(node) ||
  wraps.has(node.kind);

/** A member of an object literal that holds a value: `{ hits }`, `{ ...hits }`, `{ all: hits }`. */
const isMember = (node: Node) =>
  isPropertyAssignment(node) || isSpreadAssignment(node) || isShorthandPropertyAssignment(node);

/** The code around a value that gives the same value, or a value that holds it. */
export function holderOf(node: Node): Node | undefined {
  const { parent } = node;
  if (isMember(parent)) return parent.parent;
  const isGiven =
    isWrapped(parent) ||
    (isConditionalExpression(parent) && parent.condition !== node) ||
    (isBinaryExpression(parent) && choices.has(parent.operatorToken.kind));
  return isGiven ? parent : undefined;
}

/** The part of a value the code reads next: `hits.n` for `hits`, `rows[0]` for `rows`. */
export function partOf(node: Node): Expression | undefined {
  const { parent } = node;
  const isPart = isPropertyAccessExpression(parent) || isElementAccessExpression(parent);
  return isPart && parent.expression === node ? parent : undefined;
}

export const isFunction = (node: Node) =>
  isArrowFunction(node) ||
  isFunctionExpression(node) ||
  isFunctionDeclaration(node) ||
  isMethodDeclaration(node) ||
  isGetAccessorDeclaration(node);

/** The names a binding makes: `a` and `b` for `{ a, c: [b] }`. */
export function namesIn(name: BindingName | MemberName): MemberName[] {
  if (isName(name)) return [name];
  return name.elements.flatMap((each) => (each.name ? namesIn(each.name) : []));
}

/** The declaration a name is a part of: the whole of `{ hits } = store`. */
export const wholeOf = (node: Node): Node =>
  isBindingElement(node) ? wholeOf(node.parent.parent) : node;

/** Whether a declaration is a `let` or a `var`. */
export const isLoose = (node: Node) =>
  isVariableDeclaration(node) &&
  isVariableDeclarationList(node.parent) &&
  !(node.parent.flags & NodeFlags.Const);

/** Whether a `/…/` keeps its place between two calls. */
export const isGlobal = (value: Node) =>
  isRegularExpressionLiteral(value) && /\/\w*[gy]\w*$/.test(value.text);
