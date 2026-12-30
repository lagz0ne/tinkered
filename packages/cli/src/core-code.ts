import type { Expression, Node } from "typescript-api/ast";
import { NodeFlags, SyntaxKind } from "typescript-api/ast";
import {
  isIdentifier,
  isPropertyAccessExpression,
  isShorthandPropertyAssignment,
  isVariableDeclaration,
} from "typescript-api/ast/is";
import { SymbolFlags } from "typescript-api/sync";
import type { Symbol as TsSymbol } from "typescript-api/sync";

import type { Typed } from "./typed";

/** A declaration Core's own code makes: its source, or its built types in `dist`. */
export const isCoreFile = (path: string) =>
  /[/\\](@tinkered[/\\]core|packages[/\\]core)[/\\]/.test(path);

/**
 * A symbol Core declares. A declaration is a handle that names its file, so no file is read
 * to tell.
 */
export const isCoreSymbol = (symbol: TsSymbol | undefined) =>
  symbol?.declarations.some(({ path }) => isCoreFile(path)) === true;

/**
 * The symbol a name stands for, through an import: in `{ hits }` that of the value, not of the
 * property. TS 7's process stops on `getAliasedSymbol` of a symbol that is no alias, so the flag
 * goes first.
 */
export function ownSymbol(checker: Typed.Checker, node: Node) {
  const symbol = isShorthandPropertyAssignment(node.parent)
    ? checker.getShorthandAssignmentValueSymbol(node.parent)
    : checker.getSymbolAtLocation(node);
  return symbol && symbol.flags & SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
}

/** Core's own name for what an expression names: `watch` in `rows.watch`, `resource`. */
export function coreName(checker: Typed.Checker, node: Expression) {
  const symbol = ownSymbol(checker, isPropertyAccessExpression(node) ? node.name : node);
  const name = isCoreSymbol(symbol) ? symbol?.name : undefined;
  if (name === "keyedData") return "data";
  if (name === "keyedResource") return "resource";
  return name;
}

/** A handle's declaration when it is a `const`. A handle of any other kind is not resolved. */
function constOf(checker: Typed.Checker, handle: TsSymbol["valueDeclaration"]) {
  const declaration =
    handle?.kind === SyntaxKind.VariableDeclaration ? checker.nodeOf(handle) : undefined;
  const constant =
    declaration && isVariableDeclaration(declaration) && declaration.parent.flags & NodeFlags.Const;
  return constant ? declaration : undefined;
}

/** The value a name holds, when the name is a `const`: its initializer, through an import. */
export function valueOf(checker: Typed.Checker, node: Expression) {
  if (!isIdentifier(node)) return node;
  return constOf(checker, ownSymbol(checker, node)?.valueDeclaration)?.initializer ?? node;
}
