import { NodeFlags, SyntaxKind } from "typescript-api/ast";
import type {
  BindingElement,
  Node,
  ObjectBindingPattern,
  Statement,
  VariableDeclaration,
} from "typescript-api/ast";
import {
  isArrowFunction,
  isAwaitExpression,
  isBlock,
  isCallExpression,
  isIdentifier,
  isObjectBindingPattern,
  isObjectLiteralExpression,
  isReturnStatement,
  isShorthandPropertyAssignment,
  isStringLiteral,
  isVariableStatement,
} from "typescript-api/ast/is";

import { walk } from "./tree";
import type { Fn } from "./tree";

/** A bare package import is a library; `~/`, `@/` and relative paths are app code. */
export function library(specifier: string) {
  return !/^(\.|~\/|@\/)/.test(specifier) && specifier !== "@tinkered/core";
}

/** `import("<path>")` with a literal path: that path. Any other node, or a path built at run time: none. */
export function importPath(node: Node) {
  if (!isCallExpression(node) || node.expression.kind !== SyntaxKind.ImportKeyword) {
    return undefined;
  }
  const [path] = node.arguments;
  return path && isStringLiteral(path) ? path.text : undefined;
}

/** An item of the pattern: a name, or `default: name`. No rest, no default value, no pattern inside. */
function itemName({ dotDotDotToken, propertyName, name, initializer }: BindingElement) {
  if (dotDotDotToken || initializer || !name || !isIdentifier(name)) return undefined;
  if (!propertyName) return name.text;
  return propertyName.getText() === "default" ? name.text : undefined;
}

/** The names a pattern binds, when each item is a plain one. */
function patternNames(pattern: ObjectBindingPattern) {
  const names: string[] = [];
  for (const item of pattern.elements) {
    const found = itemName(item);
    if (found === undefined) return undefined;
    names.push(found);
  }
  return names;
}

/** The one `const` a statement declares, when it declares one and nothing else. */
function onlyConst(statement: Statement) {
  if (!isVariableStatement(statement)) return undefined;
  const { flags, declarations } = statement.declarationList;
  const [declaration] = declarations;
  return flags & NodeFlags.Const && declarations.length === 1 ? declaration : undefined;
}

/** The path of `await import("<path>")`, when that is the declared value. */
function awaitedImport(declaration: VariableDeclaration | undefined) {
  const value = declaration?.initializer;
  return value && isAwaitExpression(value) ? importPath(value.expression) : undefined;
}

/** `const { a, default: b } = await import("<path>")`: the path, and the names it binds. */
function taken(statement: Statement) {
  const declaration = onlyConst(statement);
  const path = awaitedImport(declaration);
  const pattern = declaration?.name;
  if (path === undefined || !pattern || !isObjectBindingPattern(pattern)) return undefined;

  const names = patternNames(pattern);
  return names && { path, names };
}

/** `return { a, b }`: the names it returns, when each property is a bare name. */
function returned(statement: Statement) {
  if (!isReturnStatement(statement) || !statement.expression) return undefined;
  if (!isObjectLiteralExpression(statement.expression)) return undefined;

  const names: string[] = [];
  for (const item of statement.expression.properties) {
    if (!isShorthandPropertyAssignment(item)) return undefined;
    names.push(item.name.getText());
  }
  return names;
}

/** Each name taken comes back once, and no other does. */
function sameNames(taken: readonly string[], back: readonly string[]) {
  return (
    back.length === taken.length &&
    new Set(back).size === back.length &&
    back.every((name) => taken.includes(name))
  );
}

/** The statements of a function with a block body: an arrow, a function, or a method. */
function statementsOf(fn: Fn) {
  return fn.body && isBlock(fn.body) ? fn.body.statements : [];
}

/**
 * The path of a lazy module that takes names (ADR 0198 decision 1): an arrow, a function or a
 * method whose body is `const { a, b } = await import("<path>"); return { a, b };`, each name
 * returned once. A bundler keeps only the exports such a pattern names; every other spelling may keep
 * the whole library. `async` is the type checker's to hold: `await` needs it.
 */
export function takenPath(fn: Fn) {
  const statements = statementsOf(fn);
  const [first, second] = statements;
  if (statements.length !== 2 || !first || !second) return undefined;

  const pick = taken(first);
  const back = returned(second);
  return pick && back && sameNames(pick.names, back) ? pick.path : undefined;
}

/** The first `import()` of an outside module in a function, at any depth. */
export function outsideImport(fn: Fn) {
  let found: Node | undefined;
  walk(fn, (node) => {
    const path = importPath(node);
    if (!found && path !== undefined && library(path)) found = node;
  });
  return found;
}

/** The path of a factory that is the whole `import()`: `() => import("./schemas")` (ADR 0107). */
export function wholePath(fn: Fn) {
  return isArrowFunction(fn) && !isBlock(fn.body) ? importPath(fn.body) : undefined;
}
