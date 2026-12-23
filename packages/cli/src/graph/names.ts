import { SyntaxKind } from "typescript-api/ast";
import type {
  BinaryExpression,
  BindingElement,
  BindingName,
  CallExpression,
  ConditionalExpression,
  ElementAccessExpression,
  Expression,
  Identifier,
  NewExpression,
  Node,
  ObjectLiteralElementLike,
  ObjectLiteralExpression,
  PropertyAccessExpression,
  VariableDeclaration,
} from "typescript-api/ast";
import {
  isArrayBindingPattern,
  isArrayLiteralExpression,
  isArrowFunction,
  isAsExpression,
  isAwaitExpression,
  isBinaryExpression,
  isBlock,
  isCallExpression,
  isConditionalExpression,
  isElementAccessExpression,
  isIdentifier,
  isNewExpression,
  isNonNullExpression,
  isNumericLiteral,
  isObjectLiteralExpression,
  isParenthesizedExpression,
  isPrefixUnaryExpression,
  isPropertyAccessExpression,
  isPropertyAssignment,
  isSatisfiesExpression,
  isShorthandPropertyAssignment,
  isSpreadAssignment,
  isSpreadElement,
  isVariableStatement,
} from "typescript-api/ast/is";
import { TypeFlags } from "typescript-api/sync";
import type { Symbol as TsSymbol, Type } from "typescript-api/sync";

import { constOf, ownSymbol } from "@/core-code";
import { isStringLiteralLike, memberName } from "@/typed";
import type { Typed } from "@/typed";

import type { Altered } from "./altered";
import { keyText } from "./units";
import {
  eachOf,
  fieldOf,
  filledIn,
  listOf,
  listedIn,
  oneOf,
  parsedFrom,
  pickedBy,
  spreadOn,
  undefinedValue,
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

/** The symbol a name stands for, through an import, and also of a shorthand property. */
export function symbolOf(checker: Typed.Checker, name: Identifier) {
  return isShorthandPropertyAssignment(name.parent)
    ? checker.getShorthandAssignmentValueSymbol(name.parent)
    : ownSymbol(checker, name);
}

export declare namespace Names {
  /**
   * What a name of a run holds: its value, and `from`, the code it was made with. With a `key`,
   * it holds what that code has under it.
   */
  type Held = { value: Words.Value; from?: Expression; key?: string };
}

/** The calls that give what they are given, or a copy of it. */
const giving = new Set(["structuredClone", "Object", "Promise.all"]);

/** The calls that give the fields of an object as a list. */
const listing = new Set(["Object.entries", "Object.keys", "Object.values"]);

/** The methods of a schema that give back what they are given. */
const parsing = new Set(["parse", "parseAsync"]);

/** The names of one run, and the values the graph can read for them, words above all. */
export class Names {
  private checker: Typed.Checker;
  private altered: Pick<Altered, "has" | "laterOf">;
  private held = new Map<TsSymbol, Names.Held>();
  private results = new Map<Node, Words.Value>();

  constructor(checker: Typed.Checker, altered: Pick<Altered, "has" | "laterOf">) {
    this.checker = checker;
    this.altered = altered;
  }

  /** What a statement or a call of an operation gave, by its last call. */
  gave(call: Node, value: Words.Value) {
    this.results.set(call, value);
  }

  /** A name, or each name of a pattern, with what it holds. */
  bind(name: BindingName, held: Names.Held) {
    if (isIdentifier(name)) {
      const symbol = this.checker.getSymbolAtLocation(name);
      if (symbol) this.held.set(symbol, this.everHeld(symbol, held));
      return;
    }
    const isList = isArrayBindingPattern(name);
    name.elements.forEach((element, index) => {
      this.bindElement(element, isList ? String(index) : keyOf(element), held);
    });
  }

  /**
   * What a name may hold at any place of its run. A value it gets later is read with no name of
   * the run: the ones it uses may hold another value by then.
   */
  private everHeld(symbol: TsSymbol, held: Names.Held): Names.Held {
    const later = this.altered.laterOf(symbol);
    if (!later) return { value: unseenValue };
    if (!later.length) return held;
    const apart = new Names(this.checker, this.altered);
    return { value: oneOf([held.value, ...later.map((code) => apart.value(code))]) };
  }

  private bindElement(element: BindingElement, key: string | undefined, held: Names.Held) {
    const { name, initializer, dotDotDotToken } = element;
    if (!name) return;
    if (dotDotDotToken) return this.bind(name, { value: restOf(held.value) });
    const taken = key === undefined ? unseenValue : fieldOf(held.value, key);
    if (initializer) return this.bind(name, { value: oneOf([taken, this.value(initializer)]) });

    const from = held.key === undefined ? held.from : undefined;
    this.bind(name, { value: taken, from, key });
  }

  /** A local variable. `let next;` holds nothing at first; the name of a loop holds an item. */
  declare({ name, initializer, parent }: VariableDeclaration) {
    const none = isVariableStatement(parent.parent) ? undefinedValue : unseenValue;
    const value = initializer ? this.value(initializer) : none;
    this.bind(name, { value, from: initializer });
  }

  private heldBy(name: Identifier) {
    const symbol = symbolOf(this.checker, name);
    return symbol && this.held.get(symbol);
  }

  /** The code a local name was made with. */
  madeBy(name: Identifier) {
    const held = this.heldBy(name);
    return held?.key === undefined ? held?.from : undefined;
  }

  /** The code that `kind` was taken from, in `const { kind } = await op.run()`. */
  kindFrom(name: Identifier) {
    const held = this.heldBy(name);
    return held?.key === "kind" ? held.from : undefined;
  }

  /** The code a `const` of a module was made with, when nothing alters its value. */
  private madeInModule(name: Identifier) {
    const symbol = symbolOf(this.checker, name);
    if (!symbol || this.held.has(symbol) || this.altered.has(symbol)) return undefined;
    return constOf(symbol.valueDeclaration)?.initializer;
  }

  /** An expression with each name in place of it followed to the code it was made with. */
  codeOf(expression: Expression): Expression {
    const node = bare(expression);
    if (!isIdentifier(node)) return node;
    const made = this.madeBy(node) ?? this.madeInModule(node);
    return made ? this.codeOf(made) : node;
  }

  /** What an object in the code has under a name: the `set` of an upsert. */
  codeAt(options: Expression, name: string): Expression | undefined {
    const node = this.codeOf(options);
    if (!isObjectLiteralExpression(node)) return undefined;
    const property = node.properties.find((each) => keyText(memberName(each)) === name);
    return property && valueIn(property);
  }

  value(expression: Expression): Words.Value {
    const value = this.whole(expression);
    return value.kind === "unseen" ? this.typed(bare(expression)) : value;
  }

  /** The value of code that another part of the code reads a part of, so it is no word. */
  private whole(expression: Expression): Words.Value {
    const node = bare(expression);
    return this.results.get(node) ?? this.shown(node);
  }

  /** The one word a name or a member has by its type: `Status.Open`, or `next` in a `case "b"`. */
  private typed(node: Expression): Words.Value {
    if (!isIdentifier(node) && !isPropertyAccessExpression(node)) return unseenValue;
    const type = this.checker.getTypeAtLocation(node);
    return type.isStringLiteralType() ? { kind: "word", word: type.value } : unseenValue;
  }

  private shown(node: Expression): Words.Value {
    if (isIdentifier(node)) return this.named(node);
    if (isPropertyAccessExpression(node)) return this.member(node);
    if (isElementAccessExpression(node)) return this.atKey(node);
    if (isCallExpression(node)) return this.called(node);

    if (isNewExpression(node)) return this.newSet(node);
    if (isConditionalExpression(node)) return this.either(node);
    return isBinaryExpression(node) ? this.joined(node) : this.written(node);
  }

  /** `row.status`, or `words.open` of a module that is imported whole. */
  private member({ expression, name }: PropertyAccessExpression): Words.Value {
    const made = isIdentifier(name) ? this.madeInModule(name) : undefined;
    return made ? this.value(made) : fieldOf(this.whole(expression), name.text);
  }

  /** `left ?? right` and `left || right`, or `left && right`, that may be `false`. */
  private joined({ left, operatorToken, right }: BinaryExpression): Words.Value {
    if (operatorToken.kind === SyntaxKind.AmpersandAmpersandToken) {
      return oneOf([{ kind: "flag", flag: false }, this.value(right)]);
    }
    const isFallback = [SyntaxKind.QuestionQuestionToken, SyntaxKind.BarBarToken].includes(
      operatorToken.kind,
    );
    return isFallback ? oneOf([...filledIn(this.value(left)), this.value(right)]) : unseenValue;
  }

  private written(node: Expression): Words.Value {
    if (isObjectLiteralExpression(node)) return this.record(node);
    if (!isArrayLiteralExpression(node)) return literalOf(node);
    return node.elements
      .map((item) => this.items(item))
      .reduce(listOf, { kind: "list", items: [] });
  }

  private either({ condition, whenTrue, whenFalse }: ConditionalExpression): Words.Value {
    const flag = this.flag(condition);
    if (flag !== undefined) return this.value(flag ? whenTrue : whenFalse);
    return oneOf([this.value(whenTrue), this.value(whenFalse)]);
  }

  /** `next[status]`: what is under a key the code spells out, or under any one. */
  private atKey({ expression, argumentExpression }: ElementAccessExpression): Words.Value {
    const on = this.whole(expression);
    if (isNumericLiteral(argumentExpression)) return fieldOf(on, argumentExpression.text);
    const key = this.value(argumentExpression);
    return key.kind === "word" ? fieldOf(on, key.word) : eachOf(on);
  }

  /** `new Set(["a"])`: a test asks it as it asks the list. */
  private newSet({ expression, arguments: items }: NewExpression): Words.Value {
    const [first] = items ?? [];
    return first && expression.getText() === "Set" ? this.value(first) : unseenValue;
  }

  /** A call that gives what it is given, or a part of it. The graph reads no other one. */
  private called({ expression, arguments: [first] }: CallExpression): Words.Value {
    const callee = expression.getText();
    const copy = first && this.copied(callee, first);
    if (copy) return copy;
    if (!isPropertyAccessExpression(expression)) return unseenValue;

    const { name, expression: on } = expression;
    if (name.text === "then") return this.thenOf(first);
    const isParsed = parsing.has(name.text) && callee !== "JSON.parse";
    if (!isParsed) return pickedBy(name.text, this.whole(on));
    return first ? parsedFrom(this.value(first)) : unseenValue;
  }

  /** What a function of the language gives: a value, a copy of it, or a list of its fields. */
  private copied(callee: string, given: Expression) {
    if (giving.has(callee)) return this.value(given);
    return listing.has(callee) ? listedIn(callee, this.value(given)) : undefined;
  }

  /** `rows.then((all) => all[0])`: the walk gave `all` what the promise gives. */
  private thenOf(callback: Expression | undefined) {
    const isPart = callback && isArrowFunction(callback) && !isBlock(callback.body);
    return isPart ? this.value(callback.body) : unseenValue;
  }

  /** A name's value: what the run holds in it, or its `const` in a module. */
  private named(name: Identifier): Words.Value {
    if (name.text === "undefined") return undefinedValue;
    const held = this.heldBy(name);
    if (held) return held.value;
    const made = this.madeInModule(name);
    return made ? this.value(made) : unseenValue;
  }

  /** What an element of a list adds to it: an item, or the items of a list. */
  private items(item: Expression): Words.List {
    if (!isSpreadElement(item)) return { kind: "list", items: [this.value(item)] };
    const list = this.value(item.expression);
    return list.kind === "list" ? list : { kind: "list", items: [], rest: eachOf(list) };
  }

  private record({ properties }: ObjectLiteralExpression): Words.Value {
    let record: Words.Fields = { kind: "record", fields: {} };
    for (const property of properties) {
      const key = keyText(memberName(property));
      if (isSpreadAssignment(property)) {
        record = spreadOn(record, this.value(property.expression));
      } else if (key === undefined) {
        record = spreadOn(record, unseenValue);
      } else {
        const code = valueIn(property);
        const value = code ? this.value(code) : unseenValue;
        record = { ...record, fields: { ...record.fields, [key]: value } };
      }
    }
    return record;
  }

  /** The words an expression may be: from its value, or else from its type. */
  words(expression: Expression): string[] | undefined {
    return wordsIn(this.value(expression)) ?? this.wordsByType(expression);
  }

  wordsByType(expression: Expression) {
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
}

/** The code of a property's value: a shorthand's is its name. */
export function valueIn(property: ObjectLiteralElementLike): Expression | undefined {
  if (isPropertyAssignment(property)) return property.initializer;
  if (!isShorthandPropertyAssignment(property)) return undefined;
  return isIdentifier(property.name) ? property.name : undefined;
}

/** What `...rest` of a pattern holds: the other items of a list, or the other fields. */
const restOf = (value: Words.Value): Words.Value =>
  value.kind === "list" ? { kind: "list", items: [], rest: eachOf(value) } : value;

/** The words of a type that holds nothing else, but for `null` and `undefined`. */
export function wordsOfType(type: Type | undefined): string[] | undefined {
  if (!type) return undefined;
  const all = type.isUnionType() ? type.getTypes() : [type];
  const parts = all.filter(({ flags }) => !(flags & (TypeFlags.Undefined | TypeFlags.Null)));
  const words = parts.flatMap((part) => (part.isStringLiteralType() ? [part.value] : []));
  return words.length && words.length === parts.length ? words : undefined;
}

/** A word or a flag the code spells out, or `null`. */
function literalOf(node: Expression): Words.Value {
  if (isStringLiteralLike(node)) return { kind: "word", word: node.text };
  if (node.kind === SyntaxKind.NullKeyword) return { kind: "nothing", word: "null" };
  const flag = node.kind === SyntaxKind.TrueKeyword;
  return flag || node.kind === SyntaxKind.FalseKeyword ? { kind: "flag", flag } : unseenValue;
}

const keyOf = ({ propertyName, name }: BindingElement) => keyText(propertyName ?? name);
