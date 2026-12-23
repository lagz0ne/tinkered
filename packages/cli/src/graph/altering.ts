import { SyntaxKind } from "typescript-api/ast";
import type {
  BinaryExpression,
  CallExpression,
  Expression,
  Node,
  PostfixUnaryExpression,
  PrefixUnaryExpression,
  PropertyAccessExpression,
} from "typescript-api/ast";
import {
  isBinaryExpression,
  isCallExpression,
  isDeleteExpression,
  isElementAccessExpression,
  isForInStatement,
  isForOfStatement,
  isIdentifier,
  isObjectLiteralExpression,
  isPostfixUnaryExpression,
  isPrefixUnaryExpression,
  isPropertyAccessExpression,
  isVariableDeclarationList,
} from "typescript-api/ast/is";

import { isStringLiteralLike, memberName } from "@/typed";

import { keyText } from "./units";
import { anyField, fewerItems, moreItems } from "./words";

/**
 * A change of a value after the code made it. The value of `target` gets something else in its
 * `fields`, or with none, the name `target` gets a new value: `whole`, when the code shows it.
 * `given` is what the code puts there. `own` is the name of the field that gets it.
 */
export type Change = {
  target: Node;
  fields: readonly string[];
  given: readonly Node[];
  whole?: Expression;
  own?: Node;
};

/** The methods that put items in the list or the set they are called on. */
const adding = new Set("push unshift splice fill add".split(" "));

/** The methods that take items out of it, or change their order. */
const moving = new Set("pop shift copyWithin sort reverse delete clear".split(" "));

/** The methods of a function that call it, or give it on with what it is called on. */
const sending = new Set(["call", "apply", "bind"]);

/** The functions of the language that change their first argument. */
const patching = new Set(
  "assign defineProperty defineProperties setPrototypeOf set deleteProperty"
    .split(" ")
    .flatMap((name) => [`Object.${name}`, `Reflect.${name}`]),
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

/** What a call changes: the list of `words.push(…)`, or the target of `Object.assign`. */
function changedBy({ expression, arguments: args }: CallExpression): Change[] {
  if (!isPropertyAccessExpression(expression)) return [];
  const { name, expression: on } = expression;
  const isAdding = adding.has(name.text) || (name.text === "set" && args.length === 2);
  if (isAdding) return [{ target: on, fields: [moreItems], given: args }];
  if (moving.has(name.text)) return [{ target: on, fields: [fewerItems], given: [] }];

  const [target, ...given] = args;
  const isPatch = target && patching.has(expression.getText());
  return isPatch ? [{ target, fields: given.flatMap(fieldsOf), given }] : [];
}

/** `words.push` in `words.push.apply(words, more)`, or in `more.forEach(words.add, words)`. */
function isSentOn(node: Node): node is PropertyAccessExpression {
  if (!isPropertyAccessExpression(node)) return false;
  const { name, parent } = node;
  if (!adding.has(name.text) && !moving.has(name.text)) return false;
  if (isPropertyAccessExpression(parent)) return sending.has(parent.name.text);
  return isCallExpression(parent) && parent.expression !== node;
}

/** The fields that `Object.assign` takes from an object. */
const fieldsOf = (node: Expression): string[] =>
  isObjectLiteralExpression(node)
    ? node.properties.map((each) => keyText(memberName(each)) ?? anyField)
    : [anyField];

/** What a new value at one place changes: a name, or a field of a value. */
function changeAt(place: Node, given: readonly Node[]): Change {
  if (isPropertyAccessExpression(place)) {
    const { expression: target, name } = place;
    const field = name.text === "length" ? moreItems : name.text;
    return { target, fields: [field], given, own: name };
  }
  if (!isElementAccessExpression(place)) return { target: place, fields: [], given };
  const { expression: target, argumentExpression: key } = place;
  return { target, fields: [isStringLiteralLike(key) ? key.text : anyField], given };
}

/** The places of a pattern: `a` and `b.c` in `[a, { b: b.c }] = …`. */
function placesIn(node: Node): Node[] {
  const isPlace =
    isIdentifier(node) || isPropertyAccessExpression(node) || isElementAccessExpression(node);
  if (isPlace) return [node];
  if (isBinaryExpression(node)) return placesIn(node.left);

  const found: Node[] = [];
  node.forEachChild((child) => {
    found.push(...placesIn(child));
  });
  return found;
}

/** What `next = "b"`, `next ??= "b"` or `patch.status = "b"` changes. */
function assignedAt({ left, operatorToken, right }: BinaryExpression): Change[] {
  const isWhole = isIdentifier(left) && operatorToken.kind === SyntaxKind.EqualsToken;
  if (isWhole) return [{ target: left, fields: [], given: [], whole: right }];
  return placesIn(left).map((place) => changeAt(place, [right]));
}

/** What a node changes: by a new value, or in place. */
export function changesAt(node: Node): Change[] {
  if (isCallExpression(node)) return changedBy(node);
  if (isSentOn(node)) return [{ target: node.expression, fields: [anyField], given: [] }];
  if (isAssigned(node)) return assignedAt(node);
  if (isDeleteExpression(node)) return [changeAt(node.expression, [])];
  return isCounted(node) ? [changeAt(node.operand, [])] : loopedAt(node);
}

/** What `for (word of words)` changes, when `word` is a name from before the loop. */
function loopedAt(node: Node) {
  const isLoop = isForOfStatement(node) || isForInStatement(node);
  if (!isLoop || isVariableDeclarationList(node.initializer)) return [];
  return placesIn(node.initializer).map((place) => changeAt(place, [node.expression]));
}
