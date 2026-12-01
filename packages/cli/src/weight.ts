import ts from "typescript-api";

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
  /** An op's weight and depth through its calls. */
  type Sum = { weight: number; depth: number };
  /** An op's own tree, by its label: `undefined` when the graph cannot see its `run`. */
  type Trees = Map<string, Node[] | undefined>;
  /** Each call site of an op in a `run`, by its node: the call, or a `run` handed on. */
  type Sites = Map<ts.Node, string>;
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

/** A call of an operation adds its depth (ADR 0186). */
const opCall = { points: 0, nested: true, nests: false };

type Shape = Omit<Node, "name" | "children">;

const node = (name: string, children: Node[], shape: Shape): Node => ({
  name,
  children,
  ...shape,
});

/** The nodes of a list of code parts, in code order. */
const nodesOfAll = (parts: readonly (ts.Node | undefined)[], sites: Sites) =>
  parts.flatMap((part) => (part ? nodesOf(part, sites) : []));

/** The nodes inside a node's own code: each child's, in code order. */
function childNodes(at: ts.Node, sites: Sites) {
  const parts: ts.Node[] = [];
  ts.forEachChild(at, (child) => {
    parts.push(child);
  });
  return nodesOfAll(parts, sites);
}

/**
 * An `if` and its `else` chain. An `else if` prints as one `else`, as Sonar scores it: the
 * nodes of its condition stand before it, and its body is the `else`'s children.
 */
function ifNodes(at: ts.IfStatement, sites: Sites, chained: boolean): Node[] {
  const head = nodesOf(at.expression, sites);
  const body = nodesOf(at.thenStatement, sites);
  const own = chained ? node("else", body, hybrid) : node("if", body, structural);

  const next = at.elseStatement;
  if (!next) return [...head, own];
  const rest = ts.isIfStatement(next)
    ? ifNodes(next, sites, true)
    : [node("else", nodesOf(next, sites), hybrid)];
  return [...head, own, ...rest];
}

/** A `switch` and all its cases are one increment; each `case` (`default` too) groups code. */
function switchNodes(at: ts.SwitchStatement, sites: Sites) {
  const cases = at.caseBlock.clauses.map((clause) => {
    const test = ts.isCaseClause(clause) ? clause.expression : undefined;
    return node("case", nodesOfAll([test, ...clause.statements], sites), plain);
  });
  return [...nodesOf(at.expression, sites), node("switch", cases, structural)];
}

/** Each kind of loop: `for`, `for in`, `for of`, `do` and `while`. */
type Loop =
  | ts.ForStatement
  | ts.ForInStatement
  | ts.ForOfStatement
  | ts.DoStatement
  | ts.WhileStatement;

const loopKinds = new Set([
  ts.SyntaxKind.ForStatement,
  ts.SyntaxKind.ForInStatement,
  ts.SyntaxKind.ForOfStatement,
  ts.SyntaxKind.DoStatement,
  ts.SyntaxKind.WhileStatement,
]);

/** Whether a node is a loop. */
function isLoop(at: ts.Node): at is Loop {
  return loopKinds.has(at.kind);
}

/** A loop: the nodes of its head stand before it, its body is its children. */
function loopNodes(at: Loop, sites: Sites): Node[] {
  const body = nodesOf(at.statement, sites);

  if (ts.isForStatement(at)) {
    const head = nodesOfAll([at.initializer, at.condition, at.incrementor], sites);
    return [...head, node("for", body, structural)];
  }
  if (ts.isForInStatement(at) || ts.isForOfStatement(at)) {
    return [...nodesOf(at.expression, sites), node("for", body, structural)];
  }
  return whileNodes(at, body, sites);
}

/** A `while`: its test stands before it; a `do`'s test stands after it. */
function whileNodes(at: ts.DoStatement | ts.WhileStatement, body: Node[], sites: Sites): Node[] {
  const loop = node("while", body, structural);
  const test = nodesOf(at.expression, sites);
  return ts.isDoStatement(at) ? [loop, ...test] : [...test, loop];
}

/** A `try`: its blocks stand as they are; only a `catch` breaks the flow. */
function tryNodes(at: ts.TryStatement, sites: Sites) {
  const block = at.catchClause?.block;
  const caught = block ? [node("catch", nodesOf(block, sites), structural)] : [];
  return [...nodesOf(at.tryBlock, sites), ...caught, ...nodesOfAll([at.finallyBlock], sites)];
}

const logicalKinds = new Set([
  ts.SyntaxKind.AmpersandAmpersandToken,
  ts.SyntaxKind.BarBarToken,
  ts.SyntaxKind.QuestionQuestionToken,
]);

/** `a && b`, `a || b` or `a ?? b`. */
function isLogical(at: ts.Node): at is ts.BinaryExpression {
  return ts.isBinaryExpression(at) && logicalKinds.has(at.operatorToken.kind);
}

/** The value under its parens. */
function unparen(at: ts.Expression): ts.Expression {
  return ts.isParenthesizedExpression(at) ? unparen(at.expression) : at;
}

/**
 * A logical expression as Sonar reads it: its operands and its operators, in code order. Parens
 * do not end a sequence; a `!` does, since its operand is one value.
 */
function flatLogic(at: ts.Expression, ops: string[], operands: ts.Expression[]) {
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
function logicNodes(at: ts.BinaryExpression, sites: Sites) {
  const ops: string[] = [];
  const operands: ts.Expression[] = [];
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
function isFunction(at: ts.Node): at is ts.FunctionLikeDeclaration {
  return (
    ts.isArrowFunction(at) ||
    ts.isFunctionExpression(at) ||
    ts.isFunctionDeclaration(at) ||
    ts.isMethodDeclaration(at) ||
    ts.isAccessor(at) ||
    ts.isConstructorDeclaration(at)
  );
}

/** Wrappers that keep a value: parens and casts. */
function outerOf(at: ts.Node): ts.Node {
  const { parent } = at;
  const keeps =
    ts.isParenthesizedExpression(parent) ||
    ts.isAsExpression(parent) ||
    ts.isSatisfiesExpression(parent) ||
    ts.isNonNullExpression(parent);
  return keeps ? outerOf(parent) : at;
}

/**
 * A callback's name: the function or method that takes it, `map` in `items.map(…)`, `Promise`
 * in `new Promise(…)`. One held in a variable, or handed on any other way, is `fn`.
 */
function takerOf(fn: ts.Node) {
  const held = outerOf(fn);
  const call = held.parent;
  const taken =
    (ts.isCallExpression(call) || ts.isNewExpression(call)) &&
    call.arguments?.some((argument) => argument === held);
  if (!taken) return "fn";

  const callee = call.expression;
  if (ts.isIdentifier(callee)) return callee.text;
  return ts.isPropertyAccessExpression(callee) ? callee.name.text : "fn";
}

/** `break label` or `continue label`: a jump to a label is one point (Sonar). */
function jumpNodes(at: ts.BreakOrContinueStatement): Node[] {
  if (!at.label) return [];
  return [node(ts.isBreakStatement(at) ? "break" : "continue", [], fundamental)];
}

/**
 * `c ? a : b`, printed `?:` so a bare `?` only means a call the graph cannot follow. The nodes of
 * its test stand before it, its arms are its children.
 */
function ternaryNodes(at: ts.ConditionalExpression, sites: Sites) {
  const arms = nodesOfAll([at.whenTrue, at.whenFalse], sites);
  return [...nodesOf(at.condition, sites), node("?:", arms, structural)];
}

/** The nodes of a flow-breaking statement or expression, or none when `at` is no such thing. */
function flowNodes(at: ts.Node, sites: Sites): Node[] | undefined {
  if (ts.isIfStatement(at)) return ifNodes(at, sites, false);
  if (ts.isConditionalExpression(at)) return ternaryNodes(at, sites);

  if (ts.isSwitchStatement(at)) return switchNodes(at, sites);
  if (isLoop(at)) return loopNodes(at, sites);
  if (ts.isTryStatement(at)) return tryNodes(at, sites);
  if (isLogical(at)) return logicNodes(at, sites);
  return ts.isBreakOrContinueStatement(at) ? jumpNodes(at) : undefined;
}

/**
 * The nodes of one part of a `run`, in code order: other code is left out. Given the body of
 * `run`, with each call of an op where it is, it is the op's own tree.
 */
function nodesOf(at: ts.Node, sites: Sites): Node[] {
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

/**
 * Weighs ops through their calls (ADR 0186): Sonar's increments, then each call of an op adds
 * its depth, and the callee's own tree adds at the depth of the call. A call back to an op on
 * the path adds 1 and stops (Sonar's recursion point). The sum of a callee at one depth is kept,
 * so each (op, depth) is weighed once.
 */
export class Scales {
  private trees: Weight.Trees;
  private kept = new Map<string, Weight.Sum>();

  constructor(trees: Weight.Trees) {
    this.trees = trees;
  }

  /** An op's weight and depth through its calls; `undefined` when its `run` is not seen. */
  sumOf(label: string): Weight.Sum | undefined {
    const tree = this.trees.get(label);
    return tree && this.weigh(tree, 0, [label]);
  }

  private weigh(nodes: readonly Node[], level: number, path: string[]): Weight.Sum {
    const sum = { weight: 0, depth: 0 };
    for (const each of nodes) {
      const inner = this.node(each, level, path);
      sum.weight += inner.weight;
      sum.depth = Math.max(sum.depth, inner.depth);
    }
    return sum;
  }

  private node(each: Node, level: number, path: string[]): Weight.Sum {
    const own = each.points + (each.nested ? level : 0);
    const below = each.nests ? level + 1 : level;
    const inner = this.weigh(each.children, below, path);
    const callee = this.calleeOf(each, level, path);

    const weight = own + inner.weight + callee.weight;
    const depth = Math.max(each.nests ? below : 0, inner.depth, callee.depth);
    return { weight, depth };
  }

  /** What the op a node calls adds; nothing for a node that calls none, or a callee not seen. */
  private calleeOf({ call }: Node, level: number, path: string[]): Weight.Sum {
    const sum = call === undefined ? undefined : this.callee(call, level, path);
    return sum ?? { weight: 0, depth: 0 };
  }

  /** What a callee adds at the depth of its call: its own tree, or 1 when it comes back. */
  private callee(label: string, level: number, path: string[]): Weight.Sum | undefined {
    if (path.includes(label)) return { weight: 1, depth: level };
    const key = `${label}@${level}`;
    const kept = this.kept.get(key);
    if (kept) return kept;

    const tree = this.trees.get(label);
    const sum = tree && this.weigh(tree, level, [...path, label]);
    if (sum) this.kept.set(key, sum);
    return sum;
  }
}

/** One place of a subtree: the op that holds it, and the node it starts at. */
type Place = { op: string; at: Node };

/** The size of a subtree, and whether it calls an op. */
function measure(at: Node): { size: number; calls: boolean } {
  return at.children
    .map(measure)
    .reduce((sum, child) => ({ size: sum.size + child.size, calls: sum.calls || child.calls }), {
      size: 1,
      calls: at.call !== undefined,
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

/** Whether a node sits inside one of these nodes. */
function inside(at: Node, nodes: Set<Node>, above: Map<Node, Node>) {
  for (let up = above.get(at); up; up = above.get(up)) if (nodes.has(up)) return true;
  return false;
}

/**
 * The copy lines (ADR 0186): a subtree of 3 nodes or more, with a call of an op, in two places
 * or more. A copy whose places all sit inside the places of another copy is left out: only the
 * biggest shows. Each line is the shape, then the op of each place, sorted.
 */
export function copiesOf(trees: Weight.Trees): string[] {
  const above = new Map<Node, Node>();
  const copies = [...placesOf(trees, above)].filter(([, places]) => places.length >= 2);
  const starts = new Set(copies.flatMap(([, places]) => places.map(({ at }) => at)));

  return copies
    .filter(([, places]) => !places.every(({ at }) => inside(at, starts, above)))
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
