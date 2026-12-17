import type {
  CallExpression,
  Expression,
  Identifier,
  Node,
  ObjectLiteralElementLike,
} from "typescript-api/ast";
import {
  isCallExpression,
  isIdentifier,
  isPropertyAccessExpression,
  isPropertyAssignment,
  isShorthandPropertyAssignment,
} from "typescript-api/ast/is";
import type { Type } from "typescript-api/sync";

import type { Typed } from "@/typed";

import { unseen } from "./file";
import { coreName, exportOf, memberOf, propertyAt, resourceCall, unitAt, unitIn } from "./units";
import type { Unit } from "./units";

/** A dep that reads one part of a keyed cell: `issues.where({ teamId })`. */
const partKinds = ["of", "where"];

/** The unit a dep reads a part of: `issues.where({ teamId })`. */
function partOf(checker: Typed.Checker, value: CallExpression) {
  if (!isPropertyAccessExpression(value.expression)) return undefined;
  const read = value.expression.name.text;
  const on = value.expression.expression;
  const unit = unitAt(checker, checker.getSymbolAtLocation(on)) ?? boardMember(checker, on);
  return unit && partKinds.includes(read) ? { ...unit, read } : undefined;
}

/**
 * The cell a remote board's member holds: `todoBoard.todos` or `todo.board.todos` is the cell
 * that `remoteData({ todos })` names (#101). Its name is the cell's label, whichever handle
 * reads it, so a bare board names it too.
 */
function boardMember(checker: Typed.Checker, value: Expression): Unit | undefined {
  const member = memberOf(value);
  const board = member && resourceCall(checker, member.on);
  if (!board || coreName(board) !== "remoteData") return undefined;
  return cellAt(checker, propertyAt(board.arguments[0], member.key));
}

/** The cell a property of an object literal names: `{ todos }` or `{ todos: list }`. */
export function cellAt(checker: Typed.Checker, property: ObjectLiteralElementLike | undefined) {
  if (property && isShorthandPropertyAssignment(property)) {
    return unitAt(checker, checker.getShorthandAssignmentValueSymbol(property));
  }
  const named = property && isPropertyAssignment(property) ? property.initializer : undefined;
  return named && isIdentifier(named)
    ? unitAt(checker, checker.getSymbolAtLocation(named))
    : undefined;
}

export const bareOf = (unit: Unit | undefined): Unit | undefined => unit && { ...unit, bare: true };

/**
 * The unit a capsule exports under a key written in the code: `mail.send` is the op `send`
 * that `mail` exports, as an import of `send` is (#69).
 */
function exportedUnit(checker: Typed.Checker, value: Expression) {
  const member = memberOf(value);
  const found =
    member && isIdentifier(member.on) ? exportOf(checker, member.on, member.key) : undefined;
  return found && unitIn(found.call);
}

/**
 * A capsule's export: its members take the capsule's label and the export's key. Both are
 * read from the capsule's call: its `label` written as a string, its `exports` as an object.
 */
function exportedContract(checker: Typed.Checker, on: Identifier, key: string) {
  const found = exportOf(checker, on, key);
  return found?.capsule ? { call: found.call, name: `${found.capsule}.${key}` } : undefined;
}

/**
 * An rpc contract a capsule exports, and the name its members take: `access.user`. A bare
 * `rpc` const has no name to read: one handle could have two.
 */
function contractOf(checker: Typed.Checker, value: Expression) {
  const member = memberOf(value);
  return member && isIdentifier(member.on)
    ? exportedContract(checker, member.on, member.key)
    : undefined;
}

/** The type of a property of `type`, at `at`. */
function propertyType(checker: Typed.Checker, type: Type | undefined, key: string, at: Node) {
  const property = type?.getProperty(key);
  return property && checker.getTypeOfSymbolAtLocation(property, at);
}

/**
 * The faults a call of an rpc contract's member can end with, from the contract's own type: its
 * `fault.is` guards an `RpcFault`, whose `fault` is Core's `Fault`, a union of words. A type the
 * graph cannot read is `?`.
 */
function faultsOf(checker: Typed.Checker, rpc: CallExpression) {
  const handle = checker.getTypeAtLocation(rpc);
  const is = propertyType(checker, propertyType(checker, handle, "fault", rpc), "is", rpc);
  const [signature] = is ? is.getCallSignatures() : [];
  const guarded = signature && checker.getTypePredicateOfSignature(signature)?.type;

  const fault = propertyType(checker, guarded, "fault", rpc);
  const words = (fault?.isUnionType() ? fault.getTypes() : undefined) ?? [fault];
  return words.map((word) => (word?.isStringLiteralType() ? word.value : unseen));
}

/**
 * The operation an rpc contract's member is: `access.user["users.me"]` is `access.user/users.me`,
 * the capsule path, `/`, then the contract key. A key the contract does not write is not one.
 */
function contractMember(checker: Typed.Checker, value: Expression): Unit | undefined {
  const member = memberOf(value);
  const contract = member && contractOf(checker, member.on);
  if (!contract || coreName(contract.call) !== "rpc") return undefined;

  const [contracts] = contract.call.arguments;
  if (!propertyAt(contracts, member.key)) return undefined;
  return {
    made: "operation",
    label: `${contract.name}/${member.key}`,
    call: contract.call,
    faults: faultsOf(checker, contract.call),
  };
}

/** Where an edge puts its reads and writes: `logins.atScope.controller` is the cell's own. */
const placements = ["atScope", "atNamespace"];

/** The unit an edge is on: a `const`, a cell through its placement, or an rpc contract's member. */
function edgeOf(checker: Typed.Checker, on: Expression) {
  const placed = isPropertyAccessExpression(on) && placements.includes(on.name.text);
  const unit = placed ? on.expression : on;
  if (isIdentifier(unit)) return unitAt(checker, checker.getSymbolAtLocation(unit));
  return contractMember(checker, on) ?? exportedUnit(checker, unit);
}

/**
 * The unit a dep's value names: an operation, an rpc contract's member, an edge of a unit (a
 * cell's `controller`, a tag's `required`), or a part of a cell. `record` keeps only the calls
 * each kind of unit has.
 */
export function unitOf(checker: Typed.Checker, value: Expression): Unit | undefined {
  if (isIdentifier(value)) return bareOf(unitAt(checker, checker.getSymbolAtLocation(value)));
  if (isCallExpression(value)) return partOf(checker, value);

  const member = contractMember(checker, value) ?? boardMember(checker, value);
  if (member) return member;
  const exported = exportedUnit(checker, value);
  if (exported) return bareOf(exported);
  return isPropertyAccessExpression(value) ? edgeOf(checker, value.expression) : undefined;
}
