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
  isCallExpression,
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

import { isCoreFile, ownSymbol, valueOf } from "@/core-code";
import { packageOf } from "@/place";
import { isStringLiteralLike, memberName } from "@/typed";
import type { Typed } from "@/typed";

import { keyText } from "./units";
import {
  eachOf,
  fieldOf,
  givenValue,
  listOf,
  oneOf,
  shared,
  sureWords,
  unseenValue,
  wordsIn,
} from "./words";
import type { Words } from "./words";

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

/** `left ?? right`, or `left || right`. */
const isFallback = (node: Expression): node is BinaryExpression =>
  isBinaryExpression(node) &&
  [SyntaxKind.QuestionQuestionToken, SyntaxKind.BarBarToken].includes(node.operatorToken.kind);

export declare namespace Names {
  /**
   * What a name of a run holds: its value; `from`, the code that made it; `column`, the property
   * it was taken from; and `after`, the tables the run had locked when it read the value.
   */
  type Held = { value: Words.Value; after: string[]; from?: Expression; column?: string };
}

/** The names of one run, and the values the graph can read for them, words above all. */
export class Names {
  private checker: Typed.Checker;
  private isAltered: (name: TsSymbol, made: Node) => boolean;
  private held = new Map<TsSymbol, Names.Held>();

  constructor(checker: Typed.Checker, isAltered: (name: TsSymbol, made: Node) => boolean) {
    this.checker = checker;
    this.isAltered = isAltered;
  }

  /** The second parameter of a `run`: its `input` is what the caller gave. */
  bindInput(name: BindingName, input: Names.Held) {
    if (!isObjectBindingPattern(name)) return;
    const element = name.elements.find((each) => keyOf(each) === "input");
    if (element?.name) this.bind(element.name, input);
  }

  /**
   * A name, or each name of a pattern, with what it holds. The value of a list or an object that
   * the code alters is lost.
   */
  bind(name: BindingName, held: Names.Held) {
    if (isIdentifier(name)) {
      const symbol = this.checker.getSymbolAtLocation(name);
      const lost = { value: givenValue, after: held.after };
      if (symbol) this.held.set(symbol, this.isAltered(symbol, name) ? lost : held);
    }
    if (isObjectBindingPattern(name)) {
      for (const element of name.elements) this.bindElement(element, held);
    }
  }

  private bindElement(element: BindingElement, { value, after }: Names.Held) {
    const key = keyOf(element);
    if (!element.name || key === undefined) return;
    const taken = element.dotDotDotToken ? value : fieldOf(value, key);
    this.bind(
      element.name,
      taken.kind === "unseen" ? { value: taken, after, column: key } : { value: taken, after },
    );
  }

  /** A local variable. A `let` may change, so its value is unseen. */
  declare({ name, initializer, parent }: VariableDeclaration, after: string[]) {
    const isFixed = initializer && parent.flags & NodeFlags.Const;
    this.bind(
      name,
      isFixed
        ? { value: this.value(initializer), after, from: initializer }
        : { value: unseenValue, after: [] },
    );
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

  /** The tables the run had locked when it read what a local name holds. */
  afterOf(name: Identifier) {
    return this.heldBy(name)?.after ?? [];
  }

  /**
   * The tables the run had locked when it read the value of an expression: the locks of the
   * oldest name in it, or `now` for one that names nothing the run read. A call the run waits
   * for gives a value of this moment, whatever it is given.
   */
  seenAt(expression: Expression, now: string[]): string[] {
    const seen: string[][] = [];
    const visit = (node: Node) => {
      if (isAwaitExpression(node) && isCallExpression(bare(node))) return;
      const held = isIdentifier(node) ? this.heldBy(node) : undefined;
      if (held && held.value.kind !== "given") seen.push(held.after);
      node.forEachChild(visit);
    };
    visit(expression);
    return seen.length ? seen.reduce(shared) : now;
  }

  value(expression: Expression): Words.Value {
    const node = bare(expression);
    if (isIdentifier(node)) return this.named(node);
    if (isPropertyAccessExpression(node)) {
      return fieldOf(this.value(node.expression), node.name.text);
    }

    if (isObjectLiteralExpression(node)) return this.record(node);
    if (isArrayLiteralExpression(node)) {
      return node.elements
        .map((item) => this.items(item))
        .reduce(listOf, { kind: "list", items: [] });
    }
    if (isFallback(node)) return oneOf([this.value(node.left), this.value(node.right)]);
    return isConditionalExpression(node) ? this.either(node) : literalOf(node);
  }

  private either({ condition, whenTrue, whenFalse }: ConditionalExpression): Words.Value {
    const flag = this.flag(condition);
    if (flag !== undefined) return this.value(flag ? whenTrue : whenFalse);
    return oneOf([this.value(whenTrue), this.value(whenFalse)]);
  }

  /** A name's value: what the run holds in it, or its `const` in a module. */
  private named(name: Identifier): Words.Value {
    const held = this.heldBy(name);
    if (held) return held.value;

    const made = isShorthandPropertyAssignment(name.parent) ? name : valueOf(this.checker, name);
    const symbol = ownSymbol(this.checker, name);
    if (made === name) return unseenValue;
    return symbol && this.isAltered(symbol, made) ? givenValue : this.value(made);
  }

  /** What an element of a list adds to it: an item, or the items of a list. */
  private items(item: Expression): Words.List {
    if (!isSpreadElement(item)) return { kind: "list", items: [this.value(item)] };
    const list = this.value(item.expression);
    return list.kind === "list" ? list : { kind: "list", items: [], rest: eachOf(list) };
  }

  private record({ properties }: ObjectLiteralExpression): Words.Value {
    let fields: Record<string, Words.Value> = {};
    let rest: Words.Value | undefined;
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

  private propertyValue(property: ObjectLiteralElementLike): Words.Value {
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

  /** The words an expression surely is, or a list surely holds. */
  sureWords(expression: Expression): string[] {
    const known = sureWords(this.value(expression));
    if (known.length) return known;

    const typed = wordsOfType(this.checker.getTypeAtLocation(bare(expression))) ?? [];
    return typed.length === 1 ? typed : [];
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

/** The words of a type that holds nothing else, but for `null` and `undefined`. */
export function wordsOfType(type: Type | undefined): string[] | undefined {
  if (!type) return undefined;
  const all = type.isUnionType() ? type.getTypes() : [type];
  const parts = all.filter(({ flags }) => !(flags & (TypeFlags.Undefined | TypeFlags.Null)));
  const words = parts.flatMap((part) => (part.isStringLiteralType() ? [part.value] : []));
  return words.length && words.length === parts.length ? words : undefined;
}

/** A word or a flag the code spells out. */
function literalOf(node: Expression): Words.Value {
  if (isStringLiteralLike(node)) return { kind: "word", word: node.text };
  const flag = node.kind === SyntaxKind.TrueKeyword;
  return flag || node.kind === SyntaxKind.FalseKeyword ? { kind: "flag", flag } : unseenValue;
}

const keyOf = ({ propertyName, name }: BindingElement) => keyText(propertyName ?? name);
