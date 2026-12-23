import type { ObjectLiteralExpression, ParameterDeclaration } from "typescript-api/ast";
import type { Symbol as TsSymbol, Type } from "typescript-api/sync";

import type { Typed } from "@/typed";

import { unseen } from "./file";
import { shippedAt } from "./unit-of";
import { heldOf } from "./units";
import type { Unit } from "./units";
import { dependsOf, depUnit } from "./uses";

/** A set of facts: where a call adds its fact, or where a use the graph cannot follow hides. */
export type Hide = "reads" | "writes" | "calls";

const writeKinds = ["set", "setMany", "update", "delete"];

const readKinds = ["get", "of", "where"];

/** The call kinds that run an operation a dep names. */
export const runKinds = ["run", "settle"];

/**
 * What one call on a dep adds: `list.set(…)` adds `issues.list.set` to `writes`. A call of a
 * contract member adds its `faults` too.
 */
type Touch = { set: Hide; fact: string; faults: string[] };

/**
 * A dep as `run` sees it: what each call the graph knows on it adds, and the sets a use the
 * graph cannot follow may hide facts in. `named` is false for a dep whose unit the graph cannot
 * name: it may hold anything. `value` is the read a bare cell makes on each run. `hidden` is the
 * fact a use the graph cannot follow adds in place of `?`: an op slot can only run its ops.
 */
export type Dep = {
  touches: Map<string, Touch>;
  hides: Hide[];
  named: boolean;
  value?: string;
  hidden?: string;
};

export const allSets: Hide[] = ["reads", "writes", "calls"];

/** What a call of an operation adds: the operation, and the faults it can end with. */
const operationTouches = (label: string, faults: string[]) =>
  new Map(runKinds.map((kind): [string, Touch] => [kind, { set: "calls", fact: label, faults }]));

/** What each call the graph knows on an operation or a cell adds. */
export function touchesOf({ made, label, read, faults = [] }: Unit) {
  if (made === "operation") return operationTouches(label, faults);

  const touches = new Map<string, Touch>();
  const add = (kinds: string[], set: Hide, fact: (kind: string) => string) => {
    for (const kind of kinds) touches.set(kind, { set, fact: fact(kind), faults });
  };
  if (read) add(["get"], "reads", () => `${label}.${read}`);
  else {
    add(readKinds, "reads", (kind) => `${label}.${kind}`);
    add(writeKinds, "writes", (kind) => `${label}.${kind}`);
  }
  return touches;
}

/**
 * The sets a dep the graph cannot name may hide facts in, by its type in `run`: `settle` runs an
 * operation, `set` writes a cell, `get` reads one.
 */
function hidesOf(type: Type | undefined): Hide[] {
  if (type?.getProperty("settle")) return ["calls"];
  if (type?.getProperty("set")) return ["reads", "writes"];
  return type?.getProperty("get") ? ["reads"] : [];
}

/** The type a dep has in `run`: a controller, a reader, or a value. */
function slotOf(checker: Typed.Checker, param: ParameterDeclaration | undefined, key: string) {
  const slot = param && checker.getTypeAtLocation(param).getProperty(key);
  return slot && checker.getTypeOfSymbolAtLocation(slot, slot.valueDeclaration?.resolve() ?? param);
}

/**
 * The sets a tag may hide facts in, by what it holds (ADR 0151), through any edge: a cell may be
 * read and written, an operation run, a view or a read read. A plain value or a resource holds
 * no fact the graph reads: a resource's own code is not read.
 */
function heldHides(held: Type | undefined): Hide[] {
  if (held?.getProperty("mode")) return ["reads", "writes"];
  if (held?.getProperty("run")) return ["calls"];
  return held?.getProperty("kind") ? ["reads"] : [];
}

/** The mark of a call of the op an op slot holds: the slot's tag, by its label (#69). */
export const slotMark = "slot:";

/**
 * A tag that holds an op is an op slot (ADR 0151). A call of it is `slot:<tag label>`: the
 * graph names the slot, never a guess at the op a scope fills it with. That op may end with
 * any fault, so `faults` has `?`. A use the graph cannot follow, such as a loop over a list
 * slot (`tag.all`), still runs only the slot's ops: it names the slot too (#71).
 */
function slotDep(unit: Unit): Dep {
  const label = `${slotMark}${unit.label}`;
  const slot = { made: "operation", label, call: unit.call };
  return { ...namedDep({ ...slot, faults: [unseen] }), hidden: label };
}

/** A dep whose unit the graph cannot name: it hides in `hides`. */
const unnamed = (hides: Hide[]): Dep => ({ touches: new Map(), hides, named: false });

/** A dep on an operation or a cell: a bare cell gives `run` its value, read on each run. */
function namedDep(unit: Unit): Dep {
  if (unit.bare && unit.made === "data") {
    return { touches: new Map(), hides: [], named: true, value: `${unit.label}.get` };
  }

  const touches = touchesOf(unit);
  const sets = [...touches.values()].map(({ set }) => set);
  return { touches, hides: allSets.filter((set) => sets.includes(set)), named: true };
}

/** A tag's dep hides by what the tag holds. A tag that holds an op is a slot. */
function tagDep(checker: Typed.Checker, unit: Unit) {
  const hides = heldHides(heldOf(checker, unit.call));
  return hides.includes("calls") ? slotDep(unit) : unnamed(hides);
}

/**
 * A dep with no unit in the app's code: what it may hide is read by its type in `run`. An
 * operation a package ships has types only: it is named by its place, and may end with any fault.
 */
function unnamedDep(checker: Typed.Checker, key: TsSymbol, param?: ParameterDeclaration): Dep {
  const hides = hidesOf(slotOf(checker, param, key.name));
  const shipped = hides.includes("calls")
    ? shippedAt(checker, key.valueDeclaration?.resolve())
    : undefined;
  if (!shipped) return unnamed(hides);
  return { touches: operationTouches(shipped, [unseen]), hides, named: true };
}

/**
 * A dep, from the declaration that names its unit. A tag hides by what it holds, through any
 * edge. A resource or a whole capsule hides nothing, whatever keys its value has: `uses{}` names
 * it, and its own code is not read. Any other dep but an operation or a cell is read by its type in `run`: a dep
 * the graph cannot name may be anything.
 */
function depOf(checker: Typed.Checker, key: TsSymbol, param?: ParameterDeclaration): Dep {
  const unit = depUnit(checker, key.valueDeclaration?.resolve());
  switch (unit?.made) {
    case "tag":
      return tagDep(checker, unit);
    case "resource":
    case "capsule":
      return { ...unnamed([]), named: true };
    case "operation":
    case "data":
      return namedDep(unit);
    default:
      return unnamedDep(checker, key, param);
  }
}

/**
 * Each dep of an operation by its key, from the type of its `depends`. A dep written in place,
 * in a `const`, or spread from one is a property of that type, and its declaration names its
 * unit. `param` is `run`'s first parameter: its type says what each dep is.
 */
export function depsOf(
  checker: Typed.Checker,
  options: ObjectLiteralExpression,
  param: ParameterDeclaration | undefined,
) {
  const deps = new Map<string, Dep>();
  for (const key of dependsOf(checker, options)) deps.set(key.name, depOf(checker, key, param));
  return deps;
}
