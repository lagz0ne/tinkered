import { SyntaxKind } from "typescript-api/ast";
import type {
  BinaryExpression,
  BreakOrContinueStatement,
  ConditionalExpression,
  DoStatement,
  Expression,
  ForInStatement,
  ForOfStatement,
  ForStatement,
  FunctionLikeDeclaration,
  IfStatement,
  Node as AstNode,
  SwitchStatement,
  TryStatement,
  WhileStatement,
} from "typescript-api/ast";
import {
  isArrowFunction,
  isAsExpression,
  isBinaryExpression,
  isBreakOrContinueStatement,
  isBreakStatement,
  isCallExpression,
  isCaseClause,
  isConditionalExpression,
  isConstructorDeclaration,
  isDoStatement,
  isForInStatement,
  isForOfStatement,
  isForStatement,
  isFunctionDeclaration,
  isFunctionExpression,
  isGetAccessorDeclaration,
  isIdentifier,
  isIfStatement,
  isMethodDeclaration,
  isNewExpression,
  isNonNullExpression,
  isParenthesizedExpression,
  isPropertyAccessExpression,
  isSatisfiesExpression,
  isSetAccessorDeclaration,
  isSwitchStatement,
  isTryStatement,
} from "typescript-api/ast/is";

import { frozen } from "./plain";

export declare namespace Weight {
  /**
   * One node of an op's tree (ADR 0186): a branch, a callback, or a call of an operation.
   * `points` is its own increment, `nested` says it adds its depth too, and `nests` says its
   * children sit one level deeper (SonarSource Cognitive Complexity, Appendix B). `call` is the
   * label of the op it calls, as `calls{}` names it, or `?`.
   */
  type Node = {
    name: string;
    children: Node[];
    points: number;
    nested: boolean;
    nests: boolean;
    call?: string;
  };
  /**
   * An op's own weight (Sonar's Cognitive Complexity of its own tree: a call adds nothing), and
   * its weight and depth through its calls. `own` is never more than `weight`. `reach` is how
   * many other ops its calls reach, each once.
   */
  type Sum = { own: number; weight: number; depth: number; reach: number };
  /** An op's own tree, by its label: `undefined` when the graph cannot see its `run`. */
  type Trees = Map<string, Node[] | undefined>;
  /** Each call site of an op in a `run`, by its node: the call, or a `run` handed on. */
  type Sites = Map<AstNode, string>;
}

type Node = Weight.Node;
type Sites = Weight.Sites;

/** Sonar's structural increment: one point, its depth, and a level for its children. */
const structural = { points: 1, nested: true, nests: true };

/** Sonar's hybrid increment (`else`, `else if`): one point and a level, but no depth. */
const hybrid = { points: 1, nested: false, nests: true };

/** Sonar's fundamental increment (a logical run, a jump to a label): one point only. */
const fundamental = { points: 1, nested: false, nests: false };

/** A node that only groups or names code: a `case`, a `??` run (Sonar ignores both). */
const plain = { points: 0, nested: false, nests: false };

/** A callback adds a level, not a point (Sonar: a lambda nests). */
const callback = { points: 0, nested: false, nests: true };

/** A call of an operation adds its depth to the weight, not to `own` (ADR 0186). */
const opCall = { points: 0, nested: true, nests: false };

type Shape = Omit<Node, "name" | "children">;

const node = (name: string, children: Node[], shape: Shape): Node => ({
  name,
  children,
  ...shape,
});

/** The nodes of a list of code parts, in code order. */
const nodesOfAll = (parts: readonly (AstNode | undefined)[], sites: Sites) =>
  parts.flatMap((part) => (part ? nodesOf(part, sites) : []));

/** The nodes inside a node's own code: each child's, in code order. */
function childNodes(at: AstNode, sites: Sites) {
  const parts: AstNode[] = [];
  at.forEachChild((child) => {
    parts.push(child);
  });
  return nodesOfAll(parts, sites);
}

/**
 * An `if` and its `else` chain. An `else if` prints as one `else`, as Sonar scores it: the
 * nodes of its condition stand before it, and its body is the `else`'s children.
 */
function ifNodes(at: IfStatement, sites: Sites, chained: boolean): Node[] {
  const head = nodesOf(at.expression, sites);
  const body = nodesOf(at.thenStatement, sites);
  const own = chained ? node("else", body, hybrid) : node("if", body, structural);

  const next = at.elseStatement;
  if (!next) return [...head, own];
  const rest = isIfStatement(next)
    ? ifNodes(next, sites, true)
    : [node("else", nodesOf(next, sites), hybrid)];
  return [...head, own, ...rest];
}

/** A `switch` and all its cases are one increment; each `case` (`default` too) groups code. */
function switchNodes(at: SwitchStatement, sites: Sites) {
  const cases = at.caseBlock.clauses.map((clause) => {
    const test = isCaseClause(clause) ? clause.expression : undefined;
    return node("case", nodesOfAll([test, ...clause.statements], sites), plain);
  });
  return [...nodesOf(at.expression, sites), node("switch", cases, structural)];
}

/** Each kind of loop: `for`, `for in`, `for of`, `do` and `while`. */
type Loop = ForStatement | ForInStatement | ForOfStatement | DoStatement | WhileStatement;

const loopKinds = new Set([
  SyntaxKind.ForStatement,
  SyntaxKind.ForInStatement,
  SyntaxKind.ForOfStatement,
  SyntaxKind.DoStatement,
  SyntaxKind.WhileStatement,
]);

/** Whether a node is a loop. */
function isLoop(at: AstNode): at is Loop {
  return loopKinds.has(at.kind);
}

/** A loop: the nodes of its head stand before it, its body is its children. */
function loopNodes(at: Loop, sites: Sites): Node[] {
  const body = nodesOf(at.statement, sites);

  if (isForStatement(at)) {
    const head = nodesOfAll([at.initializer, at.condition, at.incrementor], sites);
    return [...head, node("for", body, structural)];
  }
  if (isForInStatement(at) || isForOfStatement(at)) {
    return [...nodesOf(at.expression, sites), node("for", body, structural)];
  }
  return whileNodes(at, body, sites);
}

/** A `while`: its test stands before it; a `do`'s test stands after it. */
function whileNodes(at: DoStatement | WhileStatement, body: Node[], sites: Sites): Node[] {
  const loop = node("while", body, structural);
  const test = nodesOf(at.expression, sites);
  return isDoStatement(at) ? [loop, ...test] : [...test, loop];
}

/** A `try`: its blocks stand as they are; only a `catch` breaks the flow. */
function tryNodes(at: TryStatement, sites: Sites) {
  const block = at.catchClause?.block;
  const caught = block ? [node("catch", nodesOf(block, sites), structural)] : [];
  return [...nodesOf(at.tryBlock, sites), ...caught, ...nodesOfAll([at.finallyBlock], sites)];
}

const logicalKinds = new Set([
  SyntaxKind.AmpersandAmpersandToken,
  SyntaxKind.BarBarToken,
  SyntaxKind.QuestionQuestionToken,
]);

/** `a && b`, `a || b` or `a ?? b`. */
function isLogical(at: AstNode): at is BinaryExpression {
  return isBinaryExpression(at) && logicalKinds.has(at.operatorToken.kind);
}

/** The value under its parens. */
function unparen(at: Expression): Expression {
  return isParenthesizedExpression(at) ? unparen(at.expression) : at;
}

/**
 * A logical expression as Sonar reads it: its operands and its operators, in code order. Parens
 * do not end a sequence; a `!` does, since its operand is one value.
 */
function flatLogic(at: Expression, ops: string[], operands: Expression[]) {
  const inner = unparen(at);
  if (!isLogical(inner)) return void operands.push(inner);

  flatLogic(inner.left, ops, operands);
  ops.push(inner.operatorToken.getText());
  flatLogic(inner.right, ops, operands);
}

/**
 * Each sequence of the same logical operator is one node (Sonar's fundamental increment); `??`
 * is shorthand, so its node adds nothing. An operand's nodes are children of the sequence of the
 * operator before it; the first operand's, of the first sequence. A sequence adds no level.
 */
function logicNodes(at: BinaryExpression, sites: Sites) {
  const ops: string[] = [];
  const operands: Expression[] = [];
  flatLogic(at, ops, operands);

  const runs: Node[] = [];
  const runOf = ops.map((op, index) => {
    if (ops[index - 1] !== op) runs.push(node(op, [], op === "??" ? plain : fundamental));
    return runs.length - 1;
  });
  operands.forEach((operand, index) => {
    const run = runs[runOf[Math.max(index - 1, 0)] ?? 0];
    run?.children.push(...nodesOf(operand, sites));
  });
  return runs;
}

/** A function written inside `run`, and anything with a body of its own. */
function isFunction(at: AstNode): at is FunctionLikeDeclaration {
  return (
    isArrowFunction(at) ||
    isFunctionExpression(at) ||
    isFunctionDeclaration(at) ||
    isMethodDeclaration(at) ||
    isGetAccessorDeclaration(at) ||
    isSetAccessorDeclaration(at) ||
    isConstructorDeclaration(at)
  );
}

/** Wrappers that keep a value: parens, casts, and `Object.freeze(v)`, as `tinker/plain` reads it. */
function outerOf(at: AstNode): AstNode {
  const { parent } = at;
  const keeps =
    isParenthesizedExpression(parent) ||
    isAsExpression(parent) ||
    isSatisfiesExpression(parent) ||
    isNonNullExpression(parent) ||
    (frozen(parent) && parent.arguments[0] === at);
  return keeps ? outerOf(parent) : at;
}

/**
 * A callback's name: the method that takes it, with a dot, `.map` in `items.map(…)`; or the
 * function that takes it, `setTimeout`, `Promise` in `new Promise(…)`. So `.catch` is never
 * the `catch` block. One held in a variable, or handed on any other way, is `fn`.
 */
function takerOf(fn: AstNode) {
  const held = outerOf(fn);
  const call = held.parent;
  const taken =
    (isCallExpression(call) || isNewExpression(call)) &&
    call.arguments?.some((argument) => argument === held);
  if (!taken) return "fn";

  const callee = call.expression;
  if (isIdentifier(callee)) return callee.text;
  return isPropertyAccessExpression(callee) ? `.${callee.name.text}` : "fn";
}

/** `break label` or `continue label`: a jump to a label is one point (Sonar). */
function jumpNodes(at: BreakOrContinueStatement): Node[] {
  if (!at.label) return [];
  return [node(isBreakStatement(at) ? "break" : "continue", [], fundamental)];
}

/**
 * `c ? a : b`, printed `?:` so a bare `?` only means a call the graph cannot follow. The nodes of
 * its test stand before it, its arms are its children.
 */
function ternaryNodes(at: ConditionalExpression, sites: Sites) {
  const arms = nodesOfAll([at.whenTrue, at.whenFalse], sites);
  return [...nodesOf(at.condition, sites), node("?:", arms, structural)];
}

/** The nodes of a flow-breaking statement or expression, or none when `at` is no such thing. */
function flowNodes(at: AstNode, sites: Sites): Node[] | undefined {
  if (isIfStatement(at)) return ifNodes(at, sites, false);
  if (isConditionalExpression(at)) return ternaryNodes(at, sites);

  if (isSwitchStatement(at)) return switchNodes(at, sites);
  if (isLoop(at)) return loopNodes(at, sites);
  if (isTryStatement(at)) return tryNodes(at, sites);
  if (isLogical(at)) return logicNodes(at, sites);
  return isBreakOrContinueStatement(at) ? jumpNodes(at) : undefined;
}

/**
 * The nodes of one part of a `run`, in code order: other code is left out. Given the body of
 * `run`, with each call of an op where it is, it is the op's own tree.
 */
function nodesOf(at: AstNode, sites: Sites): Node[] {
  const call = sites.get(at);
  if (call !== undefined) return [node(call, [], { ...opCall, call }), ...childNodes(at, sites)];
  if (isFunction(at)) return [node(takerOf(at), childNodes(at, sites), callback)];
  return flowNodes(at, sites) ?? childNodes(at, sites);
}

/** The tree as the graph line prints it: children in `( )`, siblings split by a space. */
export function treeText(nodes: readonly Node[]): string {
  return nodes
    .map(({ name, children }) => (children.length ? `${name}(${treeText(children)})` : name))
    .join(" ");
}

/** A call of an op in a tree, with the depth of the call. */
type Site = { label: string; level: number };

/**
 * An op's own tree, measured once: its points at depth 0, how many of its nodes add their depth
 * (so at depth `d` it weighs `points + nested * d`), its deepest level, and its calls of ops.
 * `branches` is the part of `points` that no call adds: Sonar's number for the tree.
 */
type Own = { points: number; branches: number; nested: number; depth: number; calls: Site[] };

/** The name of a call the graph cannot follow: it adds its depth where it is, as a branch does. */
const unfollowed = "?";

/** Whether a node calls an op the graph can name. */
function callsOp(at: Node): at is Node & { call: string } {
  return at.call !== undefined && at.call !== unfollowed;
}

/** Adds a node's own increment to an op's measure. */
function addPoints(own: Own, at: Node, level: number) {
  const points = at.points + (at.nested ? level : 0);
  own.points += points;
  if (at.call === undefined) own.branches += points;
  if (at.nested) own.nested += 1;
}

/** Measures a tree at a depth into `own`: each node's points, and each call of an op. */
function measureOwn(nodes: readonly Node[], level: number, own: Own): Own {
  for (const each of nodes) {
    const below = each.nests ? level + 1 : level;
    if (callsOp(each)) own.calls.push({ label: each.call, level });
    else addPoints(own, each, level);
    own.depth = Math.max(own.depth, each.nests ? below : 0);
    measureOwn(each.children, below, own);
  }
  return own;
}

/**
 * Weighs ops through their calls (ADR 0186), like CK's Response For a Class: each op the calls
 * reach counts once. The op's own tree weighs as Sonar weighs it. Each op it reaches adds the
 * depth it is first reached at (its shallowest call), and its own tree at that depth. Each op in
 * a call cycle, this op too, adds 1 (Sonar's recursion point), and the walk does not go round
 * again. A call the graph cannot follow adds its depth at each place. Each op's measure and
 * reach are kept: they hang on the op alone.
 */
export class Scales {
  private trees: Weight.Trees;
  private owns = new Map<string, Own | undefined>();
  private reaches = new Map<string, Map<string, number>>();

  constructor(trees: Weight.Trees) {
    this.trees = trees;
  }

  /**
   * An op's own weight, and its weight, depth and reach through its calls; `undefined` when its
   * `run` is not seen. The own weight is Sonar's for the op's own tree: its branches, and 1 when its
   * calls come back to it. A call adds nothing to it, so it is never more than the weight.
   */
  sumOf(label: string): Weight.Sum | undefined {
    const own = this.ownOf(label);
    if (!own) return undefined;

    const cycled = this.cycled(label);
    const reach = this.reachOf(label);
    const sum = {
      own: own.branches + cycled,
      weight: own.points + cycled,
      depth: own.depth,
      reach: reach.size - cycled,
    };
    for (const [other, level] of reach) {
      if (other === label) sum.weight += level;
      else this.add(sum, other, level);
    }
    return sum;
  }

  /** Adds an op the calls reach, at the depth it is first reached at. */
  private add(sum: Weight.Sum, label: string, level: number) {
    const own = this.ownOf(label);
    sum.weight += level + this.cycled(label) + (own ? own.points + own.nested * level : 0);
    if (own?.depth) sum.depth = Math.max(sum.depth, level + own.depth);
  }

  /** 1 when an op's calls come back to it, else 0. */
  private cycled(label: string) {
    return this.reachOf(label).has(label) ? 1 : 0;
  }

  /** An op's own measure; `undefined` when its `run` is not seen. */
  private ownOf(label: string): Own | undefined {
    if (this.owns.has(label)) return this.owns.get(label);
    const tree = this.trees.get(label);
    const own =
      tree && measureOwn(tree, 0, { points: 0, branches: 0, nested: 0, depth: 0, calls: [] });
    this.owns.set(label, own);
    return own;
  }

  /** Each op an op's calls reach, with the shallowest depth it is reached at. */
  private reachOf(label: string): Map<string, number> {
    const kept = this.reaches.get(label);
    if (kept) return kept;

    const reach = new Map<string, number>();
    const visit = (from: string, offset: number) => {
      for (const site of this.ownOf(from)?.calls ?? []) {
        const level = offset + site.level;
        if ((reach.get(site.label) ?? Infinity) <= level) continue;
        reach.set(site.label, level);
        if (site.label !== label) visit(site.label, level);
      }
    };
    visit(label, 0);
    this.reaches.set(label, reach);
    return reach;
  }
}

/** One place of a subtree: the op that holds it, and the node it starts at. */
type Place = { op: string; at: Node };

/** The size of a subtree, and whether it calls an op the graph can name: a `?` is no op call. */
function measure(at: Node): { size: number; calls: boolean } {
  return at.children
    .map(measure)
    .reduce((sum, child) => ({ size: sum.size + child.size, calls: sum.calls || child.calls }), {
      size: 1,
      calls: callsOp(at),
    });
}

/** Each subtree of each op, by its printed shape, with the node above each node. */
function placesOf(trees: Weight.Trees, above: Map<Node, Node>) {
  const shapes = new Map<string, Place[]>();
  const visit = (op: string, at: Node) => {
    const { size, calls } = measure(at);
    const shape = treeText([at]);
    if (size >= 3 && calls) shapes.set(shape, [...(shapes.get(shape) ?? []), { op, at }]);
    for (const child of at.children) {
      above.set(child, at);
      visit(op, child);
    }
  };
  for (const [op, tree] of trees) for (const at of tree ?? []) visit(op, at);
  return shapes;
}

/** The shapes of the copies with a place that holds this node. */
function holdersOf(at: Node, shapeAt: Map<Node, string>, above: Map<Node, Node>) {
  const shapes = new Set<string>();
  for (let up = above.get(at); up; up = above.get(up)) {
    const shape = shapeAt.get(up);
    if (shape) shapes.add(shape);
  }
  return shapes;
}

/**
 * Whether one bigger copy holds every place of this copy (Baxter): then only the bigger one
 * shows. Places held by two different bigger copies are not enough: no line would then say that
 * all these ops share the part.
 */
function heldByOne(
  shape: string,
  places: readonly Place[],
  shapeAt: Map<Node, string>,
  above: Map<Node, Node>,
) {
  const [first, ...rest] = places.map(({ at }) => holdersOf(at, shapeAt, above));
  const held = [...(first ?? [])].filter((holder) => holder !== shape);
  return held.some((holder) => rest.every((holders) => holders.has(holder)));
}

/**
 * The copy lines (ADR 0186): a subtree of 3 nodes or more, with a call of an op, in two places
 * or more. A copy that one bigger copy holds in each of its places is left out: only the biggest
 * shows. Each line is the shape, then the op of each place, sorted.
 */
export function copiesOf(trees: Weight.Trees): string[] {
  const above = new Map<Node, Node>();
  const copies = [...placesOf(trees, above)].filter(([, places]) => places.length >= 2);
  const shapeAt = new Map(
    copies.flatMap(([shape, places]) => places.map(({ at }) => [at, shape] as const)),
  );

  return copies
    .filter(([shape, places]) => !heldByOne(shape, places, shapeAt, above))
    .map(
      ([shape, places]) =>
        `copy ${shape} ${places
          .map(({ op }) => op)
          .sort()
          .join(" ")}`,
    )
    .sort();
}

export { nodesOf as treeOf };
