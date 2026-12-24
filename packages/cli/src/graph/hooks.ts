import { SyntaxKind } from "typescript-api/ast";
import type {
  BindingElement,
  CallExpression,
  Expression,
  Identifier,
  Node,
  ObjectLiteralExpression,
} from "typescript-api/ast";
import {
  isBindingElement,
  isCallExpression,
  isIdentifier,
  isObjectLiteralExpression,
  isPropertyAccessExpression,
  isPropertyAssignment,
  isShorthandPropertyAssignment,
} from "typescript-api/ast/is";
import type { Symbol as TsSymbol } from "typescript-api/sync";

import { isCoreSymbol } from "@/core-code";
import type { Exits } from "@/exits";
import type { Graph } from "@/graph";
import { memberName } from "@/typed";
import type { Typed } from "@/typed";

import { capsulesIn } from "./capsules";
import { touchesOf } from "./deps";
import { listed, sorted, unseen } from "./file";
import { calledOn, functionOf } from "./reader";
import { unitOf } from "./unit-of";
import { coreName, keyText, propertyAt } from "./units";
import type { Unit } from "./units";
import { isResource } from "./uses";

/** What a hook line says: each a set of facts, in the order the line prints them (#72). */
type HookFacts = Record<"reads" | "writes" | "runs" | "wraps" | "uses", Set<string>>;

/** The members of a hook's event or a scope handle that touch a unit, by Core's own names. */
const runMembers = ["run", "settle"];

const loadMembers = ["load", "controller"];

/** The property a destructured name takes: `run` in `start({ next, run })`. */
function boundProperty(checker: Typed.Checker, declaration: BindingElement) {
  const key = keyText(declaration.propertyName ?? declaration.name);
  return key === undefined
    ? undefined
    : checker.getTypeAtLocation(declaration.parent).getProperty(key);
}

/** The symbol a name stands for: in `{ run }`, the `run` it holds, not the new key. */
function symbolOf(checker: Typed.Checker, name: Node) {
  const { parent } = name;
  return isShorthandPropertyAssignment(parent)
    ? checker.getShorthandAssignmentValueSymbol(parent)
    : checker.getSymbolAtLocation(name);
}

/** The property a name is: itself, or for a destructured name the property it takes. */
function propertyOf(checker: Typed.Checker, symbol: TsSymbol | undefined) {
  const handle = symbol?.valueDeclaration;
  const declaration =
    handle?.kind === SyntaxKind.BindingElement ? checker.nodeOf(handle) : undefined;
  return declaration && isBindingElement(declaration)
    ? boundProperty(checker, declaration)
    : symbol;
}

/**
 * The member of Core's API a name is: `event.run`, a `run` taken from the event (also as
 * `{ run }`), or `scope.run` on a handle a callback gets. Any other name is none.
 */
function coreMember(checker: Typed.Checker, node: Expression) {
  const at = isPropertyAccessExpression(node) ? node.name : node;
  const symbol = propertyOf(checker, symbolOf(checker, at));

  return isCoreSymbol(symbol) ? symbol?.name : undefined;
}

/** The op a run names, or `?` when the graph cannot name it: an op a hook got as a value. */
function opFact(checker: Typed.Checker, value: Expression | undefined) {
  const unit = value && unitOf(checker, value);
  return unit?.made === "operation" ? unit.label : unseen;
}

/**
 * The fact a load gives. A resource is a use, as in an op's `depends`: `load(shore)` uses
 * `tide.shore`. A cell's controller gives the call made on it at once:
 * `load(seen, kept).update(…)` writes `tap.seen.update`. Any other use may read or write it.
 */
function loadFacts(checker: Typed.Checker, call: CallExpression, facts: HookFacts) {
  const [first] = call.arguments;
  if (!first) return mayTouchCells(facts);

  const unit = unitOf(checker, first);
  const use = useIn(checker, first, unit);
  if (use) return void facts.uses.add(use);

  const touch = cellTouch(call, unit);
  if (touch) facts[touch.set].add(touch.fact);
  else mayTouchCells(facts);
}

/** A load the graph cannot follow may read or write any cell. */
function mayTouchCells(facts: HookFacts) {
  facts.reads.add(unseen);
  facts.writes.add(unseen);
}

/** The resource a load builds: its label, `?` for one the graph cannot name, or none. */
function useIn(checker: Typed.Checker, value: Expression, unit: Unit | undefined) {
  if (unit?.made === "resource") return unit.label;
  return !unit && isResource(checker, checker.getTypeAtLocation(value)) ? unseen : undefined;
}

/** The read or write a call made at once on a loaded cell gives: `.update(…)`, `.get()`. */
function cellTouch(call: CallExpression, unit: Unit | undefined) {
  const kind = calledOn(call);
  const touch = unit && kind !== undefined ? touchesOf(unit).get(kind) : undefined;
  const set = touch?.set;
  return touch && (set === "reads" || set === "writes") ? { set, fact: touch.fact } : undefined;
}

/**
 * The op `isEventFor(event, unit)` asks about (ADR 0187): `?` when the graph cannot name the
 * unit. A cell, a resource or a tag is no op, so it adds nothing.
 */
function wrapsFact(checker: Typed.Checker, value: Expression | undefined, facts: HookFacts) {
  const unit = value && unitOf(checker, value);
  if (unit?.made === "operation") facts.wraps.add(unit.label);
  else if (!unit) facts.wraps.add(unseen);
}

/** The facts one call of a Core member adds to a hook line. */
function memberFacts(checker: Typed.Checker, call: CallExpression, facts: HookFacts) {
  const [first, second] = call.arguments;
  if (coreName(call) === "isEventFor") return wrapsFact(checker, second, facts);

  const member = coreMember(checker, call.expression);
  if (member && runMembers.includes(member)) facts.runs.add(opFact(checker, first));
  else if (member && loadMembers.includes(member)) loadFacts(checker, call, facts);
}

/** A Core member handed on as a value, not called: it may run or load any unit. */
function handedOn(checker: Typed.Checker, name: Identifier, facts: HookFacts) {
  if (!isValueUse(name)) return;

  const member = coreMember(checker, name) ?? "";
  if (runMembers.includes(member)) facts.runs.add(unseen);
  if (loadMembers.includes(member)) mayTouchCells(facts);
}

/** A name used as a value: not a call's callee, a destructure, or a member's name. */
function isValueUse(name: Identifier) {
  const { parent } = name;
  if (isCallExpression(parent) && parent.expression === name) return false;
  return !isBindingElement(parent) && !isPropertyAccessExpression(parent);
}

/** What one hook's code touches, a callback's code too: each call of a Core member. */
function hookFacts(checker: Typed.Checker, node: Node): HookFacts {
  const facts: HookFacts = {
    reads: new Set(),
    writes: new Set(),
    runs: new Set(),
    wraps: new Set(),
    uses: new Set(),
  };
  const visit = (child: Node) => {
    if (isCallExpression(child)) memberFacts(checker, child, facts);
    if (isIdentifier(child)) handedOn(checker, child, facts);
    child.forEachChild(visit);
  };
  visit(node);
  return facts;
}

/** The hooks a capsule call writes in place: `hooks: { start(…) {…} }`, each by its name. */
function hooksOf(options: ObjectLiteralExpression) {
  const property = propertyAt(options, "hooks");
  const hooks = property && isPropertyAssignment(property) ? property.initializer : undefined;
  if (!hooks || !isObjectLiteralExpression(hooks)) return [];
  return hooks.properties.flatMap((hook) => {
    const name = keyText(memberName(hook));
    const fn = functionOf(hook);
    return name && fn ? [{ name, fn }] : [];
  });
}

/**
 * The hook lines of one file (#72): a line for each capsule hook whose code touches a unit,
 * as a view line does for a view. A hook that touches none, or a `hooks` object written
 * elsewhere, gives no line.
 */
export function hookRowsIn(checker: Typed.Checker, { path, source }: Exits.File): Graph.Row[] {
  return capsulesIn(source).flatMap(({ label, options }) =>
    hooksOf(options).flatMap(({ name, fn }) => {
      const facts = hookFacts(checker, fn);
      if (Object.values(facts).every(({ size }) => size === 0)) return [];

      const line = source.getLineAndCharacterOfPosition(fn.getStart()).line + 1;
      const parts = Object.entries(facts).map(([name, set]) => listed(name, sorted(set)));
      return [{ path, line, label: `hook ${label}#${name}`, parts }];
    }),
  );
}
