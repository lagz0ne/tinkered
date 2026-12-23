import { SyntaxKind } from "typescript-api/ast";
import type {
  Expression,
  ObjectLiteralElementLike,
  ObjectLiteralExpression,
} from "typescript-api/ast";
import {
  isArrayLiteralExpression,
  isArrowFunction,
  isBinaryExpression,
  isBlock,
  isCallExpression,
  isConditionalExpression,
  isIdentifier,
  isObjectLiteralExpression,
  isPropertyAccessExpression,
  isPropertyAssignment,
  isShorthandPropertyAssignment,
  isSpreadAssignment,
  isSpreadElement,
} from "typescript-api/ast/is";
import { SymbolFlags, TypeFlags } from "typescript-api/sync";
import type { Type } from "typescript-api/sync";

import { isStringLiteralLike, memberName } from "@/typed";
import type { Typed } from "@/typed";

import { unseen } from "./file";
import { bare, wordsOfType } from "./names";
import type { Names } from "./names";
import { keyText } from "./units";
import { wordsIn } from "./words";

export declare namespace Rows {
  /**
   * A column that a row writes, with its words. `written`: the code has them, not only a type.
   * `sure`: the row always has the column. A column that is `?` may be any one of the table.
   */
  type Column = { column: string; to: string[]; written: boolean; sure: boolean };
}

/** A column the code does not name, with a value it does not say. */
export const anyColumn: Rows.Column = { column: unseen, to: [unseen], written: false, sure: false };

const isObject = ({ flags }: Type) => (flags & (TypeFlags.Object | TypeFlags.Intersection)) !== 0;

const isOpen = ({ flags }: Type) => (flags & (TypeFlags.Any | TypeFlags.Unknown)) !== 0;

/** The rows a type may be: each part of a union, and each item of a list. */
function rowsOfType(checker: Typed.Checker, type: Type): Rows.Column[][] {
  if (type.isUnionType()) return type.getTypes().flatMap((each) => rowsOfType(checker, each));
  if (type.flags & TypeFlags.Never) return [];
  if (isOpen(type)) return [[anyColumn]];
  if (!isObject(type)) return [[]];

  const item = type.getNumberIndexType();
  if (item) return rowsOfType(checker, item);
  const columns = type.getProperties().map((property) => {
    const words = wordsOfType(checker.getTypeOfSymbol(property));
    const sure = !(property.flags & SymbolFlags.Optional);
    return { column: property.name, to: words ?? [unseen], written: false, sure };
  });
  return [type.getStringIndexType() ? [...columns, anyColumn] : columns];
}

/** One column of two rows that may be: it has the words of both. */
const joined = (one: Rows.Column, other: Rows.Column): Rows.Column => ({
  ...one,
  to: [...new Set([...one.to, ...other.to])],
  written: one.written || other.written,
  sure: one.sure && other.sure,
});

/** One row for all that a value may be: a column that one of them leaves out is not sure. */
function eitherRow(rows: Rows.Column[][]): Rows.Column[] {
  const names = new Set(rows.flat().map(({ column }) => column));
  return [...names].flatMap((name) => {
    const found = rows.map((row) => row.find(({ column }) => column === name));
    const [first, ...rest] = found.filter((each) => each !== undefined);
    if (!first) return [];
    const all = rest.reduce(joined, first);
    return [{ ...all, sure: all.sure && !found.includes(undefined) }];
  });
}

/** What a row holds: a later column of a name wins, when the row always has it. */
function rowOf(parts: Rows.Column[]): Rows.Column[] {
  const row = new Map<string, Rows.Column>();
  for (const each of parts) {
    const before = row.get(each.column);
    const both = before && !each.sure ? { ...joined(before, each), sure: before.sure } : each;
    row.set(each.column, both);
  }
  return [...row.values()];
}

/**
 * The rows a value may be, each with the columns the code writes in it: a list of rows, one of
 * two, and `ids.map((id) => ({ … }))`. A value the code does not write is read from its type.
 */
export function rowsIn(checker: Typed.Checker, names: Names, value: Expression): Rows.Column[][] {
  const node = bare(value);
  const rows = (each: Expression) => rowsIn(checker, names, each);
  const made = isIdentifier(node) ? names.madeBy(node) : undefined;
  if (made) return rows(made);
  if (isObjectLiteralExpression(node)) return [objectRow(checker, names, node)];
  if (isArrayLiteralExpression(node)) {
    return node.elements.flatMap((each) => rows(isSpreadElement(each) ? each.expression : each));
  }

  const sides = sidesOf(names, node);
  if (sides) return sides.flatMap((each) => (each ? rows(each) : [[]]));
  const each = mappedTo(node);
  return each ? rows(each) : rowsOfType(checker, checker.getTypeAtLocation(node));
}

/** The sides of `a ? b : c`, `a ?? b` and `a && b` that a value may come from; none is no row. */
function sidesOf(names: Names, node: Expression): (Expression | undefined)[] | undefined {
  if (isBinaryExpression(node)) {
    const isAnd = node.operatorToken.kind === SyntaxKind.AmpersandAmpersandToken;
    return [isAnd ? undefined : node.left, node.right];
  }
  if (!isConditionalExpression(node)) return undefined;

  const flag = names.flag(node.condition);
  if (flag === undefined) return [node.whenTrue, node.whenFalse];
  return [flag ? node.whenTrue : node.whenFalse];
}

/** What `list.map((each) => ({ … }))` makes of each item. */
function mappedTo(node: Expression): Expression | undefined {
  if (!isCallExpression(node) || !isPropertyAccessExpression(node.expression)) return undefined;
  const [made] = node.arguments;
  const isMap = node.expression.name.text === "map" && made && isArrowFunction(made);
  return isMap && !isBlock(made.body) ? made.body : undefined;
}

const objectRow = (
  checker: Typed.Checker,
  names: Names,
  { properties }: ObjectLiteralExpression,
): Rows.Column[] => rowOf(properties.flatMap((each) => propertyIn(checker, names, each)));

function propertyIn(
  checker: Typed.Checker,
  names: Names,
  property: ObjectLiteralElementLike,
): Rows.Column[] {
  if (isSpreadAssignment(property)) {
    return eitherRow(rowsIn(checker, names, property.expression));
  }
  const column = keyText(memberName(property));
  const value = valueIn(property);
  if (column === undefined || !value) return [anyColumn];

  const written = wordsIn(names.value(value)) !== undefined;
  return [{ column, to: names.words(value) ?? [unseen], written, sure: true }];
}

/** The code of a property's value: a shorthand's is its name. */
function valueIn(property: ObjectLiteralElementLike): Expression | undefined {
  if (isPropertyAssignment(property)) return property.initializer;
  if (!isShorthandPropertyAssignment(property)) return undefined;
  return isIdentifier(property.name) ? property.name : undefined;
}

/** What an object in the code holds under a name: the `set` of an upsert. */
export function valueAt(options: Expression, name: string): Expression | undefined {
  const node = bare(options);
  if (!isObjectLiteralExpression(node)) return undefined;
  const property = node.properties.find((each) => keyText(memberName(each)) === name);
  return property && valueIn(property);
}

/** The word of `text().default("draft")`, wherever it is in the chain. */
function defaultOf(node: Expression): string | undefined {
  if (!isCallExpression(node) || !isPropertyAccessExpression(node.expression)) return undefined;
  const { name, expression } = node.expression;
  const [word] = node.arguments;
  const isWord = name.text === "default" && word && isStringLiteralLike(word);
  return isWord ? word.text : defaultOf(expression);
}

/**
 * The words a drizzle table gives its columns by itself, when an insert leaves them out. A
 * table's type keeps the place where the code makes each column.
 */
export function defaultsOf(checker: Typed.Checker, table: Expression): Rows.Column[] {
  const columns = checker.getTypeAtLocation(table).getProperties();
  return columns.flatMap(({ name, declarations: [declared] }) => {
    const isMade = declared?.kind === SyntaxKind.PropertyAssignment;
    const made = isMade ? declared.resolve() : undefined;
    const word = made && isPropertyAssignment(made) ? defaultOf(made.initializer) : undefined;
    return word === undefined ? [] : [{ column: name, to: [word], written: true, sure: true }];
  });
}
