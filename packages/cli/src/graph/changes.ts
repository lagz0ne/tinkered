import { SyntaxKind } from "typescript-api/ast";
import type {
  ArrowFunction,
  BinaryExpression,
  CallExpression,
  ConciseBody,
  ConditionalExpression,
  Expression,
  ForOfStatement,
  FunctionDeclaration,
  FunctionExpression,
  GetAccessorDeclaration,
  Identifier,
  IfStatement,
  MethodDeclaration,
  Node,
  PrefixUnaryExpression,
  ReturnStatement,
  SetAccessorDeclaration,
  SourceFile,
  Statement,
  SwitchStatement,
  TryStatement,
  VariableDeclaration,
} from "typescript-api/ast";
import {
  isArrayLiteralExpression,
  isArrowFunction,
  isAsExpression,
  isAwaitExpression,
  isBinaryExpression,
  isBlock,
  isBreakStatement,
  isCallExpression,
  isCaseClause,
  isConditionalExpression,
  isContinueStatement,
  isDoStatement,
  isExpressionStatement,
  isForInStatement,
  isForOfStatement,
  isForStatement,
  isFunctionDeclaration,
  isFunctionExpression,
  isGetAccessorDeclaration,
  isIdentifier,
  isIfStatement,
  isLabeledStatement,
  isMethodDeclaration,
  isNonNullExpression,
  isParenthesizedExpression,
  isPrefixUnaryExpression,
  isPropertyAccessExpression,
  isReturnStatement,
  isSatisfiesExpression,
  isSetAccessorDeclaration,
  isSwitchStatement,
  isTaggedTemplateExpression,
  isThrowStatement,
  isTryStatement,
  isVariableDeclaration,
  isVariableDeclarationList,
  isVariableStatement,
  isWhileStatement,
} from "typescript-api/ast/is";
import { TypeFlags } from "typescript-api/sync";
import type { Symbol as TsSymbol, Type } from "typescript-api/sync";

import { ownSymbol } from "@/core-code";
import type { Exits } from "@/exits";
import type { Typed } from "@/typed";
import type { Weight } from "@/weight";

import { alteredIn } from "./altered";
import { checksOf, eitherFact, eitherWay, mayBe, passed } from "./checks";
import type { Checks } from "./checks";
import { unseen } from "./file";
import { eitherAt, nextAt, noLock, nowhere } from "./locks";
import type { Locks } from "./locks";
import { Names, asksSame, bare } from "./names";
import { functionOf } from "./reader";
import { tableAt } from "./tables";
import type { Tables } from "./tables";
import { eachOf, fieldOf, givenValue, shared, sureWords, unseenValue, wordsIn } from "./words";
import type { Words } from "./words";
import { anyColumn, defaultsOf, rowsIn, valueAt } from "./written";
import type { Rows } from "./written";

export declare namespace Changes {
  /**
   * One write of a column: the words it writes, and the checks that hold there. A column that is
   * `?` is one the code does not name. A `text` is an update the graph reads no word of. `written`
   * is true when the words are in the code, not only in a type. `at` is its statement, and
   * `through` the operations called on the way to it, the first one first.
   */
  type Change = {
    table: string;
    column: string;
    verb: "put" | "set" | "text";
    to: string[];
    written: boolean;
    checks: Checks.Check[];
    at: Node;
    through: string[];
  };

  /**
   * What one call of an operation does, its own calls included. `locks` are the row locks where
   * it ends, and `begun` the orders of the transactions that begin and end in it.
   */
  type Outcome = {
    changes: Change[];
    locks: Locks.At;
    begun: string[][];
    answers: Checks.Answers;
  };

  /** An operation the walk reads: its code, its calls of others, and its statements. */
  type Script = {
    operation: Exits.Operation;
    sites: Weight.Sites;
    steps: ReadonlyMap<Node, Tables.Step[]>;
  };

  /**
   * What a caller gives a call: its `input`, the tables it holds locked, and `seen`, those it had
   * locked when it read that input.
   */
  type Given = { input: Words.Value; held: string[]; seen: string[] };
}

/** Drizzle's comparisons of a column with words: `true` for the ones that let the words pass. */
const comparisons = new Map([
  ["eq", true],
  ["inArray", true],
  ["ne", false],
  ["notInArray", false],
]);

/** `null`, or `undefined`. */
const isNothing = (node: Expression) =>
  node.kind === SyntaxKind.NullKeyword || (isIdentifier(node) && node.text === "undefined");

/** A statement whose code runs only sometimes, or that ends the code after it. */
const isBranching = (node: Node): node is Statement =>
  isIfStatement(node) ||
  isBlock(node) ||
  isReturnStatement(node) ||
  isSwitchStatement(node) ||
  isTryStatement(node) ||
  isForOfStatement(node);

/** Code that runs any number of times. A `break` can also leave a block with a label early. */
const isRepeating = (node: Node) =>
  isWhileStatement(node) ||
  isDoStatement(node) ||
  isForStatement(node) ||
  isForInStatement(node) ||
  isLabeledStatement(node);

type Callback =
  | ArrowFunction
  | FunctionExpression
  | FunctionDeclaration
  | MethodDeclaration
  | GetAccessorDeclaration
  | SetAccessorDeclaration;

/** A function in the code of a run: nothing says that it runs, or how many times. */
const isCallback = (node: Node): node is Callback =>
  isArrowFunction(node) ||
  isFunctionExpression(node) ||
  isMethodDeclaration(node) ||
  isGetAccessorDeclaration(node) ||
  isSetAccessorDeclaration(node);

/** `!test`. */
const isNot = (node: Expression): node is PrefixUnaryExpression =>
  isPrefixUnaryExpression(node) && node.operator === SyntaxKind.ExclamationToken;

const ands = [SyntaxKind.AmpersandAmpersandToken, SyntaxKind.AmpersandAmpersandEqualsToken];
const ors = [SyntaxKind.BarBarToken, SyntaxKind.BarBarEqualsToken];
const fallbacks = [SyntaxKind.QuestionQuestionToken, SyntaxKind.QuestionQuestionEqualsToken];

const isOneOf = (node: Node, operators: SyntaxKind[]): node is BinaryExpression =>
  isBinaryExpression(node) && operators.includes(node.operatorToken.kind);

/** `left && right`, `left || right`, `left ?? right`, and their `&&=` kind: right may not run. */
const isShort = (node: Node): node is BinaryExpression =>
  isOneOf(node, [...ands, ...ors, ...fallbacks]);

/** `op.settle(…)`: it answers also when the operation fails, so its checks need not hold. */
const isSettled = ({ expression }: CallExpression) =>
  isPropertyAccessExpression(expression) && expression.name.text === "settle";

/** An expression whose value is that of a part of it. */
const isAround = (node: Node) =>
  isParenthesizedExpression(node) ||
  isAsExpression(node) ||
  isSatisfiesExpression(node) ||
  isNonNullExpression(node) ||
  isConditionalExpression(node) ||
  isShort(node);

/** Whether the run waits for a promise where it is made, or hands it on to its caller. */
function isWaitedFor(node: Node): boolean {
  const { parent } = node;
  if (isAround(parent)) return isWaitedFor(parent);
  const isResult = isArrowFunction(parent) && parent.body === node;
  return isResult || isAwaitExpression(parent) || isReturnStatement(parent);
}

const nothing: Changes.Outcome = { changes: [], locks: noLock, begun: [], answers: new Map() };

type Write = Pick<Changes.Change, "table" | "at" | "checks">;

/**
 * The calls after a call in its chain, by method: `update(t)` gives `set` and `where`. `end` is
 * the last one of them.
 */
type Chain = { calls: Map<string, readonly Expression[]>; end: Node };

/** Where the statement of an SQL text is given: ``tx.execute(sql`…`)`` for its tag. */
const statementOf = (at: Node) => {
  const isRaw =
    isCallExpression(at) &&
    isPropertyAccessExpression(at.expression) &&
    at.expression.name.text === "raw";
  return isRaw || isTaggedTemplateExpression(at) ? at.parent : at;
};

function chainOf(at: Node): Chain {
  const calls: Chain["calls"] = new Map();
  let end = statementOf(at);
  while (isPropertyAccessExpression(end.parent) && isCallExpression(end.parent.parent)) {
    calls.set(end.parent.name.text, end.parent.parent.arguments);
    end = end.parent.parent;
  }
  return { calls, end };
}

/** The value a chain starts from: `tx` in `tx.select(…).from(t)`. */
function startOf(call: Node): Expression | undefined {
  if (!isCallExpression(call) || !isPropertyAccessExpression(call.expression)) return undefined;
  const on = call.expression.expression;
  return isCallExpression(on) ? startOf(on) : on;
}

/**
 * Reads the calls of an app's operations as one transaction each: which words each write puts in
 * a column, from which words, and which tables it locks (ADR 0219). A call of an operation is
 * read with the words and the locks the caller gives, so one result holds for one operation and
 * one `Given`.
 */
export class Changes {
  private checker: Typed.Checker;
  private scripts: ReadonlyMap<string, Changes.Script>;
  private outcomes = new Map<string, Changes.Outcome>();
  private altered = new Map<SourceFile, ReadonlySet<TsSymbol>>();

  constructor(checker: Typed.Checker, scripts: ReadonlyMap<string, Changes.Script>) {
    this.checker = checker;
    this.scripts = scripts;
  }

  /** What a call does. A call that comes back to itself adds nothing. */
  outcomeOf(label: string, given: Changes.Given): Changes.Outcome {
    const key = `${label} ${JSON.stringify(given)}`;
    const known = this.outcomes.get(key);
    if (known) return known;

    this.outcomes.set(key, nothing);
    const script = this.scripts.get(label);
    const outcome = script ? new Walk(this.checker, this, script, given).outcome() : nothing;
    this.outcomes.set(key, outcome);
    return outcome;
  }

  /** The names of a file whose value its code alters. */
  alteredIn(file: SourceFile) {
    const known = this.altered.get(file) ?? alteredIn(this.checker, file);
    this.altered.set(file, known);
    return known;
  }
}

/** One walk of a `run`, in the order of the code, with the facts that hold at each place. */
class Walk {
  private checker: Typed.Checker;
  private app: Changes;
  private script: Changes.Script;
  private names: Names;
  private changes: Changes.Change[] = [];
  private begun: string[][] = [];
  private answers: Checks.Answers = new Map();
  private called = new Map<Node, Checks.Answers>();
  /** The locks at this place, at each `return`, and at each `break` or `continue`. */
  private locks: Locks.At;
  private returns = nowhere;
  private jumps = nowhere;
  /** Above 0 in a callback: its `return` is no answer of the operation. */
  private inner = 0;

  constructor(
    checker: Typed.Checker,
    app: Changes,
    script: Changes.Script,
    { input, held, seen }: Changes.Given,
  ) {
    this.checker = checker;
    this.app = app;
    this.script = script;
    this.locks = { ...noLock, held };

    const { run } = script.operation;
    this.names = new Names(checker, (name, made) => app.alteredIn(made.getSourceFile()).has(name));
    const [, param] = functionOf(run)?.parameters ?? [];
    if (param) this.names.bindInput(param.name, { value: input, after: seen });
  }

  outcome(): Changes.Outcome {
    const body = functionOf(this.script.operation.run)?.body;
    if (!body) return nothing;
    this.body(body, []);
    const { changes, begun, answers } = this;
    return { changes, locks: eitherAt(this.locks, this.returns), begun, answers };
  }

  private body(body: ConciseBody, facts: Checks.Fact[]): void {
    if (!isBlock(body)) {
      this.visit(body, facts);
      return this.answer(body, facts);
    }

    const last = this.block(body.statements, facts);
    if (last) this.answered("null", last);
  }

  /** Walks statements in order: what holds after the last one, or none when one leaves. */
  private block(statements: readonly Statement[], facts: Checks.Fact[]) {
    for (const each of statements) if (isFunctionDeclaration(each)) this.hoisted(each);

    const held = [...facts];
    for (const statement of statements) {
      const after = this.statement(statement, held);
      if (!after) return undefined;
      held.push(...after);
    }
    return held;
  }

  /** The code before a function declaration can call it: no fact and no lock is sure in it. */
  private hoisted(node: FunctionDeclaration) {
    const { held } = this.locks;
    this.locks = { ...this.locks, held: [] };
    this.callback(node, []);
    this.locks = { ...this.locks, held };
  }

  /** Walks one statement: the facts it adds for the next one, or none when it leaves. */
  private statement(node: Statement, facts: Checks.Fact[]): Checks.Fact[] | undefined {
    if (isIfStatement(node)) return this.branch(node, facts);
    if (isBlock(node)) return this.block(node.statements, facts) && [];
    if (isReturnStatement(node)) return this.gives(node, facts);
    if (isSwitchStatement(node)) return this.cases(node, facts);

    if (isTryStatement(node)) return this.tries(node, facts);
    if (isForOfStatement(node)) return this.loop(node, facts);
    return this.line(node, facts);
  }

  private line(node: Statement, facts: Checks.Fact[]) {
    if (isFunctionDeclaration(node)) return [];
    this.visit(node, facts);
    const jumps = isBreakStatement(node) || isContinueStatement(node);
    if (jumps) this.jumps = eitherAt(this.jumps, this.locks);
    const raised = isExpressionStatement(node) && this.raises(node.expression);
    if (!jumps && !raised && !isThrowStatement(node)) return this.returned(node);

    this.locks = nowhere;
    return undefined;
  }

  private gives({ expression }: ReturnStatement, facts: Checks.Fact[]): undefined {
    if (expression) this.visit(expression, facts);
    this.answer(expression, facts);

    const raised = expression && this.raises(expression);
    if (!raised) this.returns = eitherAt(this.returns, this.locks);
    this.locks = nowhere;
  }

  private tries({ tryBlock, catchClause, finallyBlock }: TryStatement, facts: Checks.Fact[]) {
    const before = this.locks;
    this.block(tryBlock.statements, facts);
    if (catchClause) {
      const after = this.locks;
      const { orders } = eitherAt(before, after);
      this.locks = { orders, held: before.held };
      this.block(catchClause.block.statements, facts);
      this.locks = eitherAt(after, this.locks);
    }

    const stays = this.locks.orders.length > 0;
    if (finallyBlock) {
      if (!stays) this.locks = before;
      this.block(finallyBlock.statements, facts);
    }
    if (stays) return [];
    this.locks = nowhere;
    return undefined;
  }

  /** After a call of an operation on its own line, what holds at each of its answers holds. */
  private returned(node: Statement): Checks.Fact[] {
    const ran = isVariableStatement(node)
      ? node.declarationList.declarations.map(({ initializer }) => initializer)
      : [isExpressionStatement(node) ? node.expression : undefined];
    return ran.flatMap((each) => {
      const answers = each && this.called.get(bare(each));
      return answers ? [{ answers, kind: { but: [] } }] : [];
    });
  }

  /** `raise("Name")`: its type is `never`, so it gives no answer and nothing after it runs. */
  private raises(node: Expression) {
    const call = bare(node);
    if (!isCallExpression(call) || !isIdentifier(call.expression)) return false;
    return (this.checker.getTypeAtLocation(call).flags & TypeFlags.Never) !== 0;
  }

  private branch(node: IfStatement, facts: Checks.Fact[]): Checks.Fact[] | undefined {
    const { expression, thenStatement, elseStatement } = node;
    this.visit(expression, facts);
    const flag = this.names.flag(expression);
    if (flag === true) return this.statement(thenStatement, facts);
    if (flag === false) return this.otherwise(elseStatement, facts);

    const [yes, no] = [this.assume(expression, true), this.assume(expression, false)];
    const [stays, other] = this.ways(
      () => this.statement(thenStatement, [...facts, ...yes]),
      () => this.otherwise(elseStatement, [...facts, ...no]),
    );
    if (stays && other) return [];
    return stays ? yes : other && no;
  }

  private otherwise(node: Statement | undefined, facts: Checks.Fact[]) {
    return node ? this.statement(node, facts) : [];
  }

  /** A clause that does not leave runs into the next one: that one holds for either word. */
  private cases({ expression, caseBlock }: SwitchStatement, facts: Checks.Fact[]): Checks.Fact[] {
    this.visit(expression, facts);
    const { locks: before, jumps } = this;
    this.jumps = nowhere;
    this.locks = nowhere;
    let fell: Checks.Fact[] | undefined;
    for (const clause of caseBlock.clauses) {
      const own = isCaseClause(clause) ? this.compare(expression, clause.expression, true) : [];
      const held = fell ? eitherFact(fell, own) : own;
      this.locks = eitherAt(before, this.locks);
      const after = this.block(clause.statements, [...facts, ...held]);
      fell = after && held;
    }

    const isWhole = caseBlock.clauses.some((clause) => !isCaseClause(clause));
    const after = eitherAt(this.locks, this.jumps);
    this.locks = isWhole ? after : eitherAt(before, after);
    this.jumps = jumps;
    return [];
  }

  private loop(node: ForOfStatement, facts: Checks.Fact[]): Checks.Fact[] {
    this.visit(node.expression, facts);
    if (isVariableDeclarationList(node.initializer)) {
      const [each] = node.initializer.declarations;
      if (each) this.names.bind(each.name, this.itemOf(node.expression));
    }
    this.turns(() => this.statement(node.statement, facts));
    return [];
  }

  /** What a name for one item of a list holds. */
  private itemOf(list: Expression): Names.Held {
    return {
      value: eachOf(this.names.value(list)),
      after: this.names.seenAt(list, this.locks.held),
    };
  }

  /** Walks an expression, or any node with no rule of its own, in the order of the code. */
  private visit(node: Node, facts: Checks.Fact[]): void {
    if (isVariableDeclaration(node)) return this.declares(node, facts);
    if (isCallback(node)) return this.callback(node, facts);
    if (isConditionalExpression(node)) return this.either(node, facts);
    if (isShort(node)) return this.both(node, facts);
    if (isBranching(node)) {
      this.statement(node, facts);
      return;
    }

    if (isRepeating(node)) return this.turns(() => this.parts(node, facts));
    if (this.isBegin(node)) return this.begins(node, facts);
    this.parts(node, facts);
    this.acts(node, facts);
  }

  private parts(node: Node, facts: Checks.Fact[]) {
    node.forEachChild((child) => {
      this.visit(child, facts);
    });
  }

  /** What a node does once its parts ran: a call of an operation, or a statement on a table. */
  private acts(node: Node, facts: Checks.Fact[]) {
    const label = isCallExpression(node) && this.script.sites.get(node);
    if (label) this.runs(node, label, facts);
    for (const step of this.script.steps.get(node) ?? []) this.step(step, facts);
  }

  private declares(node: VariableDeclaration, facts: Checks.Fact[]) {
    const { initializer } = node;
    if (initializer) this.visit(initializer, facts);
    const after = initializer ? this.names.seenAt(initializer, this.locks.held) : [];
    this.names.declare(node, after);
  }

  private either({ condition, whenTrue, whenFalse }: ConditionalExpression, facts: Checks.Fact[]) {
    this.visit(condition, facts);
    const flag = this.names.flag(condition);
    const side = (node: Expression, truth: boolean) => () => {
      this.visit(node, [...facts, ...this.assume(condition, truth)]);
    };
    const [yes, no] = [side(whenTrue, true), side(whenFalse, false)];
    if (flag === undefined) this.ways(yes, no);
    else this.ways(flag ? yes : no);
  }

  /** The right side of `&&` runs when the left one holds, and of `||` when it does not. */
  private both(node: BinaryExpression, facts: Checks.Fact[]) {
    this.visit(node.left, facts);
    const { kind } = node.operatorToken;
    const known = fallbacks.includes(kind) ? [] : this.assume(node.left, ands.includes(kind));
    this.ways(
      () => undefined,
      () => this.visit(node.right, [...facts, ...known]),
    );
  }

  /**
   * A callback runs with what holds where it is written. Its first parameter is an item of the
   * list it is given to, as in `rows.map((row) => …)`; the graph follows no other one.
   */
  private callback(fn: Callback, facts: Checks.Fact[]) {
    const { body, parameters, parent } = fn;
    if (!body) return;
    const list = isCallExpression(parent) && isPropertyAccessExpression(parent.expression);
    parameters.forEach(({ name }, index) => {
      const isItem = list && index === 0;
      this.names.bind(name, isItem ? this.itemOf(parent.expression.expression) : sentHere);
    });

    this.inner += 1;
    this.turns(() => {
      if (isBlock(body)) this.block(body.statements, facts);
      else this.visit(body, facts);
      this.locks = eitherAt(this.locks, this.returns);
      this.returns = nowhere;
    });
    this.inner -= 1;
  }

  /** Walks ways of which a run takes one: only what each of them locks is held after them. */
  private ways<Result>(...walks: Array<() => Result>): Result[] {
    const before = this.locks;
    let after = nowhere;
    const results = walks.map((walk) => {
      this.locks = before;
      const result = walk();
      after = eitherAt(after, this.locks);
      return result;
    });
    this.locks = after;
    return results;
  }

  /** Walks code that runs any number of times: two turns say each order that more turns give. */
  private turns(walk: () => void) {
    const { locks: before, jumps, returns } = this;
    this.locks = { ...noLock, held: before.held };
    this.jumps = nowhere;
    this.returns = nowhere;
    walk();

    const turn = eitherAt(this.locks, this.jumps);
    const once = eitherAt(before, nextAt(before, turn));
    this.locks = eitherAt(once, nextAt(once, turn));
    this.returns = eitherAt(returns, nextAt(once, this.returns));
    this.jumps = jumps;
  }

  /** `db.transaction(async (tx) => { … })`: its locks end with it. */
  private isBegin(node: Node): node is CallExpression {
    if (!isCallExpression(node) || !isPropertyAccessExpression(node.expression)) return false;
    const { name, expression } = node.expression;
    return name.text === "transaction" && !this.isTransaction(expression);
  }

  private begins(node: CallExpression, facts: Checks.Fact[]) {
    const before = this.locks;
    this.locks = { ...noLock, held: before.held };
    this.parts(node, facts);
    this.begun.push(...this.locks.orders);
    this.locks = before;
  }

  /** A call of an operation: what it does, with the facts that hold here. */
  private runs(node: CallExpression, label: string, facts: Checks.Fact[]) {
    const [options] = node.arguments;
    const { held } = this.locks;
    const input = options ? fieldOf(this.names.value(options), "input") : unseenValue;
    const seen = options ? this.names.seenAt(options, held) : held;
    const done = this.app.outcomeOf(label, { input, held, seen });

    const here = checksOf(facts);
    for (const change of done.changes) {
      const checks = [...change.checks, ...here];
      this.changes.push({ ...change, checks, through: [label, ...change.through] });
    }

    this.begun.push(...done.begun);
    const after = nextAt(this.locks, done.locks);
    const isDone = !isSettled(node) && this.isDone(node);
    if (isDone) this.called.set(node, done.answers);
    this.locks = isDone ? after : { orders: eitherAt(this.locks, after).orders, held };
  }

  /** Whether a call of an operation did all it does before the code after it runs. */
  private isDone(node: CallExpression) {
    return isWaitedFor(node) || !this.checker.getTypeAtLocation(node).getProperty("then");
  }

  private step(step: Tables.Step, facts: Checks.Fact[]) {
    const { verb, table, at } = step;
    const chain = chainOf(at);
    const { calls } = chain;
    this.locksRow(step, chain);

    const write = { table, at, checks: checksOf(facts) };
    if (verb === "put") this.puts(write, calls);
    if (verb === "set" && calls.has("set")) this.sets(write, calls);
    else if (verb === "set") this.texts(step);
  }

  /** The row lock of a statement: of an update, a delete, or a `select … for update`. */
  private locksRow({ verb, table, at }: Tables.Step, { calls, end }: Chain) {
    const clause = calls.get("for");
    const isLock = verb === "read" ? this.isOfTable(clause, table) : verb !== "put";
    if (!isLock || !this.inTransaction(at)) return;

    const holds = isWaitedFor(end) && (verb !== "read" || this.isHolding(clause));
    this.locks = nextAt(this.locks, { orders: [[table]], held: holds ? [table] : [] });
  }

  /** Whether a lock stops another call from changing the row: `share` and `key share` do not. */
  private isHolding([strength]: readonly Expression[] = []) {
    const words = strength ? sureWords(this.names.value(strength)) : [];
    return words.some((word) => word === "update" || word === "no key update");
  }

  /** Whether a query locks the rows of a table. `for("update", { of: users })` locks only those. */
  private isOfTable(clause: readonly Expression[] | undefined, table: string) {
    if (!clause) return false;
    const [, options] = clause;
    const of = options && valueAt(options, "of");
    if (!of) return true;

    const tables = isArrayLiteralExpression(of) ? [...of.elements] : [of];
    return tables.some((each) => tableAt(this.checker, each) === table);
  }

  /** An update the graph reads no word of: by SQL text, or with a `set` in some other place. */
  private texts({ table, columns, at }: Tables.Step) {
    for (const column of columns.length ? columns : [unseen]) {
      const change = { table, column, at, to: [unseen], written: false, checks: [], through: [] };
      this.changes.push({ ...change, verb: "text" });
    }
  }

  private puts(write: Write, calls: Chain["calls"]) {
    const [value] = calls.get("values") ?? [];
    const rows = value ? rowsIn(this.checker, this.names, value) : [[anyColumn]];
    for (const row of rows) {
      const left = value ? this.leftOut(write.at, row) : [];
      this.writes({ ...write, verb: "put" }, [...row, ...left]);
    }

    const [upsert] = calls.get("onConflictDoUpdate") ?? [];
    const set = upsert && valueAt(upsert, "set");
    if (set) this.writes({ ...write, verb: "set" }, rowsIn(this.checker, this.names, set).flat());
  }

  /** The columns an insert may leave out, and that its table has a word for. */
  private leftOut(insert: Node, row: Rows.Column[]) {
    const [table] = isCallExpression(insert) ? insert.arguments : [];
    const own = table ? defaultsOf(this.checker, table) : [];
    return own.filter(({ column }) => !row.some((each) => each.column === column && each.sure));
  }

  private sets(write: Write, calls: Chain["calls"]) {
    const [where] = calls.get("where") ?? [];
    const [value] = calls.get("set") ?? [];
    const guards = where ? this.guards(where, write.table) : [];

    const checks = [...guards, ...write.checks];
    const rows = value ? rowsIn(this.checker, this.names, value) : [];
    this.writes({ ...write, verb: "set", checks }, rows.flat());
  }

  private writes(change: Write & Pick<Changes.Change, "verb">, columns: Rows.Column[]) {
    for (const { column, to, written } of columns) {
      this.changes.push({ ...change, column, to, written, through: [] });
    }
  }

  /** What the `where` of a write asks of the columns of its table. */
  private guards(where: Expression, table: string): Checks.Check[] {
    const node = bare(where);
    if (!isCallExpression(node)) return [];
    const asks = ownSymbol(this.checker, node.expression)?.name ?? "";
    const each = () => node.arguments.map((test) => this.guards(test, table));
    if (asks === "and") return each().flat();
    if (asks === "or") return each().reduce(eitherWay);

    const truth = comparisons.get(asks);
    return truth === undefined ? [] : this.guard(node, table, truth);
  }

  /** `eq(pr.status, "draft")`. A guard with a word the graph cannot read lets `?` through. */
  private guard({ arguments: [read, given] }: CallExpression, table: string, truth: boolean) {
    const column = read && this.columnOf(read, table);
    if (column === undefined || !given) return [];
    const words = truth ? this.names.words(given) : this.names.sureWords(given);
    return [{ column, pass: passed(words?.length ? words : [unseen], truth), after: [], table }];
  }

  /** `pr.status` in a query: a column of this table. */
  private columnOf(read: Expression, table: string) {
    if (!isPropertyAccessExpression(read)) return undefined;
    return tableAt(this.checker, read.expression) === table ? read.name.text : undefined;
  }

  /** What holds when a test passes, or when it does not. */
  private assume(test: Expression, truth: boolean): Checks.Fact[] {
    const node = bare(test);
    if (isNot(node)) return this.assume(node.operand, !truth);
    if (isCallExpression(node)) return this.asksList(node, truth);
    if (isIdentifier(node)) return this.assumeNamed(node, truth);
    if (!isBinaryExpression(node)) return [];

    const asked = asksSame(node);
    if (asked !== undefined) return this.compare(node.left, node.right, asked === truth);
    if (!isOneOf(node, [...ands, ...ors])) return [];
    const [left, right] = [this.assume(node.left, truth), this.assume(node.right, truth)];
    return isOneOf(node, ands) === truth ? [...left, ...right] : eitherFact(left, right);
  }

  /**
   * `if (row)`: the answer is not null. `if (open)`: what `open` was made with, and the row it
   * asked about was read by then.
   */
  private assumeNamed(name: Identifier, truth: boolean): Checks.Fact[] {
    const answers = this.answersOf(name);
    if (answers) return [{ answers, kind: passed(["null"], !truth) }];
    const made = this.names.madeBy(name);
    if (!made) return [];

    const then = this.names.afterOf(name);
    return this.assume(made, truth).map((fact) =>
      "check" in fact ? { check: { ...fact.check, after: shared(fact.check.after, then) } } : fact,
    );
  }

  /** `words.includes(row.status)`, or `words.some((word) => word === row.status)`. */
  private asksList({ expression, arguments: [asked] }: CallExpression, truth: boolean) {
    if (!isPropertyAccessExpression(expression) || !asked) return [];
    const list = this.names.value(expression.expression);
    const method = expression.name.text;
    if (method === "includes") return this.checked(asked, list, truth) ?? [];
    return method === "some" && isArrowFunction(asked) ? this.asksSome(asked, list, truth) : [];
  }

  /** The test holds for one item of the list or for another; when it does not, for none. */
  private asksSome(
    { parameters: [param], body }: ArrowFunction,
    list: Words.Value,
    truth: boolean,
  ) {
    if (!param || isBlock(body) || list.kind !== "list" || !list.items.length) return [];
    const each = list.items.map((value) => {
      this.names.bind(param.name, { value, after: [] });
      return this.assume(body, truth);
    });
    return truth ? each.reduce(eitherFact) : each.flat();
  }

  /** What `left === right` says, whichever side reads the row. */
  private compare(left: Expression, right: Expression, truth: boolean): Checks.Fact[] {
    return (
      this.checked(left, this.names.value(right), truth) ??
      this.checked(right, this.names.value(left), truth) ??
      []
    );
  }

  private checked(read: Expression, given: Words.Value, truth: boolean) {
    const words = truth ? wordsIn(given) : sureWords(given);
    if (!words?.length) return undefined;
    const pass = passed(words, truth);

    const node = bare(read);
    const answers = this.askedKind(node);
    if (answers) return [{ answers, kind: pass }];
    const column = this.names.column(node);
    if (column === undefined) return undefined;
    return [{ check: { column, pass, after: this.names.seenAt(read, this.locks.held) } }];
  }

  /** `answer.kind`: the answers it asks about. */
  private askedKind(node: Expression) {
    const isKind = isPropertyAccessExpression(node) && node.name.text === "kind";
    return isKind ? this.answersOf(node.expression) : undefined;
  }

  /** The answers of the operation call an expression holds, through a `const`. */
  private answersOf(expression: Expression): Checks.Answers | undefined {
    const node = bare(expression);
    if (!isIdentifier(node)) return this.called.get(node);
    const made = this.names.madeBy(node);
    return made && this.answersOf(made);
  }

  /** What a `return` answers, and the checks on the way to it. */
  private answer(returned: Expression | undefined, facts: Checks.Fact[]): void {
    if (this.inner > 0) return;
    const node = returned && bare(returned);
    if (!node || isNothing(node)) return this.answered("null", facts);
    if (this.raises(node)) return;
    if (isConditionalExpression(node)) {
      this.answer(node.whenTrue, [...facts, ...this.assume(node.condition, true)]);
      this.answer(node.whenFalse, [...facts, ...this.assume(node.condition, false)]);
    } else if (isOneOf(node, fallbacks)) {
      this.answer(node.left, facts);
      this.answer(node.right, facts);
    } else this.answeredBy(node, facts);
  }

  private answeredBy(node: Expression, facts: Checks.Fact[]) {
    const answers = this.answersOf(node);
    if (!answers) {
      for (const kind of this.kindsOf(node)) this.answered(kind, facts);
      return;
    }

    for (const kind of answers.keys()) {
      if (!mayBe(facts, answers, kind)) continue;
      this.answered(kind, [...facts, { answers, kind: { only: [kind] } }]);
    }
  }

  /** The words of an answer's `kind`. One with no `kind` is `value`, or `maybe` if it is empty. */
  private kindsOf(node: Expression) {
    const words = wordsIn(fieldOf(this.names.value(node), "kind"));
    return words ?? [isFull(this.checker.getTypeAtLocation(node)) ? "value" : "maybe"];
  }

  private answered(kind: string, facts: Checks.Fact[]) {
    this.answers.set(kind, [...(this.answers.get(kind) ?? []), checksOf(facts)]);
  }

  /** Whether a statement runs on a transaction: a row lock holds until that ends. */
  private inTransaction(at: Node) {
    const start = startOf(statementOf(at));
    return start !== undefined && this.isTransaction(start);
  }

  /**
   * Drizzle's transaction of a database with row locks has both `rollback` and `execute`; SQLite's
   * has no `execute`: it has one writer.
   */
  private isTransaction(node: Expression) {
    const type = this.checker.getTypeAtLocation(node);
    return ["rollback", "execute"].every((key) => type.getProperty(key));
  }
}

/** A parameter the graph does not follow: it may be what the caller sent, so it is no row. */
const sentHere: Names.Held = { value: givenValue, after: [] };

/** Whether a value of this type passes `if (value)`: an object does, a text may be empty. */
const isFull = (type: Type): boolean =>
  type.isUnionType()
    ? type.getTypes().every(isFull)
    : (type.flags & (TypeFlags.Object | TypeFlags.Intersection)) !== 0 &&
      type.getProperty("then") === undefined;
