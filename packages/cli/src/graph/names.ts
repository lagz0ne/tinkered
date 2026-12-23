import { NodeFlags, SyntaxKind } from "typescript-api/ast";
import type {
  BinaryExpression,
  BindingElement,
  BindingName,
  ConditionalExpression,
  Expression,
  Identifier,
  Node,
  ObjectLiteralElementLike,
  ObjectLiteralExpression,
  PropertyAccessExpression,
  VariableDeclaration,
} from "typescript-api/ast";
import {
  isArrayLiteralExpression,
  isAsExpression,
  isAwaitExpression,
  isBinaryExpression,
  isConditionalExpression,
  isIdentifier,
  isNonNullExpression,
  isObjectBindingPattern,
  isObjectLiteralExpression,
  isParenthesizedExpression,
  isPrefixUnaryExpression,
  isPropertyAccessExpression,
  isPropertyAssignment,
  isSatisfiesExpression,
  isShorthandPropertyAssignment,
  isSpreadAssignment,
  isSpreadElement,
} from "typescript-api/ast/is";
import { TypeFlags } from "typescript-api/sync";
import type { Symbol as TsSymbol, Type } from "typescript-api/sync";

import { isCoreFile, valueOf } from "@/core-code";
import { packageOf } from "@/place";
import { isStringLiteralLike, memberName } from "@/typed";
import type { Typed } from "@/typed";

import { keyText } from "./units";
import { fieldOf, unseenValue, wordsIn } from "./words";
import type { Value } from "./words";

/** An expression with no `await`, no parentheses and no type words around it. */
export function bare(node: Expression): Expression {
  const wraps =
    isParenthesizedExpression(node) ||
    isAsExpression(node) ||
    isSatisfiesExpression(node) ||
    isNonNullExpression(node) ||
    isAwaitExpression(node);
  return wraps ? bare(node.expression) : node;
}

const same = [SyntaxKind.EqualsEqualsEqualsToken, SyntaxKind.EqualsEqualsToken];
const other = [SyntaxKind.ExclamationEqualsEqualsToken, SyntaxKind.ExclamationEqualsToken];

/** Whether a comparison asks for the same value: `true` for `===`, `false` for `!==`. */
export function asksSame({ operatorToken }: BinaryExpression) {
  if (same.includes(operatorToken.kind)) return true;
  return other.includes(operatorToken.kind) ? false : undefined;
}

/**
 * What a name of a run holds: its value; `from`, the code that made it; and `column`, the
 * property it was taken from.
 */
type Held = { value: Value; from?: Expression; column?: string };

/** The names of one run, and the values the graph can read for them, words above all. */
export class Names {
  private checker: Typed.Checker;
  private held = new Map<TsSymbol, Held>();

  constructor(checker: Typed.Checker) {
    this.checker = checker;
  }

  /** The second parameter of a `run`: its `input` is what the caller gave. */
  bindInput(name: BindingName, input: Value) {
    if (!isObjectBindingPattern(name)) return;
    const element = name.elements.find((each) => keyOf(each) === "input");
    if (element?.name) this.bind(element.name, { value: input });
  }

  /** A name, or each name of a pattern, with what it holds. */
  bind(name: BindingName, held: Held) {
    if (isIdentifier(name)) {
      const symbol = this.checker.getSymbolAtLocation(name);
      if (symbol) this.held.set(symbol, held);
    }
    if (isObjectBindingPattern(name)) {
      for (const element of name.elements) this.bindElement(element, held);
    }
  }

  private bindElement(element: BindingElement, { value }: Held) {
    const key = keyOf(element);
    if (!element.name || key === undefined) return;
    const taken = element.dotDotDotToken ? value : fieldOf(value, key);
    this.bind(
      element.name,
      taken.kind === "unseen" ? { value: taken, column: key } : { value: taken },
    );
  }

  /** A local variable. A `let` may change, so its value is unseen. */
  declare({ name, initializer, parent }: VariableDeclaration) {
    if (!initializer) return;
    const fixed = parent.flags & NodeFlags.Const;
    this.bind(name, fixed ? { value: this.value(initializer), from: initializer } : unread);
  }

  /** The symbol of a name, also of a shorthand property. */
  symbolOf(name: Identifier) {
    return isShorthandPropertyAssignment(name.parent)
      ? this.checker.getShorthandAssignmentValueSymbol(name.parent)
      : this.checker.getSymbolAtLocation(name);
  }

  private heldBy(name: Identifier) {
    const symbol = this.symbolOf(name);
    return symbol && this.held.get(symbol);
  }

  /** The code a local name was made with. */
  madeBy(name: Identifier) {
    return this.heldBy(name)?.from;
  }

  value(expression: Expression): Value {
    const node = bare(expression);
    if (isIdentifier(node)) return this.named(node);
    if (isPropertyAccessExpression(node)) {
      return fieldOf(this.value(node.expression), node.name.text);
    }

    if (isObjectLiteralExpression(node)) return this.record(node);
    if (isArrayLiteralExpression(node)) {
      return { kind: "list", items: node.elements.flatMap((item) => this.items(item)) };
    }
    return isConditionalExpression(node) ? this.either(node) : literalOf(node);
  }

  private either({ condition, whenTrue, whenFalse }: ConditionalExpression): Value {
    const flag = this.flag(condition);
    if (flag !== undefined) return this.value(flag ? whenTrue : whenFalse);
    return { kind: "either", items: [this.value(whenTrue), this.value(whenFalse)] };
  }

  /** A name's value: what the run holds in it, or its `const` in a module. */
  private named(name: Identifier): Value {
    const held = this.heldBy(name);
    if (held) return held.value;
    const made = isShorthandPropertyAssignment(name.parent) ? name : valueOf(this.checker, name);
    return made === name ? unseenValue : this.value(made);
  }

  private items(item: Expression): Value[] {
    if (!isSpreadElement(item)) return [this.value(item)];
    const list = this.value(item.expression);
    return list.kind === "list" ? list.items : [unseenValue];
  }

  private record({ properties }: ObjectLiteralExpression): Value {
    let fields: Record<string, Value> = {};
    let rest: Value | undefined;
    for (const property of properties) {
      const key = keyText(memberName(property));
      if (key !== undefined) fields[key] = this.propertyValue(property);
      if (!isSpreadAssignment(property)) continue;

      const value = this.value(property.expression);
      const spread = value.kind === "record" ? value : { fields: {}, rest: value };
      fields = spread.rest ? spread.fields : { ...fields, ...spread.fields };
      rest = spread.rest ?? rest;
    }
    return { kind: "record", fields, rest };
  }

  private propertyValue(property: ObjectLiteralElementLike): Value {
    if (isPropertyAssignment(property)) return this.value(property.initializer);
    const short = isShorthandPropertyAssignment(property) && isIdentifier(property.name);
    return short ? this.named(property.name) : unseenValue;
  }

  /** The words an expression may be: from its value, or else from its type. */
  words(expression: Expression): string[] | undefined {
    const known = wordsIn(this.value(expression));
    if (known) return known;

    return wordsOfType(this.checker.getTypeAtLocation(bare(expression)));
  }

  /** Whether a test is known to pass, from what the caller gave: `input.paid`. */
  flag(test: Expression): boolean | undefined {
    const node = bare(test);
    if (isPrefixUnaryExpression(node) && node.operator === SyntaxKind.ExclamationToken) {
      const flag = this.flag(node.operand);
      return flag === undefined ? undefined : !flag;
    }
    if (isBinaryExpression(node)) return this.compared(node);
    const value = this.value(node);
    return value.kind === "flag" ? value.flag : undefined;
  }

  private compared(node: BinaryExpression) {
    const asked = asksSame(node);
    const [left, right] = [this.value(node.left), this.value(node.right)];
    const known = asked !== undefined && left.kind === "word" && right.kind === "word";
    return known ? (left.word === right.word) === asked : undefined;
  }

  /**
   * The column an expression reads from a row, by the property's name: `row.status`, or `status`
   * taken out of a row. What the caller sent is no row, and nor is a value whose property a
   * package declares, such as the `status` of what `settle` gives.
   */
  column(expression: Expression): string | undefined {
    const node = bare(expression);
    if (isPropertyAccessExpression(node)) {
      return this.isRow(node) ? node.name.text : undefined;
    }
    const held = isIdentifier(node) ? this.heldBy(node) : undefined;
    return held?.column ?? (held?.from && this.column(held.from));
  }

  private isRow(read: PropertyAccessExpression) {
    return this.value(read).kind === "unseen" && !this.isShipped(read.name);
  }

  /** A property a package declares: a row's columns come from the app's own code. */
  private isShipped(name: Node) {
    const [declared] = this.checker.getSymbolAtLocation(name)?.declarations ?? [];
    return (
      declared !== undefined &&
      (isCoreFile(declared.path) || packageOf(declared.path) !== undefined)
    );
  }
}

const unread: Held = { value: unseenValue };

/** The words of a type that holds nothing else, but for `null` and `undefined`. */
export function wordsOfType(type: Type | undefined): string[] | undefined {
  if (!type) return undefined;
  const all = type.isUnionType() ? type.getTypes() : [type];
  const parts = all.filter(({ flags }) => !(flags & (TypeFlags.Undefined | TypeFlags.Null)));
  const words = parts.flatMap((part) => (part.isStringLiteralType() ? [part.value] : []));
  return words.length && words.length === parts.length ? words : undefined;
}

/** A word or a flag the code spells out. */
function literalOf(node: Expression): Value {
  if (isStringLiteralLike(node)) return { kind: "word", word: node.text };
  const flag = node.kind === SyntaxKind.TrueKeyword;
  return flag || node.kind === SyntaxKind.FalseKeyword ? { kind: "flag", flag } : unseenValue;
}

const keyOf = ({ propertyName, name }: BindingElement) => keyText(propertyName ?? name);
