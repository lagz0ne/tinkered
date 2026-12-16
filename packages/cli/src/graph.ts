import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { SyntaxKind } from "typescript-api/ast";
import type {
  BindingElement,
  BindingName,
  CallExpression,
  Declaration,
  Expression,
  Identifier,
  Node,
  ObjectLiteralElementLike,
  ObjectLiteralExpression,
  ParameterDeclaration,
  PropertyName,
  SourceFile,
  VariableDeclaration,
} from "typescript-api/ast";
import {
  isArrayLiteralExpression,
  isArrowFunction,
  isAsExpression,
  isBindingElement,
  isCallExpression,
  isClassDeclaration,
  isElementAccessExpression,
  isExportAssignment,
  isFunctionDeclaration,
  isFunctionExpression,
  isIdentifier,
  isMethodDeclaration,
  isObjectBindingPattern,
  isObjectLiteralExpression,
  isParenthesizedExpression,
  isPropertyAccessExpression,
  isPropertyAssignment,
  isSatisfiesExpression,
  isShorthandPropertyAssignment,
  isSpreadAssignment,
  isSpreadElement,
  isStringLiteral,
  isVariableDeclaration,
  isVariableStatement,
} from "typescript-api/ast/is";
import { SymbolFlags } from "typescript-api/sync";
import type { Symbol as TsSymbol, Type } from "typescript-api/sync";

import { isCoreSymbol } from "./core-code";
import { coreImports, importsOf, labelOf, readOperations } from "./exits";
import type { Exits } from "./exits";
import { marksIn } from "./marks";
import { findModuleState } from "./module-state";
import { outsideCounts } from "./outside";
import { findSpreads } from "./spread";
import type { Tools } from "./tools";
import { isStringLiteralLike, memberName } from "./typed";
import type { Typed } from "./typed";
import { findWatches } from "./watch";
import { copiesOf, Scales, treeOf, treeText } from "./weight";
import type { Weight } from "./weight";

export declare namespace Graph {
  /**
   * One line of the graph file, where it is in the code: its name, then its parts. A view's
   * name is two words: `view src/home.tsx#SignIn`; a hook's too: `hook tap#run`.
   */
  type Row = { path: string; line: number; label: string; parts: string[] };
  /**
   * One line of the graph: an operation, where it is, and its facts. `parts` are `exits{…}`,
   * `faults{…}`, `reads{…}`, `writes{…}`, `calls{…}` and `uses{…}`, in that order. A
   * fact is never a judgement: the reader of the line judges it (ADR 0161, amended). `writes`,
   * `calls` and `uses` are those facts, sorted, for the graph rules (ADR 0167, amended).
   * `faults` are the faults its calls of a contract member can end with, sorted. `end` is the
   * last line of its `operation(…)` call.
   */
  type Line = Row & {
    end: number;
    exits: string[];
    faults: string[];
    writes: string[];
    calls: string[];
    uses: string[];
  };
  /**
   * The app's graph: a line per operation, then a line per view, then a line per capsule, then a
   * line per capsule hook. A view line's `parts` are `reads{…}` and `runs{…}`; a capsule line's
   * are `exports{…}`, `governs{…}`, `config{…}` and `hooks{…}` (ADR 0187); a hook line's are
   * `reads{…}`, `writes{…}`, `runs{…}`, `wraps{…}` and `uses{…}` (#72). No graph rule reads a
   * view, a capsule or a hook line.
   * `marks` are the mark lines (ADR 0178): a line per fact of a marker on a unit, with no parts
   * of its own, since the whole line is its name.
   * `found` are the findings read with the same types: `tinker/loose-watch` (#83) and
   * `tinker/unit-spread` (#91), and `tinker/module-state` (#88).
   * `copies` are the copy lines (ADR 0186): a subtree of op trees in two places or more. The
   * whole line is its name.
   * `outside` are the lines that end the graph: one per top-level folder with code outside
   * `src/`, `cmds/` and `tinker/` (ADR 0186). They show with no other line too: an app with all
   * its code in `lib/` needs a `tinker.graph`. A finding on one points at `tinker.graph`.
   */
  type Of = {
    ops: Line[];
    views: Row[];
    capsules: Row[];
    hooks: Row[];
    marks: Row[];
    copies: Row[];
    outside: Row[];
    found: Tools.Found[];
  };
}

/** The app's committed graph, at its root (ADR 0161). */
export const graphFile = "tinker.graph";

/**
 * The line shape `graphText` writes. A change to the shape raises it (as npm's
 * `lockfileVersion`), so a file an older CLI wrote is one finding, not one per line (#68).
 */
export const graphFormat = 4;

/** The first line of `tinker.graph`. A file with none is format 1: before the line, 0.34.12. */
const formatLine = `# ${graphFile} ${graphFormat}`;

/**
 * A unit a dep names: the Core function that made it, its label, and the part it reads. `bare`
 * is a dep named by itself, with no edge: a bare cell gives `run` its value, not a controller.
 * `faults` are those a call of an rpc contract's member can end with.
 */
type Unit = {
  made: string;
  label: string;
  call: CallExpression;
  read?: string;
  bare?: true;
  faults?: string[];
};

/** A set of facts: where a call adds its fact, or where a use the graph cannot follow hides. */
type Hide = "reads" | "writes" | "calls";

/**
 * What a `run` touches: each fact is a label, then a kind (`issues.list.set`). `faults` are
 * those its calls of a contract member can end with.
 */
type Facts = Record<Hide, Set<string>> & { faults: Set<string> };

const writeKinds = ["set", "update", "delete"];

const readKinds = ["get", "of", "where"];

/** A dep that reads one part of a keyed cell: `issues.where({ teamId })`. */
const partKinds = ["of", "where"];

/** The call kinds that run an operation a dep names. */
const runKinds = ["run", "settle"];

/**
 * The `const` a name stands for, through an import. TS 7's process stops on `getAliasedSymbol`
 * of a symbol that is no alias, so the flag goes first. Only a variable's handle is resolved.
 */
function declarationOf(checker: Typed.Checker, symbol: TsSymbol | undefined) {
  if (!symbol) return undefined;
  const own = symbol.flags & SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
  const handle = own.valueDeclaration;
  const declaration =
    handle?.kind === SyntaxKind.VariableDeclaration ? handle.resolve() : undefined;
  return declaration && isVariableDeclaration(declaration) ? declaration : undefined;
}

/** The Core function a call names, by Core's own name for it: `data`, `operation`. */
function coreName({ expression }: CallExpression) {
  const local = expression.getText();
  const item = coreImports(expression.getSourceFile()).find(({ name }) => name.text === local);
  return item && (item.propertyName ?? item.name).text;
}

/** The call a name holds, when it is a `const` made by a call. */
function callAt(checker: Typed.Checker, symbol: TsSymbol | undefined) {
  const call = declarationOf(checker, symbol)?.initializer;
  return call && isCallExpression(call) ? call : undefined;
}

/** The label an options argument writes, when it is an object literal. */
function labelIn(options: Expression | undefined) {
  return options && isObjectLiteralExpression(options) ? labelOf(options) : undefined;
}

/** The unit a name holds, when it is a `const` made by a Core call with a literal label. */
function unitAt(checker: Typed.Checker, symbol: TsSymbol | undefined): Unit | undefined {
  const call = callAt(checker, symbol);
  return call && unitIn(call);
}

/** The unit a Core call makes, when its label is written as a string. */
function unitIn(call: CallExpression): Unit | undefined {
  const [options] = call.arguments;
  const label = labelIn(options);
  const made = coreName(call);
  return label && made ? { made, label, call } : undefined;
}

/** What a tag holds: the `T` of the `Tag.Handle<T>` its call makes, which `def` carries. */
function heldOf(checker: Typed.Checker, call: CallExpression) {
  const def = checker.getTypeAtLocation(call).getProperty("def");
  return def && checker.getNonNullableType(checker.getTypeOfSymbolAtLocation(def, call));
}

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
function cellAt(checker: Typed.Checker, property: ObjectLiteralElementLike | undefined) {
  if (property && isShorthandPropertyAssignment(property)) {
    return unitAt(checker, checker.getShorthandAssignmentValueSymbol(property));
  }
  const named = property && isPropertyAssignment(property) ? property.initializer : undefined;
  return named && isIdentifier(named)
    ? unitAt(checker, checker.getSymbolAtLocation(named))
    : undefined;
}

const bareOf = (unit: Unit | undefined): Unit | undefined => unit && { ...unit, bare: true };

/** A member read by a key written in the code: `user.list` or `user["users.me"]`. */
function memberOf(value: Expression) {
  if (isPropertyAccessExpression(value)) return { on: value.expression, key: value.name.text };
  if (!isElementAccessExpression(value)) return undefined;
  const key = value.argumentExpression;
  return isStringLiteralLike(key) ? { on: value.expression, key: key.text } : undefined;
}

/** The property of an object literal under this key: a name or a string. */
function propertyAt(object: Expression | undefined, key: string) {
  if (!object || !isObjectLiteralExpression(object)) return undefined;
  return object.properties.find((property) => keyText(memberName(property)) === key);
}

/** The call a capsule's export is: a `const` it names, or a call written in place. */
function exportCall(checker: Typed.Checker, exported: ObjectLiteralElementLike | undefined) {
  if (exported && isShorthandPropertyAssignment(exported)) {
    return callAt(checker, checker.getShorthandAssignmentValueSymbol(exported));
  }
  if (!exported || !isPropertyAssignment(exported)) return undefined;
  const value = exported.initializer;
  if (isCallExpression(value)) return value;
  return isIdentifier(value) ? callAt(checker, checker.getSymbolAtLocation(value)) : undefined;
}

/** A capsule's export under `key`: the call it is, and the capsule's label when it is written. */
function exportOf(checker: Typed.Checker, on: Identifier, key: string) {
  const capsule = callAt(checker, checker.getSymbolAtLocation(on));
  if (!capsule || coreName(capsule) !== "capsule") return undefined;

  const [options] = capsule.arguments;
  const exports = propertyAt(options, "exports");
  const value = exports && isPropertyAssignment(exports) ? exports.initializer : undefined;
  const call = exportCall(checker, propertyAt(value, key));
  return call && { call, capsule: labelIn(options) };
}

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
function unitOf(checker: Typed.Checker, value: Expression): Unit | undefined {
  if (isIdentifier(value)) return bareOf(unitAt(checker, checker.getSymbolAtLocation(value)));
  if (isCallExpression(value)) return partOf(checker, value);

  const member = contractMember(checker, value) ?? boardMember(checker, value);
  if (member) return member;
  const exported = exportedUnit(checker, value);
  if (exported) return bareOf(exported);
  return isPropertyAccessExpression(value) ? edgeOf(checker, value.expression) : undefined;
}

/** The unit a dep's declaration names: `list: issues.controller`, or `{ inTeam }`. */
function depUnit(checker: Typed.Checker, declaration: Declaration | undefined) {
  if (declaration && isShorthandPropertyAssignment(declaration)) {
    return bareOf(unitAt(checker, checker.getShorthandAssignmentValueSymbol(declaration)));
  }
  return declaration && isPropertyAssignment(declaration)
    ? unitOf(checker, declaration.initializer)
    : undefined;
}

/**
 * The call a resource dep's value is made by: a `const` it names, the keyed resource a call reads
 * (`row({ id })`), or a capsule's export (`db.pool`).
 */
function resourceCall(checker: Typed.Checker, value: Expression) {
  const unit = isCallExpression(value) ? value.expression : value;
  if (isIdentifier(unit)) return callAt(checker, checker.getSymbolAtLocation(unit));
  const member = memberOf(unit);
  return member && isIdentifier(member.on)
    ? exportOf(checker, member.on, member.key)?.call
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
function isResource(checker: Typed.Checker, type: Type | undefined) {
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
function dependsOf(checker: Typed.Checker, options: ObjectLiteralExpression) {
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
function usesOf(checker: Typed.Checker, { options }: Exits.Operation) {
  return new Set(dependsOf(checker, options).flatMap((key) => useOf(checker, key, options)));
}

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
type Dep = {
  touches: Map<string, Touch>;
  hides: Hide[];
  named: boolean;
  value?: string;
  hidden?: string;
};

const allSets: Hide[] = ["reads", "writes", "calls"];

/** The mark of a fact the graph could not see: never a guess at the fact. */
export const unseen = "?";

/** What each call the graph knows on an operation or a cell adds. */
function touchesOf({ made, label, read, faults = [] }: Unit) {
  const touches = new Map<string, Touch>();
  const add = (kinds: string[], set: Hide, fact: (kind: string) => string) => {
    for (const kind of kinds) touches.set(kind, { set, fact: fact(kind), faults });
  };
  if (made === "operation") add(runKinds, "calls", () => label);
  else if (read) add(["get"], "reads", () => `${label}.${read}`);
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
 * A dep, from the declaration that names its unit. A tag hides by what it holds, through any
 * edge. Any other dep but an operation or a cell is read by its type in `run`: a dep the graph
 * cannot name may be anything.
 */
function depOf(checker: Typed.Checker, key: TsSymbol, param?: ParameterDeclaration): Dep {
  const unit = depUnit(checker, key.valueDeclaration?.resolve());
  if (unit?.made === "tag") return tagDep(checker, unit);
  const named = unit?.made === "operation" || unit?.made === "data";
  return named ? namedDep(unit) : unnamed(hidesOf(slotOf(checker, param, key.name)));
}

/**
 * Each dep of an operation by its key, from the type of its `depends`. A dep written in place,
 * in a `const`, or spread from one is a property of that type, and its declaration names its
 * unit. `param` is `run`'s first parameter: its type says what each dep is.
 */
function depsOf(
  checker: Typed.Checker,
  options: ObjectLiteralExpression,
  param: ParameterDeclaration | undefined,
) {
  const deps = new Map<string, Dep>();
  for (const key of dependsOf(checker, options)) deps.set(key.name, depOf(checker, key, param));
  return deps;
}

/** A binding's key as text: a name or a string. Any other key the graph cannot read. */
function keyText(key: PropertyName | BindingName | undefined) {
  return key && (isIdentifier(key) || isStringLiteral(key)) ? key.text : undefined;
}

/** `name` is the value a `const { … } = name` takes apart. */
function destructured(name: Identifier): name is Identifier & { parent: VariableDeclaration } {
  const { parent } = name;
  return isVariableDeclaration(parent) && parent.initializer === name;
}

/** Call `see` on every name in the node's code, a callback's body too. */
function eachName(node: Node, see: (name: Identifier) => void) {
  const visit = (child: Node) => {
    if (isIdentifier(child)) see(child);
    child.forEachChild(visit);
  };
  visit(node);
}

/** The method a call names on `node`: `list.set(…)` gives `set`. */
function calledOn(node: Expression) {
  const { parent } = node;
  if (!isPropertyAccessExpression(parent) || parent.expression !== node) return undefined;
  return isCallExpression(parent.parent) && parent.parent.expression === parent
    ? parent.name.text
    : undefined;
}

/**
 * A dep's `run` or `settle` handed on as a value: `startViewTransition(flip.run)`. Whoever
 * calls it runs that op, so it is a call (#80).
 */
function runHandedOn(node: Expression) {
  const { parent } = node;
  if (!isPropertyAccessExpression(parent) || parent.expression !== node) return undefined;
  return runKinds.includes(parent.name.text) ? parent.name.text : undefined;
}

/**
 * Reads the code of one `run`: every use of its deps, through the checker's symbols. A dep is
 * bound by the first parameter, or by `const { a, b: c } = deps` in the body. A use the graph
 * cannot follow (passed on, assigned, spread, a method it does not know) adds `?` to each set
 * the dep may hide facts in.
 */
class Reader {
  facts: Facts = { reads: new Set(), writes: new Set(), calls: new Set(), faults: new Set() };
  /** Each place `run` calls an op: the call, or the `run` it hands on (ADR 0186). */
  sites: Weight.Sites = new Map();

  private checker: Typed.Checker;
  private deps: Map<string, Dep>;
  private bound = new Map<TsSymbol, Dep>();
  private whole: TsSymbol | undefined;

  constructor(checker: Typed.Checker, deps: Map<string, Dep>, param?: ParameterDeclaration) {
    this.checker = checker;
    this.deps = deps;
    for (const { value } of deps.values()) if (value) this.facts.reads.add(value);
    if (param && isIdentifier(param.name)) this.whole = checker.getSymbolAtLocation(param.name);
    else if (param) this.bind(param.name);
  }

  /** Every dep could hide facts: `run` handed them all on. */
  private hideAll() {
    for (const dep of this.deps.values()) this.hide(dep);
  }

  /**
   * A `run` passed by name: no code to read. A dep the graph names hides by its unit; one it
   * cannot name may hide anything, so every set gets `?`.
   */
  hideRun() {
    this.hideAll();
    if (![...this.deps.values()].every(({ named }) => named)) {
      for (const set of allSets) this.facts[set].add(unseen);
    }
    return this.facts;
  }

  private hide({ hides, hidden }: Dep) {
    for (const set of hides) this.facts[set].add(hidden ?? unseen);
    if (hidden) this.facts.faults.add(unseen);
  }

  /** Bind each name a destructure of the deps gives. */
  private bind(name: BindingName) {
    if (!isObjectBindingPattern(name)) return this.hideAll();
    for (const element of name.elements) this.bindElement(element);
  }

  /**
   * A rest takes every dep, and the graph cannot read a computed key: both hide every dep. A
   * nested pattern takes its dep apart.
   */
  private bindElement({ dotDotDotToken, propertyName, name }: BindingElement) {
    const key = keyText(propertyName ?? name);
    if (dotDotDotToken || key === undefined) return this.hideAll();
    const dep = this.deps.get(key);
    if (!dep) return;

    const symbol = name && isIdentifier(name) ? this.checker.getSymbolAtLocation(name) : undefined;
    if (symbol) this.bound.set(symbol, dep);
    else this.hide(dep);
  }

  private useDep(node: Expression, dep: Dep | undefined) {
    if (!dep) return;
    const kind = calledOn(node) ?? runHandedOn(node);
    const touch = kind === undefined ? undefined : dep.touches.get(kind);
    if (!touch) return this.hideAt(node, dep, kind);

    if (touch.set === "calls") this.site(node, touch.fact);
    this.facts[touch.set].add(touch.fact);
    for (const fault of touch.faults) this.facts.faults.add(fault);
  }

  /**
   * A use of a dep the graph cannot follow. A call of `run` or `settle` on a dep that may hide a
   * call is a call site still: the fact `calls{}` gets for it.
   */
  private hideAt(node: Expression, dep: Dep, kind: string | undefined) {
    if (kind !== undefined && runKinds.includes(kind) && dep.hides.includes("calls")) {
      this.site(node, dep.hidden ?? unseen);
    }
    this.hide(dep);
  }

  /** The call of an op at a use of its dep: `list.run(…)`, or `flip.run` handed on. */
  private site(node: Expression, fact: string) {
    const member = node.parent;
    const call = isCallExpression(member.parent) ? member.parent : member;
    this.sites.set(call, fact);
  }

  /** A use of the deps param: a member, a destructure (bound first), or a hand-off. */
  private useWhole(name: Identifier) {
    const { parent } = name;
    if (isPropertyAccessExpression(parent) && parent.expression === name) {
      return this.useDep(parent, this.deps.get(parent.name.text));
    }
    if (!destructured(name)) this.hideAll();
  }

  private isWhole(name: Identifier) {
    const symbol = this.checker.getSymbolAtLocation(name);
    return symbol !== undefined && symbol === this.whole;
  }

  private use(name: Identifier) {
    const { parent } = name;
    if (isBindingElement(parent)) return;
    const symbol = isShorthandPropertyAssignment(parent)
      ? this.checker.getShorthandAssignmentValueSymbol(parent)
      : this.checker.getSymbolAtLocation(name);

    if (!symbol) return;
    if (symbol === this.whole) return this.useWhole(name);
    this.useDep(name, this.bound.get(symbol));
  }

  /**
   * Every use in the node's code, a callback's body too. Each destructure of the deps binds
   * first, so a use the code reads before it (in a callback) still counts.
   */
  read(node: Node) {
    eachName(node, (name) => {
      if (destructured(name) && this.isWhole(name)) this.bind(name.parent.name);
    });
    eachName(node, (name) => this.use(name));
    return this.facts;
  }
}

/** The function an operation's `run` is, when it is written in place. */
function functionOf(run: ObjectLiteralElementLike) {
  if (isMethodDeclaration(run)) return run;
  if (!isPropertyAssignment(run)) return undefined;
  const value = run.initializer;
  return isArrowFunction(value) || isFunctionExpression(value) ? value : undefined;
}

/**
 * What one operation's `run` touches, and its own tree (ADR 0186). A `run` written elsewhere
 * may touch any of its deps, and has no tree the graph can see.
 */
function factsOf(checker: Typed.Checker, { options, run }: Exits.Operation) {
  const fn = functionOf(run);
  const [param] = fn?.parameters ?? [];
  const reader = new Reader(checker, depsOf(checker, options, param), param);
  if (!fn?.body) return { facts: reader.hideRun(), tree: undefined };

  const facts = reader.read(fn.body);
  return { facts, tree: treeOf(fn.body, reader.sites) };
}

const sorted = (items: Iterable<string>) => [...items].sort();

/** The faults of a line: a call the graph cannot see may be a call of a contract member. */
function faultsIn({ calls, faults }: Facts) {
  return sorted(calls.has(unseen) ? [...faults, unseen] : faults);
}

/** A part of a line: its name, then its items, already sorted. */
const listed = (name: string, items: readonly string[]) => `${name}{${items.join(",")}}`;

/**
 * A React hook a view line reads: the part it adds to, the Core function that makes the unit its
 * first argument names, and the call on that unit whose fact it gives. A grouped hook also takes
 * a tuple of units as its first argument.
 */
type Hook = { part: "reads" | "runs"; made: string; kind: string; grouped: boolean };

/** The hooks of `@tinkered/react` a view line reads, by their own names. */
const viewHooks = new Map<string, Hook>([
  ["useData", { part: "reads", made: "data", kind: "get", grouped: true }],
  ["useRun", { part: "runs", made: "operation", kind: "run", grouped: false }],
]);

/** Each hook a file imports from `@tinkered/react`, by the symbol of its name in the file. */
function hooksIn(checker: Typed.Checker, source: SourceFile) {
  const hooks = new Map<TsSymbol, Hook>();
  for (const { propertyName, name } of importsOf(source, "@tinkered/react")) {
    const hook = viewHooks.get((propertyName ?? name).text);
    const symbol = checker.getSymbolAtLocation(name);
    if (hook && symbol) hooks.set(symbol, hook);
  }
  return hooks;
}

/**
 * Each top-level declaration of a file, by its name: a function, a class, each `const`, or a
 * default export. A default export with no name is `default`.
 */
function declarationsIn(source: SourceFile) {
  return source.statements.flatMap((statement): { name: string; node: Node }[] => {
    if (isFunctionDeclaration(statement) || isClassDeclaration(statement)) {
      return [{ name: statement.name?.text ?? "default", node: statement }];
    }
    if (isExportAssignment(statement)) return [{ name: "default", node: statement }];
    if (!isVariableStatement(statement)) return [];
    return statement.declarationList.declarations.flatMap((node) =>
      isIdentifier(node.name) ? [{ name: node.name.text, node }] : [],
    );
  });
}

/** The fact one unit gives a hook: the read a `get` makes on it, or the op it runs; else `?`. */
function unitFact(checker: Typed.Checker, { made, kind }: Hook, value: Expression) {
  const unit = isSpreadElement(value) ? undefined : unitOf(checker, value);
  const fact = unit?.made === made ? touchesOf(unit).get(kind)?.fact : undefined;
  return fact ?? unseen;
}

/**
 * The facts one hook call gives, from the unit its first argument names. A grouped hook's tuple
 * written in place gives one fact per item, also under `as const`, `satisfies` or parentheses; a
 * spread item gives `?`. A tuple held in a name is one argument the graph cannot name, so it
 * gives `?`.
 */
function viewCallFacts(checker: Typed.Checker, hook: Hook, call: CallExpression) {
  const [first] = call.arguments;
  if (!first) return [unseen];
  const tuple = hook.grouped ? bare(first) : first;
  if (!isArrayLiteralExpression(tuple)) return [unitFact(checker, hook, first)];
  return tuple.elements.map((item) => unitFact(checker, hook, item));
}

/** A tuple under `as const`, `satisfies` or parentheses is still written in place. */
function bare(node: Expression): Expression {
  const wrapped =
    isAsExpression(node) || isSatisfiesExpression(node) || isParenthesizedExpression(node);
  return wrapped ? bare(node.expression) : node;
}

/** The React hook a call names, by its symbol: `read(…)` is `useData` when it is an alias. */
function hookAt(checker: Typed.Checker, hooks: Map<TsSymbol, Hook>, call: CallExpression) {
  if (!isIdentifier(call.expression)) return undefined;
  const symbol = checker.getSymbolAtLocation(call.expression);
  return symbol && hooks.get(symbol);
}

/** The facts of one view: what each call of a React hook in its code adds, a callback's too. */
function viewFacts(checker: Typed.Checker, hooks: Map<TsSymbol, Hook>, node: Node) {
  const facts = { reads: new Set<string>(), runs: new Set<string>() };
  const see = (call: CallExpression) => {
    const hook = hookAt(checker, hooks, call);
    if (hook) for (const fact of viewCallFacts(checker, hook, call)) facts[hook.part].add(fact);
  };
  const visit = (child: Node) => {
    if (isCallExpression(child)) see(child);
    child.forEachChild(visit);
  };
  visit(node);
  return facts;
}

/**
 * The view lines of one file: a line for each top-level declaration whose code calls `useData`
 * or `useRun` from `@tinkered/react`. The hooks are found by their import, so an alias counts
 * and a local function of the same name does not.
 */
function viewsIn(checker: Typed.Checker, { path, source }: Exits.File): Graph.Row[] {
  const hooks = hooksIn(checker, source);
  if (!hooks.size) return [];

  return declarationsIn(source).flatMap(({ name, node }) => {
    const { reads, runs } = viewFacts(checker, hooks, node);
    if (!reads.size && !runs.size) return [];
    const line = source.getLineAndCharacterOfPosition(node.getStart()).line + 1;
    const parts = [listed("reads", sorted(reads)), listed("runs", sorted(runs))];
    return [{ path, line, label: `view ${path}#${name}`, parts }];
  });
}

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
  const declaration = handle?.kind === SyntaxKind.BindingElement ? handle.resolve() : undefined;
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

/** Each `capsule(…)` call of a file, with a label written as a string and its options. */
function capsulesIn(source: SourceFile) {
  const found: { label: string; options: ObjectLiteralExpression }[] = [];
  const visit = (node: Node) => {
    if (isCallExpression(node) && coreName(node) === "capsule") {
      const [options] = node.arguments;
      const label = labelIn(options);
      if (label && options && isObjectLiteralExpression(options)) found.push({ label, options });
    }
    node.forEachChild(visit);
  };
  visit(source);
  return found;
}

/**
 * The hook lines of one file (#72): a line for each capsule hook whose code touches a unit,
 * as a view line does for a view. A hook that touches none, or a `hooks` object written
 * elsewhere, gives no line.
 */
function hookRowsIn(checker: Typed.Checker, { path, source }: Exits.File): Graph.Row[] {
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

/**
 * Each key of a record written in place, with its property. A record not written in place, a
 * spread or a key the graph cannot read gives `?`: the graph never guesses a key.
 */
function entriesOf(record: Expression | undefined) {
  if (!record || !isObjectLiteralExpression(record)) return [{ key: unseen }];
  return record.properties.map((property) => {
    const key = keyText(memberName(property));
    return key === undefined ? { key: unseen } : { key, property };
  });
}

/**
 * The property the options hold under `key`: the last one written, as in JS. A spread after it,
 * or any spread when no key is written, may write the key: that is `?`, never a guess.
 */
function writtenAt(options: ObjectLiteralExpression, key: string) {
  for (const property of [...options.properties].reverse()) {
    if (isSpreadAssignment(property)) return unseen;
    if (keyText(memberName(property)) === key) return property;
  }
  return undefined;
}

/** The keys of a capsule's `exports`, `govern`, `config` or `hooks`: none when it has none. */
function recordOf(options: ObjectLiteralExpression, name: string) {
  const property = writtenAt(options, name);
  if (property === unseen) return [{ key: unseen }];
  if (!property) return [];
  return entriesOf(isPropertyAssignment(property) ? property.initializer : undefined);
}

const keysOf = (options: ObjectLiteralExpression, name: string) =>
  sorted(new Set(recordOf(options, name).map(({ key }) => key)));

/**
 * What a capsule's hooks see (ADR 0187): `*` for `governance: true`, else the keys of `govern`.
 * Only the literal counts, as in Core: any other value is `?`.
 */
function governsOf(options: ObjectLiteralExpression) {
  const governance = writtenAt(options, "governance");
  if (governance === unseen) return [unseen];
  if (!governance) return keysOf(options, "govern");

  const all = isPropertyAssignment(governance) ? governance.initializer.kind : undefined;
  if (all === SyntaxKind.TrueKeyword) return ["*"];
  return all === SyntaxKind.FalseKeyword ? keysOf(options, "govern") : [unseen];
}

/** The Core functions whose call makes a capsule: an export of one has lines of its own. */
const factories = ["rpc", "remoteData"];

/**
 * The label of the unit a capsule exports under `key`: an op, a cell, a tag or a resource made
 * by a Core call, or a capsule's export. A capsule an rpc or remoteData call makes is named as its
 * line is: `mail.api`.
 */
function exportedLabel(
  checker: Typed.Checker,
  name: string,
  key: string,
  property: ObjectLiteralElementLike,
) {
  const call = exportCall(checker, property);
  const made = call && coreName(call);
  if (made && factories.includes(made)) return `${name}.${key}`;
  return (call ? unitIn(call) : memberUnit(checker, property))?.label;
}

/** The unit an export written as a member names: `lib.tally`, another capsule's export. */
function memberUnit(checker: Typed.Checker, property: ObjectLiteralElementLike) {
  return isPropertyAssignment(property) ? unitOf(checker, property.initializer) : undefined;
}

/**
 * One item of `exports{}`: `key=label`. A value whose type has a label, a unit the graph cannot
 * name, is `key=?`. Any other value (a component, a plain value) has no unit: the key stands
 * alone.
 */
function exportItem(
  checker: Typed.Checker,
  name: string,
  key: string,
  property: ObjectLiteralElementLike,
) {
  const label = exportedLabel(checker, name, key, property);
  if (label) return `${key}=${label}`;
  return checker.getTypeAtLocation(property).getProperty("label") ? `${key}=${unseen}` : key;
}

/** The config keys Core's `rpc` capsule takes (rpc.ts), in code-unit order. */
const rpcConfig = ["implement", "onError", "onFinish", "onStart", "onSuccess", "remote", "retry"];

/** The label of a capsule `rpc` makes: its `label` written as a string, else Core's `rpc`. */
function rpcLabel(call: CallExpression) {
  const [, options] = call.arguments;
  if (!options) return "rpc";
  if (!isObjectLiteralExpression(options)) return unseen;

  const label = writtenAt(options, "label");
  if (label === unseen) return unseen;
  return label ? (labelOf(options) ?? unseen) : "rpc";
}

/**
 * An rpc capsule's parts, as Core's `rpc` makes it: each contract key is an op, named as the
 * graph names a member (`sea.api/wave.press`); `answer` and `stream` are its own ops. Its run
 * hook sees its own exports, so it governs nothing past them.
 */
function rpcParts(name: string, label: string, keys: string[]) {
  const members = keys.map((key) => (key === unseen ? key : `${key}=${name}/${key}`));
  const served = ["answer", "stream"].map(
    (key) => `${key}=${label === unseen ? unseen : `${label}.${key}`}`,
  );
  return [
    listed("exports", sorted([...members, ...served])),
    listed("governs", []),
    listed("config", rpcConfig),
    listed("hooks", ["run", "start"]),
  ];
}

/** The text of a property written as `key: "text"`; undefined for any other form. */
function textOf(property: ObjectLiteralElementLike) {
  if (!isPropertyAssignment(property)) return undefined;
  return isStringLiteralLike(property.initializer) ? property.initializer.text : undefined;
}

/**
 * The mode of a cell remoteData takes, as its call writes it: `keyed`, `plain` (another mode
 * written as a string, or no mode and no spread), or `?` when the call does not say.
 */
function modeOf({ call }: Unit) {
  const [options] = call.arguments;
  if (!options) return "plain";

  const mode = isObjectLiteralExpression(options) ? writtenAt(options, "mode") : unseen;
  if (!mode) return "plain";
  const text = mode === unseen ? undefined : textOf(mode);
  if (text === undefined) return unseen;
  return text === "keyed" ? "keyed" : "plain";
}

/** The units of a remoteData capsule past its cells: Core's own, labelled `remoteData.<key>`. */
const boardUnits = ["drop", "faults", "invalidate", "states"];

/**
 * The two capsules a remoteData call makes (remote-data.ts): its cells, which govern the cells
 * it takes, and its wire, an rpc labelled `remoteData` with a stream key per cell (and an
 * `.ask` key per keyed cell). A cell the graph cannot read, or whose mode it cannot read, may be
 * keyed: its wire has `?`.
 */
function boardParts(checker: Typed.Checker, name: string, call: CallExpression) {
  const [given] = call.arguments;
  const cells = entriesOf(given).map(({ key, property }) => ({
    key,
    unit: cellAt(checker, property),
  }));

  const shown = new Set(
    cells.map(({ key, unit }) => (key === unseen ? key : `${key}=${unit?.label ?? unseen}`)),
  );
  for (const key of boardUnits) shown.add(`${key}=remoteData.${key}`);

  const wire = cells.flatMap(({ key, unit }) => {
    const mode = unit ? modeOf(unit) : unseen;
    if (mode === unseen) return [key, unseen];
    return mode === "keyed" ? [key, `${key}.ask`] : [key];
  });

  return {
    cells: [
      listed("exports", sorted(shown)),
      listed("governs", sorted(new Set(cells.map(({ key }) => key)))),
      listed("config", ["initial", "load", "read", "refetchInterval", "serve"]),
      listed("hooks", ["session", "start", "write"]),
    ],
    wire: rpcParts(`${name}.wire`, "remoteData", sorted(new Set(wire))),
  };
}

/**
 * The lines of the capsules an export's rpc or remoteData call makes, named by the export's path
 * (`sea.api`), as the graph names a contract member. A remoteData call makes two: its cells, and
 * its wire (`sea.board.wire`).
 */
function madeRows(checker: Typed.Checker, name: string, property: ObjectLiteralElementLike) {
  const call = exportCall(checker, property);
  const made = call && coreName(call);
  if (!call || !made || !factories.includes(made)) return [];
  if (made === "rpc") {
    const [contracts] = call.arguments;
    const keys = entriesOf(contracts).map(({ key }) => key);
    return [{ label: name, parts: rpcParts(name, rpcLabel(call), sorted(new Set(keys))) }];
  }

  const { cells, wire } = boardParts(checker, name, call);
  return [
    { label: name, parts: cells },
    { label: `${name}.wire`, parts: wire },
  ];
}

/**
 * The capsule lines of one file (ADR 0187): a line for each capsule with a label written as a
 * string, then one for each capsule an rpc or remoteData call it exports makes. A line says what
 * the code writes: `exports{key=unit label}`, `governs{…}`, `config{…}` and `hooks{…}`.
 */
function capsuleRowsIn(checker: Typed.Checker, { path, source }: Exits.File): Graph.Row[] {
  const lineOf = (node: Node) => source.getLineAndCharacterOfPosition(node.getStart()).line + 1;
  return capsulesIn(source).flatMap(({ label, options }) => {
    const exports = recordOf(options, "exports");
    const items = exports.map(({ key, property }) =>
      property ? exportItem(checker, label, key, property) : key,
    );
    const parts = [
      listed("exports", sorted(new Set(items))),
      listed("governs", governsOf(options)),
      listed("config", keysOf(options, "config")),
      listed("hooks", keysOf(options, "hooks")),
    ];
    const made = exports.flatMap(({ key, property }) =>
      property
        ? madeRows(checker, `${label}.${key}`, property).map((row) => ({
            path,
            line: lineOf(property),
            label: `capsule ${row.label}`,
            parts: row.parts,
          }))
        : [],
    );
    return [{ path, line: lineOf(options), label: `capsule ${label}`, parts }, ...made];
  });
}

/** A row as the file holds it: its label, then its parts. */
const lineText = ({ label, parts }: Pick<Graph.Row, "label" | "parts">) =>
  [label, ...parts].join(" ");

/**
 * Rows by label. Two rows with one label (two capsules with one written label) go by their
 * whole line, so `--write` gives the same file on every run.
 */
function byLabel(a: Graph.Row, b: Graph.Row) {
  if (a.label === b.label) return lineText(a) < lineText(b) ? -1 : 1;
  return a.label < b.label ? -1 : 1;
}

/**
 * The app's graph, from its code: one line per operation, sorted by label in code-unit order,
 * the same on every machine, then one line per view, per capsule and per hook, each sorted by
 * name. `exits` are the words of ADR 0159.
 */
export function graphOf(typed: Typed.App): Graph.Of {
  const { root } = typed;
  const app = readOperations(typed);
  if (!app) {
    return {
      ops: [],
      views: [],
      capsules: [],
      hooks: [],
      marks: [],
      copies: [],
      outside: [],
      found: [],
    };
  }

  const read = app.operations.map((operation) => opLineOf(app.checker, operation));
  const trees: Weight.Trees = new Map(read.map(({ line, tree }) => [line.label, tree]));
  const scales = new Scales(trees);
  const ops = read.map(({ line }) => weighed(line, trees, scales));
  const views = app.files.flatMap((file) => viewsIn(app.checker, file));
  const capsules = app.files.flatMap((file) => capsuleRowsIn(app.checker, file));
  const hooks = app.files.flatMap((file) => hookRowsIn(app.checker, file));
  const marks = app.files.flatMap((file) => marksIn(app.checker, root, file));
  const found = [
    ...findWatches(app.checker, app.files),
    ...findSpreads(app.checker, app.files),
    ...findModuleState(app.checker, app.files),
  ];
  return {
    ops: ops.sort(byLabel),
    views: views.sort(byLabel),
    capsules: capsules.sort(byLabel),
    hooks: hooks.sort(byLabel),
    marks: marks.sort(byLabel),
    copies: copiesOf(trees).map((label) => ({ path: graphFile, line: 1, label, parts: [] })),
    outside: outsideRowsOf(typed),
    found,
  };
}

/** One op's line, before its weight, and its own tree. */
function opLineOf(checker: Typed.Checker, operation: Exits.Operation) {
  const { facts, tree } = factsOf(checker, operation);
  const { path, line, end, label, exits } = operation;
  const faults = faultsIn(facts);
  const writes = sorted(facts.writes);
  const calls = sorted(facts.calls);
  const uses = sorted(usesOf(checker, operation));

  const parts = [
    listed("exits", sorted(exits)),
    listed("faults", faults),
    listed("reads", sorted(facts.reads)),
    listed("writes", writes),
    listed("calls", calls),
    listed("uses", uses),
  ];
  return { line: { path, line, end, label, exits, faults, parts, writes, calls, uses }, tree };
}

/** The numbers after an op's tree, in the order the line prints them (ADR 0186). */
const sums = ["own", "depth", "reach", "weight"] as const;

/**
 * An op's line with its tree, its own weight, and its facts through its calls (ADR 0186):
 * `tree{…}`, `own{n}`, `depth{n}`, `reach{n}`, `weight{n}`. A `run` the graph cannot see gives
 * `?` for each.
 */
function weighed(line: Graph.Line, trees: Weight.Trees, scales: Scales): Graph.Line {
  const tree = trees.get(line.label);
  const sum = scales.sumOf(line.label);
  const facts = sums.map((name) => `${name}{${sum ? sum[name] : unseen}}`);
  return { ...line, parts: [...line.parts, `tree{${tree ? treeText(tree) : unseen}}`, ...facts] };
}

/**
 * The lines that end the graph: one per top-level folder with code outside the three the graph
 * reads (ADR 0186). No graph rule reads them: they are facts for the reader of the diff.
 */
function outsideRowsOf(app: Typed.App): Graph.Row[] {
  return outsideCounts(app).map(([folder, { files, lines }]) => ({
    path: graphFile,
    line: 1,
    label: `outside ${folder}`,
    parts: [`files{${files}}`, `lines{${lines}}`],
  }));
}

/** The graph as `tinker graph` prints it: one line per row, and an end of line after each. */
export function graphText(rows: Graph.Row[]) {
  return rows.map((row) => `${lineText(row)}\n`).join("");
}

/** The graph as `tinker.graph` holds it: the format line, then the graph. */
export function graphFileText(rows: Graph.Row[]) {
  return `${formatLine}\n${graphText(rows)}`;
}

/** The format a file says on its first line; 1 when it says none. */
function formatOf(text: string) {
  return Number(/^# tinker\.graph (\d+)/.exec(text)?.[1] ?? 1);
}

/**
 * A name of two words: a view's or a hook's, `view` or `hook` then a `<where>#<name>` word; an
 * outside line's, `outside` then a folder; or a capsule line's, `capsule` then its name. An op
 * may be labelled `view`, `hook`, `outside` or `capsule`: its second word is a part, with a `{`.
 */
const twoWords = /^(?:(?:view|hook) [^ ]*#|(?:outside|capsule) [^ {]+ )/;

/**
 * A mark line: `mark`, a unit's label, then a `<where>#<name>` word (ADR 0178). The whole line
 * is its label. An op labelled `mark` has `exits{…}` as its second word.
 */
const markLabel = /^mark [^ {]+ [^ {]*#/;

/**
 * A copy line: `copy`, a tree shape, then ops (ADR 0186). The whole line is its label. An op
 * labelled `copy` has `exits{…}` as its second word.
 */
const copyLabel = /^copy (?!exits\{)/;

/** The words of a line: split at each space outside `{…}`, so `tree{if(a b)}` is one word. */
function wordsOf(line: string) {
  const words = [""];
  let depth = 0;
  for (const char of line) {
    if (char === "{") depth += 1;
    if (char === "}") depth -= 1;
    if (char === " " && depth === 0) words.push("");
    else words[words.length - 1] += char;
  }
  return words;
}

/**
 * Each line of the committed file by its label, and its line number: a view's, a hook's, a
 * capsule's or an outside line's label is its first two words; a mark's or a copy's is the whole line. A line may end in `\r`: a checkout on Windows can give the file those ends.
 */
function linesIn(text: string) {
  const rows = text.split("\n").flatMap((row, index) => {
    const clean = row.trim();
    const whole = markLabel.test(clean) || copyLabel.test(clean);
    const words = whole ? [clean] : wordsOf(clean);
    const label = words.splice(0, twoWords.test(clean) ? 2 : 1).join(" ");
    return label && !label.startsWith("#") ? [{ label, line: index + 1, parts: words }] : [];
  });
  return new Map(apart(rows).map(({ label, line, parts }) => [label, { line, parts }]));
}

/**
 * Each row, but a row whose label shows more than once is labelled by its whole line, with no
 * parts, as a mark or a copy line is. Two capsules may share a written label; the graph cannot
 * see the order of `capsules`, so it cannot give the index Core gives (ADR 0187 As built).
 */
function apart<Row extends { label: string; parts: string[] }>(rows: Row[]) {
  const count = new Map<string, number>();
  for (const { label } of rows) count.set(label, (count.get(label) ?? 0) + 1);

  return rows.map((row) =>
    count.get(row.label) === 1 ? row : { ...row, label: lineText(row), parts: [] },
  );
}

/** A part's name: the word before its `{`, so `faults{}` is `faults`. */
const nameOf = (part: string) => part.split("{")[0];

/**
 * What a code line says that the file's line does not, part by part name (#68): a missing
 * part is one difference, and it does not shift the parts after it.
 */
function changed(code: string[], file: string[]) {
  const said = new Map(file.map((part) => [nameOf(part), part]));
  const differ = code.flatMap((part) => {
    const filed = said.get(nameOf(part)) ?? "nothing";
    said.delete(nameOf(part));
    return part === filed ? [] : [`${part}, ${graphFile} says ${filed}`];
  });
  const extra = [...said].map(([name, part]) => `no ${name}, ${graphFile} says ${part}`);
  return [...differ, ...extra];
}

/**
 * A `tinker/graph` finding for each line where `code`, the graph `graphOf` read, and
 * `tinker.graph` differ (ADR 0161). A code line points at its operation or its view; a line
 * only the file has points at the file. An app with no line needs no file.
 */
export function graphFindings(root: string, code: Graph.Row[]): Tools.Found[] {
  const path = join(root, graphFile);
  const rule = "tinker/graph";
  if (!existsSync(path)) {
    const what = `there is no ${graphFile}: run \`tinker graph --write\` and commit it`;
    return code.length ? [{ path: graphFile, line: 1, rule, what }] : [];
  }

  const text = readFileSync(path, "utf8");
  const format = formatOf(text);
  if (format !== graphFormat) {
    const has = `${graphFile} has format ${format}; this CLI writes format ${graphFormat}`;
    const what = `${has}: run \`tinker graph --write\`, read the diff, and commit it`;
    return [{ path: graphFile, line: 1, rule, what }];
  }

  const file = linesIn(text);
  const found = apart(code).flatMap(({ path, line, label, parts }): Tools.Found[] => {
    const said = file.get(label);
    file.delete(label);
    const diff = said ? changed(parts, said.parts) : [`not in ${graphFile}`];
    return diff.length ? [{ path, line, rule, what: `${label}: ${diff.join("; ")}` }] : [];
  });
  const gone = [...file].map(([label, { line }]) => ({
    path: graphFile,
    line,
    rule,
    what: `${label}: in ${graphFile}, not in the code`,
  }));
  return [...found, ...gone];
}
