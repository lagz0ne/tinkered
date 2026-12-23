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
  ParameterDeclaration,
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
import type { PlainSchemas } from "./plain-schema";
import type { Remains } from "./remains";
import { isOptional } from "./syntax";
import { keyText } from "./units";
import {
  anyField,
  eachOf,
  fieldOf,
  filledIn,
  hasParts,
  isRow,
  listOf,
  listedIn,
  oneOf,
  parsedFrom,
  pickedBy,
  restOf,
  solid,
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
  /** What the names of each run need to know of the whole app. */
  type App = {
    checker: Typed.Checker;
    altered: Pick<Altered, "has" | "laterOf" | "lossesOf">;
    remains: Pick<Remains, "of" | "isLost" | "isTouched">;
    schemas: Pick<PlainSchemas, "has">;
  };
  /**
   * What a name of a run holds: its value, and `from`, the code it was made with. With a `key`,
   * it holds what that code has under it.
   */
  type Held = { value: Words.Value; from?: Expression; key?: string };
  /**
   * What the graph takes a column to hold, to see what the code picks by it. `asked` gets each
   * word that the code compares it with.
   */
  type Supposed = { table: string; column: string; word: string; asked: Set<string> };
  /** Code that gives a name to a value: a parameter may have a value of its own for no value. */
  type Named = Pick<VariableDeclaration | ParameterDeclaration, "name" | "initializer">;
}

/** The calls that give what they are given, or a copy of it. */
const giving = new Set(["structuredClone", "Object", "Promise.all"]);

/** The calls that give the fields of an object as a list. */
const listing = new Set(["Object.entries", "Object.keys", "Object.values"]);

/** The methods of a schema that give back what they are given. */
const parsing = new Set(["parse", "parseAsync"]);

/** The names of one run, and the values the graph can read for them, words above all. */
export class Names {
  private app: Names.App;
  private checker: Typed.Checker;
  private altered: Names.App["altered"];
  private held = new Map<TsSymbol, Names.Held>();
  private results = new Map<Node, Words.Value>();
  private supposed?: Names.Supposed;

  constructor(app: Names.App) {
    this.app = app;
    this.checker = app.checker;
    this.altered = app.altered;
  }

  /** The same names, where a column that a statement read has one word. */
  supposing(supposed: Names.Supposed) {
    const names = new Names(this.app);
    names.held = new Map(this.held);
    names.results = this.results;
    names.supposed = supposed;
    return names;
  }

  private supposedOf(value: Words.Value): Words.Value {
    const { supposed } = this;
    if (!supposed || !hasColumn(value, supposed)) return value;
    if (value.kind === "either") return oneOf(value.items.map((each) => this.supposedOf(each)));
    return { kind: "word", word: supposed.word };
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
    const keys = name.elements.map((each, index) => (isList ? String(index) : keyOf(each)));
    name.elements.forEach((element, index) => {
      if (element.dotDotDotToken) this.bindRest(element, keys.slice(0, index), held.value);
      else this.bindElement(element, keys[index], held);
    });
  }

  /** Gives a value to a parameter, or to the name of a loop. */
  give({ name, initializer }: Names.Named, value: Words.Value) {
    this.bind(name, { value: initializer ? oneOf([value, this.value(initializer)]) : value });
  }

  private bindRest({ name }: BindingElement, taken: (string | undefined)[], value: Words.Value) {
    const keys = taken.flatMap((key) => key ?? []);
    const isKnown = keys.length === taken.length;
    if (name) this.bind(name, { value: isKnown ? restOf(solid(value), keys) : unseenValue });
  }

  /**
   * What a name may hold at any place of its run. A value it gets later is read with no name of
   * the run: the ones it uses may hold another value by then.
   */
  private everHeld(symbol: TsSymbol, held: Names.Held): Names.Held {
    const later = this.altered.laterOf(symbol);
    if (!later) return { value: unseenValue };
    if (!later.length) return { ...held, value: this.leftOf(symbol, held.value) };

    const apart = new Names(this.app);
    const all = oneOf([held.value, ...later.map((code) => apart.value(code))]);
    return { value: this.leftOf(symbol, all) };
  }

  /** What is left of the value of a name when the code changes a part of it. */
  private leftOf(symbol: TsSymbol, value: Words.Value) {
    const losses = hasParts(value) ? this.altered.lossesOf(symbol) : [];
    if (!losses.length) return value;
    return this.app.remains.of(value, this.checker.getTypeOfSymbol(symbol), losses);
  }

  /**
   * The code a name was made with, when that still says what the name holds: nothing in it changes
   * later. The answer of a call is still that call's, when its `kind` stays.
   */
  private stillMade(symbol: TsSymbol, code: Expression) {
    const losses = this.altered.lossesOf(symbol);
    if (!losses.length) return code;

    const { remains } = this.app;
    const type = this.checker.getTypeOfSymbol(symbol);
    const isLost = isCallExpression(bare(code))
      ? remains.isLost("kind", type, losses)
      : remains.isTouched(type, losses);
    return isLost ? undefined : code;
  }

  private bindElement(element: BindingElement, key: string | undefined, held: Names.Held) {
    const { name, initializer } = element;
    if (!name) return;
    const taken = key === undefined ? unseenValue : fieldOf(solid(held.value), key);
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
    const symbol = symbolOf(this.checker, name);
    const { from, key } = (symbol && this.held.get(symbol)) ?? {};
    return symbol && from && key === undefined ? this.stillMade(symbol, from) : undefined;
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
    const code = constOf(this.checker, symbol.valueDeclaration)?.initializer;
    return code && { code, symbol };
  }

  /** The value of a `const` of a module. */
  private shownInModule(name: Identifier) {
    const made = this.madeInModule(name);
    return made && this.leftOf(made.symbol, this.value(made.code));
  }

  /** An expression with each name in place of it followed to the code it was made with. */
  codeOf(expression: Expression): Expression {
    const node = bare(expression);
    if (!isIdentifier(node)) return node;
    const shared = this.madeInModule(node);
    const made = this.madeBy(node) ?? (shared && this.stillMade(shared.symbol, shared.code));
    return made ? this.codeOf(made) : node;
  }

  /** What an object in the code has under a name: the `set` of an upsert. */
  codeAt(options: Expression, name: string): Expression | undefined {
    const node = this.codeOf(options);
    if (!isObjectLiteralExpression(node)) return undefined;
    const property = node.properties.find((each) => keyText(memberName(each)) === name);
    return property && valueIn(property);
  }

  /** Whether the code spells out each name of an object: none is spread in, or computed. */
  isShown(options: Expression) {
    const node = this.codeOf(options);
    if (!isObjectLiteralExpression(node)) return false;
    return node.properties.every((each) => keyText(memberName(each)) !== undefined);
  }

  value(expression: Expression): Words.Value {
    const value = this.supposedOf(this.whole(expression));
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
    if (!this.checker.getTypeAtLocation(node).isStringLiteralType()) return unseenValue;
    const type = this.typeOf(node);
    return type?.isStringLiteralType() ? { kind: "word", word: type.value } : unseenValue;
  }

  /**
   * The type of an expression. TypeScript narrows it by the code just before, and does not see
   * what a callback puts in a name. So a name that gets a later value has the type it was
   * declared with, as a copy of it has, and an expression with such a name in it has none.
   */
  typeOf(expression: Expression): Type | undefined {
    const node = bare(expression);
    if (!this.isMoved(node)) return this.checker.getTypeAtLocation(node);
    const copied = this.copiedFrom(node);
    if (copied) return this.typeOf(copied);

    const name = isPropertyAccessExpression(node) ? node.name : node;
    const symbol = this.checker.getSymbolAtLocation(name);
    return symbol && this.checker.getTypeOfSymbol(symbol);
  }

  /** The name, or the member, that `const final = next` is a copy of. */
  private copiedFrom(node: Node) {
    const from = isIdentifier(node) ? this.heldBy(node)?.from : undefined;
    const code = from && bare(from);
    const isCopy = code && (isIdentifier(code) || isPropertyAccessExpression(code));
    return isCopy && this.isMoved(code) ? code : undefined;
  }

  /** Whether a name in an expression gets a later value, or one of the `fields` read from it. */
  private isMoved(node: Node, fields: PropertyAccessExpression[] = []): boolean {
    if (node.kind === SyntaxKind.ThisKeyword || this.copiedFrom(node)) return true;
    if (isIdentifier(node)) return this.isMovedIn(symbolOf(this.checker, node), fields);
    if (isPropertyAccessExpression(node)) return this.isMoved(node.expression, [...fields, node]);

    let isMoved = false;
    node.forEachChild((child) => {
      isMoved ||= this.isMoved(child);
    });
    return isMoved;
  }

  private isMovedIn(symbol: TsSymbol | undefined, fields: PropertyAccessExpression[]) {
    if (!symbol) return false;
    if (this.altered.has(symbol)) return true;
    const losses = this.altered.lossesOf(symbol);
    return fields.some(({ expression, name: { text } }) => {
      const own = losses.filter(({ field }) => field === text || field === anyField);
      const type = own.length ? this.checker.getTypeAtLocation(expression) : undefined;
      return type !== undefined && this.app.remains.isLost(text, type, own);
    });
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
  private member(node: PropertyAccessExpression): Words.Value {
    const { name } = node;
    const made = isIdentifier(name) ? this.shownInModule(name) : undefined;
    return made ?? fieldOf(this.on(node), name.text);
  }

  /** What a member is read from. A read of `null` fails, but for one after a `?.`. */
  private on(node: PropertyAccessExpression | ElementAccessExpression) {
    const value = this.whole(node.expression);
    return isOptional(node) ? value : solid(value);
  }

  /**
   * `left ?? right` and `left || right`, or `left && right`, that may be `false`. In `row ?? null`
   * the right side says that there is no row, as `row` does.
   */
  private joined({ left, operatorToken: { kind }, right }: BinaryExpression): Words.Value {
    const [one, other] = [this.value(left), this.value(right)];
    if (kind === SyntaxKind.AmpersandAmpersandToken) {
      return oneOf([{ kind: "flag", flag: false }, other]);
    }
    const isFallback = kind === SyntaxKind.QuestionQuestionToken || kind === SyntaxKind.BarBarToken;
    if (!isFallback) return unseenValue;
    return isRow(one) && other.kind === "nothing" ? one : oneOf([...filledIn(one), other]);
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

  /** `next[status]`: what is under a key the code spells out, or under any one, or nothing. */
  private atKey(node: ElementAccessExpression): Words.Value {
    const { argumentExpression } = node;
    const on = this.on(node);
    if (isNumericLiteral(argumentExpression)) return fieldOf(on, argumentExpression.text);
    const key = this.value(argumentExpression);
    if (key.kind !== "word") return oneOf([eachOf(on), undefinedValue]);

    if (on.kind === "record") this.asks(key.word, Object.keys(on.fields));
    return fieldOf(on, key.word);
  }

  /** Notes the words that the code compares with the one a column is taken to hold. */
  private asks(word: string, words: readonly string[]) {
    if (word !== this.supposed?.word) return;
    for (const each of words) this.supposed.asked.add(each);
  }

  /** `new Set(["a"])`: a test asks it as it asks the list. */
  private newSet({ expression, arguments: items }: NewExpression): Words.Value {
    const [first] = items ?? [];
    return first && expression.getText() === "Set" ? this.value(first) : unseenValue;
  }

  /** A call that gives what it is given, or a part of it. The graph reads no other one. */
  private called({ expression, arguments: [first, second] }: CallExpression): Words.Value {
    const callee = expression.getText();
    const copy = first && this.copied(callee, first);
    if (copy) return copy;
    if (!isPropertyAccessExpression(expression)) return unseenValue;

    const { name, expression: on } = expression;
    if (name.text === "then") return second ? unseenValue : this.thenOf(first);
    return parsing.has(name.text) ? this.parsed(on, first) : pickedBy(name.text, this.whole(on));
  }

  /** `schema.parse(row)`: the row, when the schema changes no word. */
  private parsed(schema: Expression, given: Expression | undefined) {
    return given && this.app.schemas.has(schema) ? parsedFrom(this.whole(given)) : unseenValue;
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
    return (
      this.pickedBySupposed(name) ??
      this.heldBy(name)?.value ??
      this.shownInModule(name) ??
      unseenValue
    );
  }

  /** What a name holds when a column has the word it is taken to have. */
  private pickedBySupposed(name: Identifier) {
    const symbol = this.supposed && symbolOf(this.checker, name);
    const made = symbol && this.madeBy(name);
    return made && this.leftOf(symbol, this.value(made));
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

  /** The words an expression may be, but for `null`: from its value, or else from its type. */
  words(expression: Expression): string[] | undefined {
    return wordsIn(solid(this.value(expression))) ?? this.wordsByType(expression);
  }

  wordsByType(expression: Expression) {
    return wordsOfType(this.typeOf(expression));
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
    if (asked === undefined || left.kind !== "word" || right.kind !== "word") return undefined;

    this.asks(left.word, [right.word]);
    this.asks(right.word, [left.word]);
    return (left.word === right.word) === asked;
  }
}

/** The code of a property's value: a shorthand's is its name. */
export function valueIn(property: ObjectLiteralElementLike): Expression | undefined {
  if (isPropertyAssignment(property)) return property.initializer;
  if (!isShorthandPropertyAssignment(property)) return undefined;
  return isIdentifier(property.name) ? property.name : undefined;
}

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

/** Whether a value is what a statement read from a column, or may be, and the code left it so. */
function hasColumn(value: Words.Value, place: Pick<Names.Supposed, "table" | "column">): boolean {
  if (value.kind === "either") return value.items.some((each) => hasColumn(each, place));
  if (value.kind !== "read" || value.column !== place.column) return false;
  return !value.tables || value.tables.includes(place.table);
}

const keyOf = ({ propertyName, name }: BindingElement) => keyText(propertyName ?? name);
