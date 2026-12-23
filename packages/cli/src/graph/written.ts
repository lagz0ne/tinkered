import { SyntaxKind } from "typescript-api/ast";
import type { Expression, ObjectLiteralElementLike } from "typescript-api/ast";
import {
  isArrayLiteralExpression,
  isCallExpression,
  isIdentifier,
  isObjectLiteralExpression,
  isPropertyAccessExpression,
  isPropertyAssignment,
  isShorthandPropertyAssignment,
  isSpreadAssignment,
} from "typescript-api/ast/is";
import { TypeFlags } from "typescript-api/sync";

import { isStringLiteralLike, memberName } from "@/typed";
import type { Typed } from "@/typed";

import { unseen } from "./file";
import { bare, wordsOfType } from "./names";
import type { Names } from "./names";
import { keyText } from "./units";
import { wordsIn } from "./words";

/** A column that a row writes, with its words. `written`: the code has them, not only a type. */
export type Written = { column: string; to: string[]; written: boolean };

/** The columns a type has: each part of a union, for `...(input.name && { name })`. */
function typed(checker: Typed.Checker, row: Expression): Written[] {
  const type = checker.getTypeAtLocation(row);
  const parts = type.isUnionType() ? type.getTypes() : [type];
  const objects = parts.filter(
    ({ flags }) => (flags & (TypeFlags.Object | TypeFlags.Intersection)) !== 0,
  );
  return objects.flatMap((part) =>
    part.getProperties().map((property) => {
      const words = wordsOfType(checker.getTypeOfSymbol(property));
      return { column: property.name, to: words ?? [unseen], written: false };
    }),
  );
}

/** The columns the code of a row, or of a list of rows, writes. A later one of a name wins. */
export function writtenIn(checker: Typed.Checker, names: Names, row: Expression): Written[] {
  const node = bare(row);
  const made = isIdentifier(node) ? names.madeBy(node) : undefined;
  if (made) return writtenIn(checker, names, made);
  if (isArrayLiteralExpression(node)) {
    return node.elements.flatMap((each) => writtenIn(checker, names, each));
  }
  if (!isObjectLiteralExpression(node)) return typed(checker, node);

  const columns = new Map<string, Written>();
  for (const property of node.properties) {
    for (const each of propertyIn(checker, names, property)) columns.set(each.column, each);
  }
  return [...columns.values()];
}

function propertyIn(
  checker: Typed.Checker,
  names: Names,
  property: ObjectLiteralElementLike,
): Written[] {
  if (isSpreadAssignment(property)) return writtenIn(checker, names, property.expression);
  const column = keyText(memberName(property));
  const value = valueIn(property);
  if (column === undefined || !value) return [];

  const written = wordsIn(names.value(value)) !== undefined;
  return [{ column, to: names.words(value) ?? [unseen], written }];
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
export function defaultsOf(checker: Typed.Checker, table: Expression): Written[] {
  const columns = checker.getTypeAtLocation(table).getProperties();
  return columns.flatMap(({ name, declarations: [declared] }) => {
    const isMade = declared?.kind === SyntaxKind.PropertyAssignment;
    const made = isMade ? declared.resolve() : undefined;
    const word = made && isPropertyAssignment(made) ? defaultOf(made.initializer) : undefined;
    return word === undefined ? [] : [{ column: name, to: [word], written: true }];
  });
}
