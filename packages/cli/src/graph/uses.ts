import type { CallExpression, Declaration, ObjectLiteralExpression } from "typescript-api/ast";
import { isPropertyAssignment, isShorthandPropertyAssignment } from "typescript-api/ast/is";
import type { APIRequestGenerator, Checker, Symbol as TsSymbol, Type } from "typescript-api/sync";

import type { Exits } from "@/exits";
import type { Typed } from "@/typed";

import { unseen } from "./file";
import { bareOf, unitOf } from "./unit-of";
import { callAt, coreName, heldOf, labelIn, resourceCall, unitAt } from "./units";
import type { Unit } from "./units";

/** The unit a dep's declaration names: `list: issues.controller`, or `{ inTeam }`. */
export function depUnit(checker: Typed.Checker, declaration: Declaration | undefined) {
  if (declaration && isShorthandPropertyAssignment(declaration)) {
    return bareOf(unitAt(checker, checker.getShorthandAssignmentValueSymbol(declaration)));
  }
  return declaration && isPropertyAssignment(declaration)
    ? unitOf(checker, declaration.initializer)
    : undefined;
}

/** The label of the resource a dep's declaration names, when the label is written. */
function resourceLabel(checker: Typed.Checker, declaration: Declaration | undefined) {
  let call: CallExpression | undefined;
  if (declaration && isShorthandPropertyAssignment(declaration)) {
    call = callAt(checker, checker.getShorthandAssignmentValueSymbol(declaration));
  } else if (declaration && isPropertyAssignment(declaration)) {
    call = resourceCall(checker, declaration.initializer);
  }
  if (!call || coreName(call) !== "resource") return undefined;
  const [options] = call.arguments;
  return labelIn(options);
}

/** A keyed resource read: what a keyed resource's call makes (ADR 0150). */
function isBuilt(checker: Typed.Checker, type: Type) {
  const kind = type.getProperty("kind");
  const value = kind && checker.getTypeOfSymbol(kind);
  return value?.isStringLiteralType() === true && value.value === "built";
}

/** The keys a resource handle has, beside its label (`Resource.Handle`). */
const handleKeys = ["factory", "target", "depends"];

/** A resource, by its type: a handle has all its keys; a keyed one is a read, or makes one. */
export function isResource(checker: Typed.Checker, type: Type | undefined) {
  if (!type) return false;
  if (handleKeys.every((key) => type.getProperty(key)) || isBuilt(checker, type)) return true;
  return type.getCallSignatures().some((call) => isBuilt(checker, call.getReturnType()));
}

/** Each dep an operation's `depends` names, by key: written in place, in a `const`, or spread. */
export function* dependsOf(
  checker: Checker,
  { options }: Pick<Exits.Operation, "options">,
): APIRequestGenerator<readonly TsSymbol[]> {
  const type = yield* checker.getTypeAtLocation.gen(options);
  const depends = yield* type.getProperty.gen("depends");
  if (!depends) return [];

  const units = yield* checker.getTypeOfSymbolAtLocation.gen(depends, options);
  return yield* units.getProperties.gen();
}

/** The type that says if a dep is a resource: a tag's by what it holds; a cell or an op has none. */
function valueType(
  checker: Typed.Checker,
  unit: Unit | undefined,
  key: TsSymbol,
  options: ObjectLiteralExpression,
) {
  if (unit?.made === "data" || unit?.made === "operation") return undefined;
  return unit?.made === "tag"
    ? heldOf(checker, unit.call)
    : checker.getTypeOfSymbolAtLocation(key, options);
}

/**
 * What one dep adds to `uses{}`: the label of the resource it names, or of the capsule whose
 * start value it is, or `?` for a resource the graph cannot name (by its type, or by what its
 * tag holds). A cell, an operation, or any other dep adds nothing.
 */
function useOf(checker: Typed.Checker, key: TsSymbol, options: ObjectLiteralExpression) {
  const declaration = checker.nodeOf(key.valueDeclaration);
  const label = resourceLabel(checker, declaration);
  if (label) return [label];

  const unit = depUnit(checker, declaration);
  if (unit?.made === "capsule" && unit.bare) return [unit.label];
  return isResource(checker, valueType(checker, unit, key, options)) ? [unseen] : [];
}

/** The resources an operation's `depends` names: a fact from `depends` alone, not from `run`. */
export function usesOf(
  checker: Typed.Checker,
  { options }: Exits.Operation,
  depends: readonly TsSymbol[],
) {
  return new Set(depends.flatMap((key) => useOf(checker, key, options)));
}
