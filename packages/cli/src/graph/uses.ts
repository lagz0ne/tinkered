import type { CallExpression, Declaration, ObjectLiteralExpression } from "typescript-api/ast";
import { isPropertyAssignment, isShorthandPropertyAssignment } from "typescript-api/ast/is";
import type { Symbol as TsSymbol, Type } from "typescript-api/sync";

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

/** A dep on a cell, an operation, or a whole capsule: no resource, whatever keys its type has. */
function isOtherUnit(unit: Unit | undefined) {
  if (unit?.made === "capsule") return unit.bare === true;
  return unit?.made === "data" || unit?.made === "operation";
}

/** Each dep an operation's `depends` names, by key: written in place, in a `const`, or spread. */
export function dependsOf(checker: Typed.Checker, options: ObjectLiteralExpression) {
  const depends = checker.getTypeAtLocation(options).getProperty("depends");
  return depends ? checker.getTypeOfSymbolAtLocation(depends, options).getProperties() : [];
}

/**
 * What one dep adds to `uses{}`: the label of the resource it names, or `?` for a resource the
 * graph cannot name (by its type, or by what its tag holds). A cell, an operation, a whole
 * capsule, or any other dep adds nothing.
 */
function useOf(checker: Typed.Checker, key: TsSymbol, options: ObjectLiteralExpression) {
  const declaration = key.valueDeclaration?.resolve();
  const label = resourceLabel(checker, declaration);
  if (label) return [label];

  const unit = depUnit(checker, declaration);
  if (isOtherUnit(unit)) return [];
  const type =
    unit?.made === "tag"
      ? heldOf(checker, unit.call)
      : checker.getTypeOfSymbolAtLocation(key, options);
  return isResource(checker, type) ? [unseen] : [];
}

/** The resources an operation's `depends` names: a fact from `depends` alone, not from `run`. */
export function usesOf(checker: Typed.Checker, { options }: Exits.Operation) {
  return new Set(dependsOf(checker, options).flatMap((key) => useOf(checker, key, options)));
}
