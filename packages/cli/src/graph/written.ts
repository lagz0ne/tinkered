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
  isObjectLiteralExpression,
  isPropertyAccessExpression,
  isPropertyAssignment,
  isSpreadAssignment,
  isSpreadElement,
} from "typescript-api/ast/is";
import { SymbolFlags, TypeFlags } from "typescript-api/sync";
import type { Type } from "typescript-api/sync";

import { memberName } from "@/typed";
import type { Typed } from "@/typed";

import { unseen } from "./file";
import { valueIn, wordsOfType } from "./names";
import type { Names } from "./names";
import { keyText } from "./units";
import { eachOf, mayBeLeftOut, partsIn } from "./words";
import type { Words } from "./words";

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
  const node = names.codeOf(value);
  const rows = (each: Expression) => rowsIn(checker, names, each);
  if (isObjectLiteralExpression(node)) return [objectRow(checker, names, node)];
  if (isArrayLiteralExpression(node)) {
    return node.elements.flatMap((each) => rows(isSpreadElement(each) ? each.expression : each));
  }

  const sides = sidesOf(names, node);
  if (sides) return sides.flatMap((each) => (each ? rows(each) : [[]]));
  const each = mappedTo(names, node);
  if (each) return rows(each);
  const type = names.typeOf(node);
  return rowsHeld(names.value(node)) ?? (type ? rowsOfType(checker, type) : [[anyColumn]]);
}

/** The rows of a value that the run holds: of a `let`, or of what an operation answers. */
function rowsHeld(value: Words.Value): Rows.Column[][] | undefined {
  if (value.kind === "nothing") return [];
  if (value.kind === "either") {
    const rows = value.items.map(rowsHeld);
    return rows.every((each) => each !== undefined) ? rows.flat() : undefined;
  }
  if (value.kind !== "record" || value.rest) return undefined;
  return [Object.entries(value.fields).flatMap(([column, given]) => columnOf(column, given))];
}

/** A column with the words of its value, or those of its type when the value is not all known. */
function columnOf(column: string, given: Words.Value, byType?: () => string[] | undefined) {
  const to = partsIn(given);
  if (!to.length) return [];
  const words = to.includes(unseen) ? byType?.() : undefined;
  const written = to.some((word) => word !== unseen);
  return [{ column, to: words ?? to, written, sure: !mayBeLeftOut(given) }];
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

/** What `list.map((each) => ({ … }))` makes of each item, where `each` may be any of them. */
function mappedTo(names: Names, node: Expression): Expression | undefined {
  if (!isCallExpression(node) || !isPropertyAccessExpression(node.expression)) return undefined;
  const { name, expression: list } = node.expression;
  const [made] = node.arguments;
  const isMap = name.text === "map" && made && isArrowFunction(made);
  if (!isMap || isBlock(made.body)) return undefined;

  const [each] = made.parameters;
  if (each) names.bind(each.name, { value: eachOf(names.value(list)) });
  return made.body;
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

  return columnOf(column, names.value(value), () => names.wordsByType(value));
}

/** The methods that give a column a value when an insert leaves it out. */
const filling = ["default", "$default", "$defaultFn"];

/** The value of `text().default("draft")`, or of `$default(() => "draft")`, in any place. */
function defaultOf(node: Expression): Expression | undefined {
  if (!isCallExpression(node) || !isPropertyAccessExpression(node.expression)) return undefined;
  const { name, expression } = node.expression;
  const [given] = node.arguments;
  if (!given || !filling.includes(name.text)) return defaultOf(expression);
  return isArrowFunction(given) && !isBlock(given.body) ? given.body : given;
}

/**
 * The words a drizzle table gives its columns by itself, when an insert leaves them out. A
 * table's type keeps the place where the code makes each column.
 */
export function defaultsOf(checker: Typed.Checker, names: Names, table: Expression): Rows.Column[] {
  const columns = checker.getTypeAtLocation(table).getProperties();
  return columns.flatMap(({ name, declarations: [declared] }) => {
    const isMade = declared?.kind === SyntaxKind.PropertyAssignment;
    const made = isMade ? checker.nodeOf(declared) : undefined;
    const given = made && isPropertyAssignment(made) ? defaultOf(made.initializer) : undefined;
    return given ? columnOf(name, names.value(given)) : [];
  });
}
