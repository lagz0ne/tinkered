import { SyntaxKind } from "typescript-api/ast";
import type {
  BindingName,
  CallExpression,
  Expression,
  Identifier,
  ObjectLiteralElementLike,
  PropertyName,
} from "typescript-api/ast";
import {
  isCallExpression,
  isElementAccessExpression,
  isIdentifier,
  isObjectLiteralExpression,
  isPropertyAccessExpression,
  isPropertyAssignment,
  isShorthandPropertyAssignment,
  isStringLiteral,
  isVariableDeclaration,
} from "typescript-api/ast/is";
import { SymbolFlags } from "typescript-api/sync";
import type { Symbol as TsSymbol } from "typescript-api/sync";

import { coreImports, labelOf } from "@/exits";
import { isStringLiteralLike, memberName } from "@/typed";
import type { Typed } from "@/typed";

/**
 * A unit a dep names: the Core function that made it, its label, and the part it reads. `bare`
 * is a dep named by itself, with no edge: a bare cell gives `run` its value, not a controller.
 * `faults` are those a call of an rpc contract's member can end with.
 */
export type Unit = {
  made: string;
  label: string;
  call: CallExpression;
  read?: string;
  bare?: true;
  faults?: string[];
};

/**
 * The `const` a name stands for, through an import. TS 7's process stops on `getAliasedSymbol`
 * of a symbol that is no alias, so the flag goes first. Only a variable's handle is resolved.
 */
function declarationOf(checker: Typed.Checker, symbol: TsSymbol | undefined) {
  if (!symbol) return undefined;
  const own = symbol.flags & SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
  const handle = own.valueDeclaration;
  const declaration =
    handle?.kind === SyntaxKind.VariableDeclaration ? checker.nodeOf(handle) : undefined;
  return declaration && isVariableDeclaration(declaration) ? declaration : undefined;
}

/** The Core function a call names, by Core's own name for it: `data`, `operation`. */
export function coreName({ expression }: CallExpression) {
  if (!isIdentifier(expression)) return undefined;
  const { text } = expression;
  const item = coreImports(expression.getSourceFile()).find(({ name }) => name.text === text);
  const name = item && (item.propertyName ?? item.name).text;
  return name === undefined ? undefined : unitMaker(name);
}

/** `keyedData` makes a data cell and `keyedResource` a resource, as `data` and `resource` do. */
export function unitMaker(name: string) {
  if (name === "keyedData") return "data";
  if (name === "keyedResource") return "resource";
  return name;
}

/** The call a name holds, when it is a `const` made by a call. */
export function callAt(checker: Typed.Checker, symbol: TsSymbol | undefined) {
  const call = declarationOf(checker, symbol)?.initializer;
  return call && isCallExpression(call) ? call : undefined;
}

/** The label an options argument writes, when it is an object literal. */
export function labelIn(options: Expression | undefined) {
  return options && isObjectLiteralExpression(options) ? labelOf(options) : undefined;
}

/** The unit a name holds, when it is a `const` made by a Core call with a literal label. */
export function unitAt(checker: Typed.Checker, symbol: TsSymbol | undefined): Unit | undefined {
  const call = callAt(checker, symbol);
  return call && unitIn(call);
}

/** The unit a Core call makes, when its label is written as a string. */
export function unitIn(call: CallExpression): Unit | undefined {
  const [options] = call.arguments;
  const label = labelIn(options);
  const made = coreName(call);
  return label && made ? { made, label, call } : undefined;
}

/** What a tag holds: the `T` of the `Tag.Handle<T>` its call makes, which `def` carries. */
export function heldOf(checker: Typed.Checker, call: CallExpression) {
  const def = checker.getTypeAtLocation(call).getProperty("def");
  return def && checker.getNonNullableType(checker.getTypeOfSymbolAtLocation(def, call));
}

/** A member read by a key written in the code: `user.list` or `user["users.me"]`. */
export function memberOf(value: Expression) {
  if (isPropertyAccessExpression(value)) return { on: value.expression, key: value.name.text };
  if (!isElementAccessExpression(value)) return undefined;
  const key = value.argumentExpression;
  return isStringLiteralLike(key) ? { on: value.expression, key: key.text } : undefined;
}

/** The property of an object literal under this key: a name or a string. */
export function propertyAt(object: Expression | undefined, key: string) {
  if (!object || !isObjectLiteralExpression(object)) return undefined;
  return object.properties.find((property) => keyText(memberName(property)) === key);
}

/** The call a capsule's export is: a `const` it names, or a call written in place. */
export function exportCall(checker: Typed.Checker, exported: ObjectLiteralElementLike | undefined) {
  if (exported && isShorthandPropertyAssignment(exported)) {
    return callAt(checker, checker.getShorthandAssignmentValueSymbol(exported));
  }
  if (!exported || !isPropertyAssignment(exported)) return undefined;
  const value = exported.initializer;
  if (isCallExpression(value)) return value;
  return isIdentifier(value) ? callAt(checker, checker.getSymbolAtLocation(value)) : undefined;
}

/**
 * The call that makes the capsule a name holds: its own, or for one with its config filled, as in
 * `const store = ledgers({ dir })`, the call that makes `ledgers`. Both export the same units.
 */
function capsuleAt(checker: Typed.Checker, on: Identifier) {
  const call = callAt(checker, checker.getSymbolAtLocation(on));
  if (!call || coreName(call) || !isIdentifier(call.expression)) return call;
  return callAt(checker, checker.getSymbolAtLocation(call.expression));
}

/** A capsule's export under `key`: the call it is, and the capsule's label when it is written. */
export function exportOf(checker: Typed.Checker, on: Identifier, key: string) {
  const capsule = capsuleAt(checker, on);
  if (!capsule || coreName(capsule) !== "capsule") return undefined;

  const [options] = capsule.arguments;
  const exports = propertyAt(options, "exports");
  const value = exports && isPropertyAssignment(exports) ? exports.initializer : undefined;
  const call = exportCall(checker, propertyAt(value, key));
  return call && { call, capsule: labelIn(options) };
}

/**
 * The call a resource dep's value is made by: a `const` it names, the keyed resource a call reads
 * (`row({ id })`), or a capsule's export (`db.pool`).
 */
export function resourceCall(checker: Typed.Checker, value: Expression) {
  const unit = isCallExpression(value) ? value.expression : value;
  if (isIdentifier(unit)) return callAt(checker, checker.getSymbolAtLocation(unit));
  const member = memberOf(unit);
  return member && isIdentifier(member.on)
    ? exportOf(checker, member.on, member.key)?.call
    : undefined;
}

/** A binding's key as text: a name or a string. Any other key the graph cannot read. */
export function keyText(key: PropertyName | BindingName | undefined) {
  return key && (isIdentifier(key) || isStringLiteral(key)) ? key.text : undefined;
}
