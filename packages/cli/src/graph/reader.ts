import type {
  BindingElement,
  BindingName,
  Expression,
  Identifier,
  Node,
  ObjectLiteralElementLike,
  ParameterDeclaration,
  VariableDeclaration,
} from "typescript-api/ast";
import {
  isArrowFunction,
  isBindingElement,
  isCallExpression,
  isConditionalExpression,
  isFunctionExpression,
  isIdentifier,
  isMethodDeclaration,
  isObjectBindingPattern,
  isParenthesizedExpression,
  isPropertyAccessExpression,
  isPropertyAssignment,
  isShorthandPropertyAssignment,
  isTypeNode,
  isVariableDeclaration,
} from "typescript-api/ast/is";
import type { Symbol as TsSymbol } from "typescript-api/sync";

import type { Exits } from "@/exits";
import type { Typed } from "@/typed";
import { treeOf } from "@/weight";
import type { Weight } from "@/weight";

import { allSets, depsOf, runKinds } from "./deps";
import type { Dep, Hide } from "./deps";
import { sorted, unseen } from "./file";
import { keyText } from "./units";

/**
 * What a `run` touches: each fact is a label, then a kind (`issues.list.set`). `faults` are
 * those its calls of a contract member can end with.
 */
type Facts = Record<Hide, Set<string>> & { faults: Set<string> };

/** `name` is the value a `const { … } = name` takes apart. */
function destructured(name: Identifier): name is Identifier & { parent: VariableDeclaration } {
  const { parent } = name;
  return isVariableDeclaration(parent) && parent.initializer === name;
}

/** Call `see` on every name in the node's code, a callback's body too. A type runs nothing. */
function eachName(node: Node, see: (name: Identifier) => void) {
  const visit = (child: Node) => {
    if (isTypeNode(child)) return;
    if (isIdentifier(child)) see(child);
    child.forEachChild(visit);
  };
  visit(node);
}

/**
 * What a use of `node` is a use of: `(chrome ? chromium : firefox).run(…)` calls `run` on each
 * branch, so a branch stands for the whole choice.
 */
function chosenFrom(node: Expression): Expression {
  const { parent } = node;
  if (isParenthesizedExpression(parent)) return chosenFrom(parent);
  const branch = isConditionalExpression(parent) && parent.condition !== node;
  return branch ? chosenFrom(parent) : node;
}

/** The method a call names on `node`: `list.set(…)` gives `set`. */
export function calledOn(node: Expression) {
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
    const from = chosenFrom(node);
    const kind = calledOn(from) ?? runHandedOn(from);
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

  /**
   * The call of an op at a use of its dep: `list.run(…)`, or `flip.run` handed on. For a branch
   * of a choice it is the branch: the one call runs one op of the choice.
   */
  private site(node: Expression, fact: string) {
    if (chosenFrom(node) !== node) return void this.sites.set(node, fact);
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
export function functionOf(run: ObjectLiteralElementLike) {
  if (isMethodDeclaration(run)) return run;
  if (!isPropertyAssignment(run)) return undefined;
  const value = run.initializer;
  return isArrowFunction(value) || isFunctionExpression(value) ? value : undefined;
}

/**
 * What one operation's `run` touches, and its own tree (ADR 0186). A `run` written elsewhere
 * may touch any of its deps, and has no tree the graph can see.
 */
export function factsOf(
  checker: Typed.Checker,
  { run }: Exits.Operation,
  depends: readonly TsSymbol[],
) {
  const fn = functionOf(run);
  const [param] = fn?.parameters ?? [];
  const reader = new Reader(checker, depsOf(checker, depends, param), param);
  if (!fn?.body) return { facts: reader.hideRun(), tree: undefined, sites: reader.sites };

  const facts = reader.read(fn.body);
  return { facts, tree: treeOf(fn.body, reader.sites), sites: reader.sites };
}

/** The faults of a line: a call the graph cannot see may be a call of a contract member. */
export function faultsIn({ calls, faults }: Facts) {
  return sorted(calls.has(unseen) ? [...faults, unseen] : faults);
}
