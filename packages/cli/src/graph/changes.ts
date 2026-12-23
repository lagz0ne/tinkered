import { SyntaxKind } from "typescript-api/ast";
import type {
  ArrowFunction,
  BinaryExpression,
  CallExpression,
  ConciseBody,
  ConditionalExpression,
  Expression,
  ForOfStatement,
  Identifier,
  IfStatement,
  Node,
  PrefixUnaryExpression,
  ReturnStatement,
  Statement,
  SwitchStatement,
  TryStatement,
  VariableDeclaration,
} from "typescript-api/ast";
import {
  isArrowFunction,
  isBinaryExpression,
  isBlock,
  isBreakStatement,
  isCallExpression,
  isCaseClause,
  isConditionalExpression,
  isContinueStatement,
  isExpressionStatement,
  isForOfStatement,
  isFunctionExpression,
  isIdentifier,
  isIfStatement,
  isPrefixUnaryExpression,
  isPropertyAccessExpression,
  isReturnStatement,
  isSwitchStatement,
  isTaggedTemplateExpression,
  isThrowStatement,
  isTryStatement,
  isVariableDeclaration,
  isVariableDeclarationList,
  isVariableStatement,
} from "typescript-api/ast/is";
import { TypeFlags } from "typescript-api/sync";

import { ownSymbol } from "@/core-code";
import type { Exits } from "@/exits";
import type { Typed } from "@/typed";
import type { Weight } from "@/weight";

import {
  answersAfter,
  checksAfter,
  checksOf,
  eitherFact,
  eitherWay,
  mayBe,
  passed,
} from "./checks";
import type { Answers, Check, Fact } from "./checks";
import { unseen } from "./file";
import { Names, asksSame, bare } from "./names";
import { functionOf } from "./reader";
import { tableAt } from "./tables";
import type { Tables } from "./tables";
import { fieldOf, oneOf, unseenValue, wordsIn } from "./words";
import type { Value } from "./words";
import { defaultsOf, valueAt, writtenIn } from "./written";
import type { Written } from "./written";

/**
 * One write of a column: the words it writes, and the checks that hold there. A `text` is an
 * update by SQL text: the graph reads its columns, not its words. `written` is true when the
 * words are in the code, not only in a type. `at` is its statement, and `through` the operations
 * called on the way to it, the first one first.
 */
export type Change = {
  table: string;
  column: string;
  verb: "put" | "set" | "text";
  to: string[];
  written: boolean;
  checks: Check[];
  at: Node;
  through: string[];
};

/**
 * What one call of an operation does, its own calls included. `locks` are the tables it may lock,
 * in the order taken, and `held` those it always locks when it comes to its last line.
 */
export type Outcome = { changes: Change[]; locks: string[]; held: string[]; answers: Answers };

/** An operation the walk reads: its code, its calls of others, and its statements. */
export type Script = {
  operation: Exits.Operation;
  sites: Weight.Sites;
  steps: ReadonlyMap<Node, Tables.Step[]>;
};

/** Drizzle's comparisons of a column with words: `true` for the ones that let the words pass. */
const comparisons = new Map([
  ["eq", true],
  ["inArray", true],
  ["ne", false],
  ["notInArray", false],
]);

/** One item of a list: any of its values. */
const eachOf = (value: Value): Value => (value.kind === "list" ? oneOf(value.items) : unseenValue);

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

/** `!test`. */
const isNot = (node: Expression): node is PrefixUnaryExpression =>
  isPrefixUnaryExpression(node) && node.operator === SyntaxKind.ExclamationToken;

const isAnd = (node: Expression) =>
  isBinaryExpression(node) && node.operatorToken.kind === SyntaxKind.AmpersandAmpersandToken;

/** `left && right`, or `left || right`. */
const isLogical = (node: Node): node is BinaryExpression =>
  isBinaryExpression(node) && (isAnd(node) || node.operatorToken.kind === SyntaxKind.BarBarToken);

/** `left ?? right`. */
const isFallback = (node: Expression): node is BinaryExpression =>
  isBinaryExpression(node) && node.operatorToken.kind === SyntaxKind.QuestionQuestionToken;

/** `op.settle(…)`: it answers also when the operation fails, so its checks need not hold. */
const isSettled = ({ expression }: CallExpression) =>
  isPropertyAccessExpression(expression) && expression.name.text === "settle";

const nothing: Outcome = { changes: [], locks: [], held: [], answers: new Map() };

/** The words of a value's `kind`, or `value` for an answer with none. */
const kindsOf = (value: Value) => wordsIn(fieldOf(value, "kind")) ?? ["value"];

type Write = Pick<Change, "table" | "at" | "checks">;

/** Each call after a call in its chain, by method: `update(t)` gives `set` and `where`. */
type Chain = Map<string, readonly Expression[]>;

function chainOf(call: Node) {
  const chain: Chain = new Map();
  let node = call;
  while (isPropertyAccessExpression(node.parent) && isCallExpression(node.parent.parent)) {
    chain.set(node.parent.name.text, node.parent.parent.arguments);
    node = node.parent.parent;
  }
  return chain;
}

/** The value a chain starts from: `tx` in `tx.select(…).from(t)`, or in ``tx.execute(sql`…`)``. */
function startOf(call: Node): Expression | undefined {
  if (isTaggedTemplateExpression(call)) return startOf(call.parent);
  if (!isCallExpression(call) || !isPropertyAccessExpression(call.expression)) return undefined;
  const on = call.expression.expression;
  return isCallExpression(on) ? startOf(on) : on;
}

/**
 * Reads the calls of an app's operations as one transaction each: which words each write puts in
 * a column, from which words, and which tables it locks (ADR 0219). A call of an operation is
 * read with the words the caller gives, so one result holds for one operation and one input.
 */
export class Changes {
  private checker: Typed.Checker;
  private scripts: ReadonlyMap<string, Script>;
  private outcomes = new Map<string, Outcome>();

  constructor(checker: Typed.Checker, scripts: ReadonlyMap<string, Script>) {
    this.checker = checker;
    this.scripts = scripts;
  }

  /** What a call does. A call that comes back to itself adds nothing. */
  outcomeOf(label: string, input: Value): Outcome {
    const key = `${label} ${JSON.stringify(input)}`;
    const known = this.outcomes.get(key);
    if (known) return known;

    this.outcomes.set(key, nothing);
    const script = this.scripts.get(label);
    const outcome = script ? new Walk(this.checker, this, script, input).outcome() : nothing;
    this.outcomes.set(key, outcome);
    return outcome;
  }
}

/** One walk of a `run`, in the order of the code, with the facts that hold at each place. */
class Walk {
  private checker: Typed.Checker;
  private app: Changes;
  private script: Script;
  private names: Names;
  private changes: Change[] = [];
  private locks: string[] = [];
  private held: string[] = [];
  private answers: Answers = new Map();
  private called = new Map<Node, Outcome>();
  /** Above 0 in a callback: its `return` is no answer of the operation. */
  private inner = 0;

  constructor(checker: Typed.Checker, app: Changes, script: Script, input: Value) {
    this.checker = checker;
    this.app = app;
    this.script = script;

    this.names = new Names(checker);
    const [, param] = functionOf(script.operation.run)?.parameters ?? [];
    if (param) this.names.bindInput(param.name, input);
  }

  outcome(): Outcome {
    const body = functionOf(this.script.operation.run)?.body;
    if (!body) return nothing;
    this.body(body, []);
    const { changes, locks, held, answers } = this;
    return { changes, locks, held, answers };
  }

  private body(body: ConciseBody, facts: Fact[]): void {
    if (!isBlock(body)) {
      this.visit(body, facts);
      return this.answer(body, facts);
    }

    const last = this.block(body.statements, facts);
    if (last) this.answered("null", last);
  }

  /** Walks statements in order: what holds after the last one, or none when one leaves. */
  private block(statements: readonly Statement[], facts: Fact[]) {
    const held = [...facts];
    for (const statement of statements) {
      const after = this.statement(statement, held);
      if (!after) return undefined;
      held.push(...after);
    }
    return held;
  }

  /** Walks one statement: the facts it adds for the next one, or none when it leaves. */
  private statement(node: Statement, facts: Fact[]): Fact[] | undefined {
    if (isIfStatement(node)) return this.branch(node, facts);
    if (isBlock(node)) return this.block(node.statements, facts) && [];
    if (isReturnStatement(node)) return this.gives(node, facts);
    if (isSwitchStatement(node)) return this.cases(node, facts);

    if (isTryStatement(node)) return this.tries(node, facts);
    if (isForOfStatement(node)) return this.loop(node, facts);
    return this.line(node, facts);
  }

  private line(node: Statement, facts: Fact[]) {
    this.visit(node, facts);
    const leaves = isThrowStatement(node) || isBreakStatement(node) || isContinueStatement(node);
    const raised = isExpressionStatement(node) && this.raises(node.expression);
    return leaves || raised ? undefined : this.returned(node);
  }

  private gives({ expression }: ReturnStatement, facts: Fact[]): undefined {
    if (expression) this.visit(expression, facts);
    this.answer(expression, facts);
  }

  private tries({ tryBlock, catchClause, finallyBlock }: TryStatement, facts: Fact[]) {
    const run = () => this.block(tryBlock.statements, facts);
    const stays = catchClause ? this.maybe(run) : run();
    if (catchClause) this.maybe(() => this.block(catchClause.block.statements, facts));
    if (finallyBlock) this.block(finallyBlock.statements, facts);
    return stays || catchClause ? [] : undefined;
  }

  /** After a call of an operation on its own line, what holds at each of its answers holds. */
  private returned(node: Statement): Fact[] {
    const ran = isVariableStatement(node)
      ? node.declarationList.declarations.map(({ initializer }) => initializer)
      : [isExpressionStatement(node) ? node.expression : undefined];
    return ran.flatMap((each) => {
      const answers = each && this.called.get(bare(each))?.answers;
      return answers ? [{ answers, kind: { but: [] } }] : [];
    });
  }

  /** `raise("Name")`: its type is `never`, so it gives no answer and nothing after it runs. */
  private raises(node: Expression) {
    const call = bare(node);
    if (!isCallExpression(call) || !isIdentifier(call.expression)) return false;
    return (this.checker.getTypeAtLocation(call).flags & TypeFlags.Never) !== 0;
  }

  private branch(node: IfStatement, facts: Fact[]): Fact[] | undefined {
    const { expression, thenStatement, elseStatement } = node;
    this.visit(expression, facts);
    const flag = this.names.flag(expression);
    if (flag === true) return this.statement(thenStatement, facts);
    if (flag === false) return this.otherwise(elseStatement, facts);

    const [yes, no] = [this.assume(expression, true), this.assume(expression, false)];
    const stays = this.maybe(() => this.statement(thenStatement, [...facts, ...yes]));
    const other = this.maybe(() => this.otherwise(elseStatement, [...facts, ...no]));
    if (stays && other) return [];
    return stays ? yes : other && no;
  }

  private otherwise(node: Statement | undefined, facts: Fact[]) {
    return node ? this.statement(node, facts) : [];
  }

  /** A clause that does not leave runs into the next one: that one holds for either word. */
  private cases({ expression, caseBlock }: SwitchStatement, facts: Fact[]): Fact[] {
    this.visit(expression, facts);
    let before: Fact[] | undefined;
    for (const clause of caseBlock.clauses) {
      const own = isCaseClause(clause) ? this.compare(expression, clause.expression, true) : [];
      const held = before ? eitherFact(before, own) : own;
      const after = this.maybe(() => this.block(clause.statements, [...facts, ...held]));
      before = after && held;
    }
    return [];
  }

  private loop(node: ForOfStatement, facts: Fact[]): Fact[] {
    this.visit(node.expression, facts);
    if (isVariableDeclarationList(node.initializer)) {
      const [each] = node.initializer.declarations;
      if (each) this.names.bind(each.name, { value: eachOf(this.names.value(node.expression)) });
    }
    this.maybe(() => this.statement(node.statement, facts));
    return [];
  }

  /** Walks an expression, or any node with no rule of its own, in the order of the code. */
  private visit(node: Node, facts: Fact[]): void {
    if (isVariableDeclaration(node)) return this.declares(node, facts);
    if (isArrowFunction(node) || isFunctionExpression(node)) return this.callback(node, facts);
    if (isConditionalExpression(node)) return this.either(node, facts);
    if (isLogical(node)) return this.both(node, facts);
    if (isBranching(node)) {
      this.statement(node, facts);
      return;
    }

    node.forEachChild((child) => {
      this.visit(child, facts);
    });
    this.acts(node, facts);
  }

  /** What a node does once its parts ran: a call of an operation, or a statement on a table. */
  private acts(node: Node, facts: Fact[]) {
    const label = isCallExpression(node) && this.script.sites.get(node);
    if (label) this.runs(node, label, facts);
    for (const step of this.script.steps.get(node) ?? []) this.step(step, facts);
  }

  private declares(node: VariableDeclaration, facts: Fact[]) {
    if (node.initializer) this.visit(node.initializer, facts);
    this.names.declare(node);
  }

  private either({ condition, whenTrue, whenFalse }: ConditionalExpression, facts: Fact[]) {
    this.visit(condition, facts);
    const flag = this.names.flag(condition);
    const side = (node: Expression, truth: boolean) => {
      this.maybe(() => this.visit(node, [...facts, ...this.assume(condition, truth)]));
    };
    if (flag !== false) side(whenTrue, true);
    if (flag !== true) side(whenFalse, false);
  }

  /** The right side of `&&` runs when the left one holds, and of `||` when it does not. */
  private both(node: BinaryExpression, facts: Fact[]) {
    this.visit(node.left, facts);
    this.maybe(() => this.visit(node.right, [...facts, ...this.assume(node.left, isAnd(node))]));
  }

  /** A callback's code runs with what holds where it is written. */
  private callback(fn: { body?: Node }, facts: Fact[]) {
    if (!fn.body) return;
    const { body } = fn;
    this.inner += 1;
    this.maybe(() =>
      isBlock(body) ? this.block(body.statements, facts) : this.visit(body, facts),
    );
    this.inner -= 1;
  }

  /** A call of an operation: what it does, with the facts that hold here. */
  private runs(node: CallExpression, label: string, facts: Fact[]) {
    const [options] = node.arguments;
    const input = options ? fieldOf(this.names.value(options), "input") : unseenValue;
    const done = this.app.outcomeOf(label, input);
    const here = checksOf(facts);
    for (const change of done.changes) {
      const checks = [...checksAfter(change.checks, this.held), ...here];
      this.changes.push({ ...change, checks, through: [label, ...change.through] });
    }

    if (!isSettled(node)) {
      this.called.set(node, { ...done, answers: answersAfter(done.answers, this.held) });
    }
    this.take(done.locks, done.held);
  }

  private take(locks: string[], held: string[]) {
    this.locks.push(...locks.filter((table) => !this.locks.includes(table)));
    this.held = [...new Set([...this.held, ...held])];
  }

  /** Walks code that may not run, or that ends its transaction: no lock in it holds after it. */
  private maybe<Result>(walk: () => Result) {
    const { held } = this;
    const result = walk();
    this.held = held;
    return result;
  }

  private step(step: Tables.Step, facts: Fact[]) {
    const { verb, table, at } = step;
    const chain = chainOf(at);
    const locks = verb === "read" ? chain.has("for") : verb !== "put";
    if (locks && this.inTransaction(at)) this.take([table], [table]);

    if (verb === "put") this.puts({ table, at, checks: checksOf(facts) }, chain);
    if (verb === "set" && chain.has("set")) {
      this.sets({ table, at, checks: checksOf(facts) }, chain);
    } else if (verb === "set") this.texts(step);
  }

  /** An update by SQL text: which columns, but no word. */
  private texts({ table, columns, at }: Tables.Step) {
    for (const column of columns) {
      const change = { table, column, at, to: [unseen], written: false, checks: [], through: [] };
      this.changes.push({ ...change, verb: "text" });
    }
  }

  private puts(write: Write, chain: Chain) {
    const [row] = chain.get("values") ?? [];
    const given = this.written(row);
    const left = row ? this.leftOut(write.at, given) : [];
    this.writes({ ...write, verb: "put" }, [...given, ...left]);

    const [upsert] = chain.get("onConflictDoUpdate") ?? [];
    const set = upsert && valueAt(upsert, "set");
    this.writes({ ...write, verb: "set" }, this.written(set));
  }

  /** The columns an insert does not give, and that its table has a word for. */
  private leftOut(insert: Node, given: Written[]) {
    const [table] = isCallExpression(insert) ? insert.arguments : [];
    const own = table ? defaultsOf(this.checker, table) : [];
    return own.filter(({ column }) => !given.some((each) => each.column === column));
  }

  private written(row: Expression | undefined) {
    return row ? writtenIn(this.checker, this.names, row) : [];
  }

  private sets(write: Write, chain: Chain) {
    const [where] = chain.get("where") ?? [];
    const [row] = chain.get("set") ?? [];
    const guards = where ? this.guards(where, write.table) : [];
    const checks = [...guards, ...write.checks];
    this.writes({ ...write, verb: "set", checks }, this.written(row));
  }

  private writes(change: Write & Pick<Change, "verb">, columns: Written[]) {
    for (const each of columns) this.changes.push({ ...change, ...each, through: [] });
  }

  /** What the `where` of a write asks of the columns of its table. */
  private guards(where: Expression, table: string): Check[] {
    const node = bare(where);
    if (!isCallExpression(node)) return [];
    const asks = ownSymbol(this.checker, node.expression)?.name ?? "";
    const each = () => node.arguments.map((test) => this.guards(test, table));
    if (asks === "and") return each().flat();
    if (asks === "or") return each().reduce(eitherWay);

    const truth = comparisons.get(asks);
    return truth === undefined ? [] : this.guard(node, table, truth);
  }

  /** `eq(pr.status, "draft")`. */
  private guard({ arguments: [read, given] }: CallExpression, table: string, truth: boolean) {
    const column = read && this.columnOf(read, table);
    if (column === undefined || !given) return [];
    return [{ column, pass: passed(this.names.words(given) ?? [unseen], truth), after: [], table }];
  }

  /** `pr.status` in a query: a column of this table. */
  private columnOf(read: Expression, table: string) {
    if (!isPropertyAccessExpression(read)) return undefined;
    return tableAt(this.checker, read.expression) === table ? read.name.text : undefined;
  }

  /** What holds when a test passes, or when it does not. */
  private assume(test: Expression, truth: boolean): Fact[] {
    const node = bare(test);
    if (isNot(node)) return this.assume(node.operand, !truth);
    if (isCallExpression(node)) return this.asksList(node, truth);
    if (isIdentifier(node)) return this.assumeNamed(node, truth);
    if (!isBinaryExpression(node)) return [];

    const asked = asksSame(node);
    if (asked !== undefined) return this.compare(node.left, node.right, asked === truth);
    if (!isLogical(node)) return [];
    const [left, right] = [this.assume(node.left, truth), this.assume(node.right, truth)];
    return isAnd(node) === truth ? [...left, ...right] : eitherFact(left, right);
  }

  /** `if (row)`: the answer is not null. `if (open)`: what `open` was made with. */
  private assumeNamed(name: Identifier, truth: boolean): Fact[] {
    const answers = this.answersOf(name);
    if (answers) return [{ answers, kind: passed(["null"], !truth) }];
    const made = this.names.madeBy(name);
    return made ? this.assume(made, truth) : [];
  }

  /** `words.includes(row.status)`, or `words.some((word) => word === row.status)`. */
  private asksList({ expression, arguments: [asked] }: CallExpression, truth: boolean): Fact[] {
    if (!isPropertyAccessExpression(expression) || !asked) return [];
    const each = eachOf(this.names.value(expression.expression));
    const method = expression.name.text;
    if (method === "includes") return this.checked(asked, each, truth) ?? [];
    return method === "some" && isArrowFunction(asked) ? this.asksSome(asked, each, truth) : [];
  }

  private asksSome({ parameters: [param], body }: ArrowFunction, each: Value, truth: boolean) {
    if (!param || isBlock(body)) return [];
    this.names.bind(param.name, { value: each });
    return this.assume(body, truth);
  }

  /** What `left === right` says, whichever side reads the row. */
  private compare(left: Expression, right: Expression, truth: boolean): Fact[] {
    return (
      this.checked(left, this.names.value(right), truth) ??
      this.checked(right, this.names.value(left), truth) ??
      []
    );
  }

  private checked(read: Expression, given: Value, truth: boolean): Fact[] | undefined {
    const words = wordsIn(given);
    if (!words?.length) return undefined;
    const pass = passed(words, truth);

    const node = bare(read);
    const answers = this.askedKind(node);
    if (answers) return [{ answers, kind: pass }];
    const column = this.names.column(node);
    return column === undefined ? undefined : [{ check: { column, pass, after: [...this.held] } }];
  }

  /** `answer.kind`: the answers it asks about. */
  private askedKind(node: Expression) {
    const isKind = isPropertyAccessExpression(node) && node.name.text === "kind";
    return isKind ? this.answersOf(node.expression) : undefined;
  }

  /** The answers of the operation call an expression holds, through a `const`. */
  private answersOf(expression: Expression): Answers | undefined {
    const node = bare(expression);
    if (!isIdentifier(node)) return this.called.get(node)?.answers;
    const made = this.names.madeBy(node);
    return made && this.answersOf(made);
  }

  /** What a `return` answers, and the checks on the way to it. */
  private answer(returned: Expression | undefined, facts: Fact[]): void {
    if (this.inner > 0) return;
    const node = returned && bare(returned);
    if (!node || isNothing(node)) return this.answered("null", facts);
    if (this.raises(node)) return;
    if (isConditionalExpression(node)) {
      this.answer(node.whenTrue, [...facts, ...this.assume(node.condition, true)]);
      this.answer(node.whenFalse, [...facts, ...this.assume(node.condition, false)]);
    } else if (isFallback(node)) {
      this.answer(node.left, facts);
      this.answer(node.right, facts);
    } else this.answeredBy(node, facts);
  }

  private answeredBy(node: Expression, facts: Fact[]) {
    const answers = this.answersOf(node);
    if (!answers) {
      for (const kind of kindsOf(this.names.value(node))) this.answered(kind, facts);
      return;
    }

    for (const kind of answers.keys()) {
      if (!mayBe(facts, answers, kind)) continue;
      this.answered(kind, [...facts, { answers, kind: { only: [kind] } }]);
    }
  }

  private answered(kind: string, facts: Fact[]) {
    this.answers.set(kind, [...(this.answers.get(kind) ?? []), checksOf(facts)]);
  }

  /**
   * A row lock holds until a transaction ends. Drizzle's transaction of a database with row locks
   * has both `rollback` and `execute`; SQLite's has no `execute`: it has one writer.
   */
  private inTransaction(at: Node) {
    const start = startOf(at);
    if (!start) return false;
    const type = this.checker.getTypeAtLocation(start);
    return ["rollback", "execute"].every((key) => type.getProperty(key));
  }
}
