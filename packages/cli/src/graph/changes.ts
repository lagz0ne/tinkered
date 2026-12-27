import type {
  ArrowFunction,
  BinaryExpression,
  Block,
  CallExpression,
  ConciseBody,
  ConditionalExpression,
  Expression,
  ForOfStatement,
  IfStatement,
  LabeledStatement,
  Node,
  ReturnStatement,
  Statement,
  SwitchStatement,
  TryStatement,
} from "typescript-api/ast";
import {
  isArrayLiteralExpression,
  isArrowFunction,
  isAwaitExpression,
  isBinaryExpression,
  isBlock,
  isBreakStatement,
  isCallExpression,
  isCaseClause,
  isConditionalExpression,
  isExpressionStatement,
  isForOfStatement,
  isFunctionDeclaration,
  isIdentifier,
  isIfStatement,
  isLabeledStatement,
  isObjectLiteralExpression,
  isPropertyAccessExpression,
  isReturnStatement,
  isSwitchStatement,
  isThrowStatement,
  isTryStatement,
  isVariableDeclaration,
  isVariableDeclarationList,
  isVariableStatement,
} from "typescript-api/ast/is";
import { TypeFlags } from "typescript-api/sync";
import type { Type } from "typescript-api/sync";

import { ownSymbol } from "@/core-code";
import { member } from "@/exits";
import { hashOf } from "@/hash";
import { isThenable, memberName, once } from "@/typed";
import type { Typed } from "@/typed";

import { Altered } from "./altered";
import { checksOf, eitherFact, eitherWay, kinds, mayBe, passed } from "./checks";
import type { Checks } from "./checks";
import { fileOf } from "./code";
import type { Code } from "./code";
import { unseen } from "./file";
import type { Flow } from "./flow";
import { distinct, eitherAt, nextAt, noLock, nowhere } from "./locks";
import type { Locks } from "./locks";
import { Names, asksSame, bare, valueIn } from "./names";
import { PlainSchemas } from "./plain-schema";
import { functionOf } from "./reader";
import type { Reading } from "./reading";
import { Reads } from "./reads";
import { Remains } from "./remains";
import {
  ands,
  chainOf,
  fallbacks,
  gatheredIn,
  isBranching,
  isCallback,
  isDoneHere,
  isLeaving,
  isNot,
  isNothing,
  isOneOf,
  isRepeating,
  isRunHere,
  isSentHere,
  isSettled,
  isShort,
  isUpsertText,
  isWaitedFor,
  labelOf,
  ors,
  settling,
  startOf,
  statementOf,
} from "./syntax";
import type { Syntax } from "./syntax";
import { tableAt } from "./tables";
import type { Tables } from "./tables";
import { keyText } from "./units";
import {
  eachOf,
  fieldOf,
  isList,
  mayBeNothing,
  oneOf,
  otherWord,
  readIn,
  sentAs,
  solid,
  sureWords,
  undefinedValue,
  unseenValue,
  wordsIn,
} from "./words";
import type { Words } from "./words";
import { anyColumn, defaultsOf, rowsIn } from "./written";
import type { Rows } from "./written";

export declare namespace Changes {
  /**
   * One write of a column: the words it writes, and the checks that hold there. A column that is
   * `?` is one the code does not name. A `text` is an update the graph reads no word of. `written`
   * is true when the words are in the code, not only in a type. `at` is its statement's place, and
   * `through` the operations called on the way to it, the first one first. `by` are the words it
   * writes for each word that the code read before, when that one says which.
   */
  type Change = {
    table: string;
    column: string;
    verb: "put" | "set" | "text";
    to: string[];
    written: boolean;
    by?: ByWord;
    checks: Checks.Check[];
    at: Code.Place;
    through: string[];
  };

  /** What a write puts in a column by the word it had: `others` for each word not in `words`. */
  type ByWord = { words: Record<string, string[]>; others: string[] };

  /**
   * What one call of an operation does, its own calls included. `locks` are the row locks where
   * it ends, and `begun` the orders of code that locks apart from it: a transaction that begins
   * and ends in it, or a function that runs later. `gives` is the value it answers.
   */
  type Outcome = {
    changes: Change[];
    locks: Locks.At;
    begun: string[][];
    answers: Checks.Answers;
    gives: Words.Value;
  };

  /**
   * The code of an operation as the walk reads it (`Reading.Script`): its function, its calls of
   * others, and the statements in it, each by its node.
   */
  type Script = {
    fn?: Syntax.Callback;
    sites: ReadonlyMap<Node, string>;
    steps: ReadonlyMap<Node, Tables.Step[]>;
    beside: readonly Reading.Step[];
  };

  /** What a call of an operation does when nothing is known of its input. */
  type Alone = { changes: Change[]; orders: string[][] };

  /**
   * That answer, and what it hangs on: the `files` it took code from, the file of each operation
   * on the way, by its label (`ops`), and what the app does to each of the `names` it asked about.
   * It holds while all of those are in the same `state`.
   */
  type Answer = Alone & { files: string[]; ops: string[]; names: Flow.Name[]; state: string };

  /** What a caller gives a call: its `input`, and the tables it holds locked. */
  type Given = { input: Words.Value; held: string[] };
}

/** Drizzle's comparisons of a column with words: `true` for the ones that let the words pass. */
const comparisons = new Map([
  ["eq", true],
  ["inArray", true],
  ["ne", false],
  ["notInArray", false],
]);

/** Drizzle's words that join tests, or turn one round. */
const joining = new Set(["and", "or", "not"]);

/** The methods that ask a list or a set whether it holds a word. */
const asking = new Set(["includes", "has"]);

const nothing: Changes.Outcome = {
  changes: [],
  locks: noLock,
  begun: [],
  answers: new Map(),
  gives: unseenValue,
};

/** A call by an address, or by code the graph has not: it says nothing. */
export const anyCall: Changes.Given = { input: unseenValue, held: [] };

/** The ways to call operations that are read apart in the walk of one call. */
const mostWays = 1000;

/** The items of a list in the code that are read one by one. */
const mostItems = 12;

type Write = Pick<Changes.Change, "table" | "checks"> & { at: Node };

/**
 * One way to call an operation, and what it does then. `ways` are those that its walk took, and
 * theirs. It `isCut` when it came back to an operation on the way to it: from some other place, it
 * would do more. `asked` are the names its own walk asked about, and `files` those it has code of.
 */
type Way = {
  label: string;
  outcome: Changes.Outcome;
  ways: Set<Way>;
  isCut: boolean;
  asked: ReadonlySet<Flow.Name>;
  files: ReadonlySet<string>;
};

/**
 * Reads the calls of an app's operations as one transaction each: which words each write puts in
 * a column, from which words, and which tables it locks (ADR 0219). A call of an operation is
 * read with the words and the locks the caller gives, so one result holds for one operation and
 * one `Given`.
 */
export class Changes {
  private app: Altered.App;
  private names: Names.App;
  private altered: Altered;
  private scripts: ReadonlyMap<string, Reading.Script>;
  /** What each operation does, by its label and the `Given` of the call. */
  private known = new Map<string, Way>();
  /** The ways that are walked now, each one called by the one before it. */
  private open: Way[] = [];

  constructor(app: Altered.App, scripts: ReadonlyMap<string, Reading.Script>) {
    this.app = app;
    this.scripts = scripts;
    this.altered = new Altered(app, runsOf(scripts));
    const { checker } = app;
    this.names = {
      checker,
      altered: this.altered,
      remains: new Remains(checker),
      schemas: new PlainSchemas(checker, app.code.trace),
    };
  }

  /** Whether an operation gets a `rawInput` as a call sends it: its schema changes no word. */
  hasPlainInput(label: string) {
    const input = this.optionsOf(label)?.properties.find(
      (each) => keyText(memberName(each)) === "input",
    );
    const schema = input && valueIn(input);
    return schema !== undefined && this.names.schemas.has(schema);
  }

  private optionsOf(label: string) {
    const place = this.scripts.get(label)?.options;
    const options = place === undefined ? undefined : this.app.code.nodeAt(place);
    return options && isObjectLiteralExpression(options) ? options : undefined;
  }

  /** The code of an operation by its nodes: it is read only when no kept answer has it. */
  private scriptOf = once((label: string): Changes.Script | undefined => {
    const script = this.scripts.get(label);
    if (!script) return undefined;

    const { code } = this.app;
    const run = this.runOf(label);
    return {
      fn: run && functionOf(run),
      sites: new Map(
        script.sites.flatMap(({ at, label: to }) => {
          const node = code.nodeAt(at);
          return node ? [[node, to] as const] : [];
        }),
      ),
      steps: stepsBy(code, script.steps),
      beside: script.beside,
    };
  });

  private runOf(label: string) {
    const options = this.optionsOf(label);
    return options && member(options, "run");
  }

  /** What an operation does when the graph knows nothing of its input. */
  readonly aloneOf = once((label: string): Changes.Alone => {
    const script = this.scripts.get(label);
    if (!script) return { changes: [], orders: [] };
    return this.app.kept.check(fileOf(script.options), ({ alone }) => alone, label, {
      read: () => this.answerOf(label),
      stateOf: (last) => this.stateOf(last),
    });
  });

  private answerOf(label: string): Changes.Answer {
    const { changes, locks, begun } = this.outcomeOf(label, anyCall);
    const way = this.knownAs(label, anyCall);
    const ways = way && this.app.kept.isKept ? [way, ...way.ways] : [];

    const each = (itemsOf: (way: Way) => Iterable<string>) =>
      [...new Set(ways.flatMap((one) => [...itemsOf(one)]))].sort();
    const on = {
      files: each(({ files }) => files),
      ops: each((one) => [one.label, ...this.callsOf(one.label)]),
      names: each(({ asked }) => asked),
    };
    return { changes, orders: [...locks.orders, ...begun], ...on, state: this.stateOf(on) };
  }

  private callsOf(label: string) {
    return this.scripts.get(label)?.sites.map((site) => site.label) ?? [];
  }

  private stateOf({ files, ops, names }: Pick<Changes.Answer, "files" | "ops" | "names">) {
    const { kept } = this.app;
    const owners = ops.map((label) => {
      const script = this.scripts.get(label);
      return script ? fileOf(script.options) : "";
    });

    const lines = [...new Set(owners)].flatMap((path) => [...kept.ownFilesOf(path)]);
    const said = names.map((name) => this.altered.saidOf(name));
    return hashOf([kept.stateOf([...files, ...lines]), ...owners, ...said].join("\n"));
  }

  /**
   * What a call does. A call that comes back to an operation on the way to it adds nothing. After
   * `mostWays` ways below one call, each new one is read as a call that says nothing: calls two by
   * two, many levels deep, would take minutes. So what a call does hangs on that call alone, and
   * not on what was read before it.
   */
  outcomeOf(label: string, asked: Changes.Given): Changes.Outcome {
    const script = this.scriptOf(label);
    if (!script) return nothing;
    const back = this.open.findIndex((each) => each.label === label);
    if (back >= 0) return this.cutAt(back);

    const given = this.isTooFar(label, asked) ? anyCall : asked;
    const way = this.knownAs(label, given) ?? this.walked(label, script, given);
    const above = this.open.at(-1);
    if (above) for (const each of [way, ...way.ways]) above.ways.add(each);
    return way.outcome;
  }

  /** Whether the call around this one has `mostWays` already, and this way is new to it. */
  private isTooFar(label: string, asked: Changes.Given) {
    const ways = this.open.at(-1)?.ways;
    const known = this.knownAs(label, asked);
    return ways !== undefined && ways.size >= mostWays && !(known && ways.has(known));
  }

  /** Each way between an operation and the call that comes back to it is cut. */
  private cutAt(back: number) {
    for (const way of this.open.slice(back + 1)) way.isCut = true;
    return nothing;
  }

  /** A way that was walked before, when it is the same from here. */
  private knownAs(label: string, given: Changes.Given) {
    const known = this.known.get(keyOfWay(label, given));
    const labels = new Set([...(known?.ways ?? [])].map((each) => each.label));
    const isSame = !this.open.some((each) => labels.has(each.label));
    return known && isSame ? known : this.known.get(this.cutKeyOf(label, given));
  }

  private cutKeyOf(label: string, given: Changes.Given) {
    const from = this.open.map((each) => each.label).sort();
    return `${keyOfWay(label, given)} ${from.join()}`;
  }

  private walked(label: string, script: Changes.Script, given: Changes.Given) {
    const cutKey = this.cutKeyOf(label, given);
    const asked = new Set<Flow.Name>();
    const files = new Set<string>();
    const way: Way = { label, outcome: nothing, ways: new Set(), isCut: false, asked, files };
    const { asked: outer } = this.altered;

    this.altered.asked = asked;
    this.open.push(way);
    const walk = new Walk(this.names, this, this.app.code, script);
    way.outcome = this.app.code.trace.of(files, () => walk.outcome(given));
    this.open.pop();
    this.altered.asked = outer;

    this.known.set(way.isCut ? cutKey : keyOfWay(label, given), way);
    return way;
  }
}

const keyOfWay = (label: string, given: Changes.Given) => `${label} ${JSON.stringify(given)}`;

/** The function of each `run`, and the places of its calls. */
function runsOf(scripts: ReadonlyMap<string, Reading.Script>): Altered.Runs {
  const calls = new Map([...scripts.keys()].map((label) => [label, new Array<Code.Place>()]));
  for (const { at, label, isCall } of [...scripts.values()].flatMap(({ sites }) => sites)) {
    if (isCall) calls.get(label)?.push(at);
  }
  return new Map(
    [...scripts].flatMap(([label, { fn }]) => (fn ? [[fn, calls.get(label) ?? []] as const] : [])),
  );
}

/** Each statement of a run by its call: a call of SQL text may do more than one thing. */
function stepsBy(code: Code, steps: readonly Reading.Step[]): Changes.Script["steps"] {
  const byCall = new Map<Node, Tables.Step[]>();
  for (const step of steps) {
    const at = code.nodeAt(step.at);
    if (at) byCall.set(at, [...(byCall.get(at) ?? []), { ...step, at }]);
  }
  return byCall;
}

/**
 * Each change once: two calls that send the same thing make the same ones. Those of an operation
 * that the walk came to once (`called`) are each there once already, and they are most of them.
 */
function eachOnce(changes: readonly Changes.Change[], called: ReadonlyMap<string, number>) {
  const seen = new Set<string>();
  return changes.filter((change) => {
    const [callee] = change.through;
    if (callee !== undefined && called.get(callee) === 1) return true;
    const text = JSON.stringify(change);
    return !seen.has(text) && seen.add(text);
  });
}

/** One walk of a `run`, in the order of the code, with the facts that hold at each place. */
class Walk {
  private checker: Typed.Checker;
  private app: Changes;
  private code: Code;
  private script: Changes.Script;
  private names: Names;
  private reads: Reads;
  private changes: Changes.Change[] = [];
  private begun: string[][] = [];
  private answers: Checks.Answers = new Map();
  private gives: Words.Value[] = [];
  private called = new Map<Node, Checks.Answers>();
  /** How many times the walk came to a call of each operation. */
  private times = new Map<string, number>();
  /** The steps of a statement that acts when its last call does. */
  private waiting = new Map<Node, Tables.Step[]>();
  private locks = noLock;
  /** The locks where the code leaves a block: at a `return`, or at a `break` by its label. */
  private left = new Map<string, Locks.At>();
  /** The locks where the code may fail, for the `catch` around it. */
  private failed = nowhere;
  /** Above 0 in a callback: its `return` is no answer of the operation. */
  private inner = 0;

  constructor(names: Names.App, app: Changes, code: Code, script: Changes.Script) {
    this.checker = names.checker;
    this.app = app;
    this.code = code;
    this.script = script;

    this.names = new Names(names);
    this.reads = new Reads(this.checker, this.names);
  }

  outcome({ input, held }: Changes.Given): Changes.Outcome {
    const { fn } = this.script;
    if (!fn?.body) return nothing;
    const [, param] = fn.parameters;
    const given: Words.Value = { kind: "record", fields: { input }, rest: unseenValue };
    if (param) this.names.give(param, given);

    this.locks = { ...noLock, held };
    this.body(fn.body, []);
    for (const step of this.script.beside) {
      if (step.verb === "set") this.texts(step);
      if (step.verb === "put") this.unread(step, "put");
    }

    const locks = eitherAt(this.locks, this.taken("return"));
    return {
      changes: eachOnce(this.changes, this.times),
      locks,
      begun: distinct(this.begun),
      answers: this.answers,
      gives: oneOf(this.gives),
    };
  }

  private body(body: ConciseBody, facts: Checks.Fact[]): void {
    if (!isBlock(body)) {
      this.visit(body, facts);
      return this.answer(body, facts);
    }

    const last = this.block(body.statements, facts);
    if (last) this.answer(undefined, last);
  }

  /** The locks at each place that leaves by a key, once. */
  private taken(key: string) {
    const at = this.left.get(key) ?? nowhere;
    this.left.delete(key);
    return at;
  }

  private leave(key: string, at = this.locks) {
    this.left.set(key, eitherAt(this.left.get(key) ?? nowhere, at));
  }

  /** Walks statements in order: what holds after the last one, or none when one leaves. */
  private block(statements: readonly Statement[], facts: Checks.Fact[]) {
    for (const each of statements) {
      if (isFunctionDeclaration(each)) this.apart(() => this.inside(each, []));
    }

    const held = [...facts];
    for (const statement of statements) {
      const after = this.statement(statement, held);
      if (!after) return undefined;
      held.push(...after);
    }
    return held;
  }

  /** Walks one statement: the facts it adds for the next one, or none when it leaves. */
  private statement(node: Statement, facts: Checks.Fact[]): Checks.Fact[] | undefined {
    if (isIfStatement(node)) return this.branch(node, facts);
    if (isBlock(node)) return this.block(node.statements, facts) && [];
    if (isReturnStatement(node)) return this.returns(node, facts);
    if (isSwitchStatement(node)) return this.cases(node, facts);

    if (isTryStatement(node)) return this.tries(node, facts);
    if (isForOfStatement(node)) return this.loop(node, facts);
    return this.line(node, facts);
  }

  private line(node: Statement, facts: Checks.Fact[]) {
    if (isFunctionDeclaration(node)) return [];
    if (isLabeledStatement(node)) return this.labelled(node, facts);
    if (isLeaving(node)) return this.leaves(node, facts);

    this.visit(node, facts);
    if (!isExpressionStatement(node) || !this.raises(node.expression)) return this.answered(node);
    this.fails();
    return undefined;
  }

  /** The code goes no further here, but to a `catch`. */
  private fails() {
    this.failed = eitherAt(this.failed, this.locks);
    this.locks = nowhere;
  }

  private returns({ expression }: ReturnStatement, facts: Checks.Fact[]): undefined {
    if (expression) this.visit(expression, facts);
    this.answer(expression, facts);

    if (expression && this.raises(expression)) this.fails();
    else this.leave("return");
    this.locks = nowhere;
  }

  private leaves(node: Syntax.Leaving, facts: Checks.Fact[]): undefined {
    if (isThrowStatement(node)) {
      this.visit(node.expression, facts);
      this.fails();
    } else this.leave(keyOf(isBreakStatement(node) ? "break" : "continue", node.label?.text));
    this.locks = nowhere;
  }

  private labelled({ label, statement }: LabeledStatement, facts: Checks.Fact[]) {
    this.statement(statement, facts);
    this.locks = eitherAt(this.locks, this.taken(keyOf("break", label.text)));
    return [];
  }

  /**
   * The `catch` runs with the locks of any place that may fail, and the `finally` after each way
   * out of them: at the end, by a `return`, or by a failure.
   */
  private tries({ tryBlock, catchClause, finallyBlock }: TryStatement, facts: Checks.Fact[]) {
    const { locks: before, left: outer, failed: above } = this;
    this.left = new Map();
    this.failed = before;
    this.block(tryBlock.statements, facts);
    if (catchClause) {
      const { locks: after, failed } = this;
      this.locks = { orders: failed.orders, held: before.held };
      this.block(catchClause.block.statements, facts);
      this.locks = eitherAt(after, this.locks);
    }

    const { locks: end, left, failed } = this;
    const last = finallyBlock ? this.lastly(finallyBlock, before.held, facts) : noLock;
    this.left = outer;
    for (const [key, at] of left) this.leave(key, nextAt(at, last));
    this.failed = eitherAt(above, nextAt(failed, last));
    this.locks = nextAt(end, last);
    return this.locks.orders.length ? [] : undefined;
  }

  /** The locks of a `finally` alone: it runs after each way out of its `try`. */
  private lastly({ statements }: Block, held: string[], facts: Checks.Fact[]) {
    this.locks = { ...noLock, held };
    this.block(statements, facts);
    return this.locks;
  }

  /** After a call of an operation on its own line, what holds at each of its answers holds. */
  private answered(node: Statement): Checks.Fact[] {
    const ran = isVariableStatement(node)
      ? node.declarationList.declarations.map(({ initializer }) => initializer)
      : [isExpressionStatement(node) ? node.expression : undefined];
    return ran.flatMap((each) => {
      const answers = each && this.called.get(bare(each));
      return answers ? [{ answers, kind: { but: [] } }] : [];
    });
  }

  /**
   * `raise("Name")`: its type is `never`, so it gives no answer and nothing after it runs. What
   * the code waits for is a promise.
   */
  private raises(node: Expression) {
    const call = isAwaitExpression(node) ? node : bare(node);
    if (!isCallExpression(call)) return false;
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
    const { locks: before } = this;
    const outer = this.taken(keyOf("break"));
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
    const after = eitherAt(this.locks, this.taken(keyOf("break")));
    this.locks = isWhole ? after : eitherAt(before, after);
    this.leave(keyOf("break"), outer);
    return [];
  }

  private loop(node: ForOfStatement, facts: Checks.Fact[]): Checks.Fact[] {
    this.visit(node.expression, facts);
    const list = this.names.value(node.expression);
    const [each] = isVariableDeclarationList(node.initializer) ? node.initializer.declarations : [];
    this.turns(() => {
      this.eachItem(list, each, () => void this.statement(node.statement, facts));
    }, labelOf(node));
    return [];
  }

  /** Walks code for one item of a list: for each one the code spells out, or else for any. */
  private eachItem(list: Words.Value, item: Names.Named | undefined, walk: () => void) {
    const isShown = list.kind === "list" && !list.rest && list.items.length <= mostItems;
    const items = isShown ? list.items : [eachOf(list)];
    this.ways(
      ...items.map((value) => () => {
        if (item) this.names.give(item, value);
        walk();
      }),
    );
  }

  /** Walks an expression, or any node with no rule of its own, in the order of the code. */
  private visit(node: Node, facts: Checks.Fact[]): void {
    if (isCallback(node)) return this.callback(node, facts);
    if (isConditionalExpression(node)) return this.either(node, facts);
    if (isShort(node)) return this.both(node, facts);
    if (isBranching(node) || isLeaving(node)) {
      this.statement(node, facts);
      return;
    }

    if (isRepeating(node)) return this.turns(() => this.parts(node, facts), labelOf(node));
    if (isCallExpression(node)) return this.call(node, facts);
    this.parts(node, facts);
    this.acts(node, facts);
  }

  private call(node: CallExpression, facts: Checks.Fact[]) {
    const scope = this.scopeOf(node);
    if (scope) return this.begins(node, scope, facts);

    const gathered = isSentHere(node) ? gatheredIn(node) : undefined;
    if (gathered) return this.gathers(gathered, facts);
    this.parts(node, facts);
    this.acts(node, facts);
  }

  /**
   * `await Promise.all([…])`: its queries go to the database in their order, and a call of an
   * operation runs between them. What each of them locks is held after all of them.
   */
  private gathers(all: readonly Expression[], facts: Checks.Fact[]) {
    const { locks: before } = this;
    let queue = before;
    const ends = all.map((each) => {
      const isQuery = this.isQuery(bare(each));
      this.locks = isQuery ? queue : before;
      this.visit(each, facts);
      if (isQuery) queue = this.locks;
      return this.locks;
    });
    const orders = distinct([before, ...ends].flatMap((end) => end.orders));
    this.locks = { orders, held: [...new Set([before, ...ends].flatMap((end) => end.held))] };
  }

  /** Whether an expression is a statement of drizzle, and no promise made from one. */
  private isQuery(node: Expression) {
    const start = startOf(node);
    if (!start || !this.isTransaction(start) || !isCallExpression(node)) return false;
    const { expression } = node;
    return isPropertyAccessExpression(expression) && !settling.includes(expression.name.text);
  }

  private parts(node: Node, facts: Checks.Fact[]) {
    node.forEachChild((child) => {
      this.visit(child, facts);
    });
  }

  /** What a node does once its parts ran: a name, a call of an operation, or a statement. */
  private acts(node: Node, facts: Checks.Fact[]) {
    if (isVariableDeclaration(node)) return this.names.declare(node);
    const label = isCallExpression(node) && this.script.sites.get(node);
    if (label) this.runs(node, label, facts);

    const own = this.script.steps.get(node);
    if (own) this.waits(chainOf(node).end, own);
    const steps = this.waiting.get(node);
    if (steps) return this.sends(node, steps, facts);
    const rows = this.reads.sent(node, this.locks.held);
    if (rows) this.names.gave(node, rows);
  }

  private waits(end: Node, steps: readonly Tables.Step[]) {
    this.waiting.set(end, [...(this.waiting.get(end) ?? []), ...steps]);
  }

  /** A statement goes to the database: its locks, what it reads, and what it writes. */
  private sends(end: Node, steps: readonly Tables.Step[], facts: Checks.Fact[]) {
    this.waiting.delete(end);
    for (const step of steps) this.step(step, facts);
    this.names.gave(end, this.reads.rows(steps, this.locks.held));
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
   * A callback that runs where it is written, for the items of a list or for a promise, runs with
   * what holds there. One that nothing waits for goes on between the code after it, so its locks
   * stand apart.
   */
  private callback(fn: Syntax.Callback, facts: Checks.Fact[]) {
    if (!isRunHere(fn)) return this.apart(() => this.inside(fn, facts));
    const { list, item } = this.sentTo(fn);
    const walk = () => {
      this.turns(() => this.eachItem(list, item, () => this.inside(fn, facts)));
    };
    if (isDoneHere(fn)) walk();
    else this.apart(walk);
  }

  /** What a callback runs for: the items of a list, or the one value a promise gives. */
  private sentTo(fn: Syntax.Callback) {
    const { parent, parameters } = fn;
    const [first, second] = parameters;
    if (!isCallExpression(parent) || !isPropertyAccessExpression(parent.expression)) {
      return { list: unseenValue, item: first };
    }
    const { name, expression } = parent.expression;
    if (name.text.startsWith("reduce")) return { list: this.names.value(expression), item: second };
    if (!settling.includes(name.text)) return { list: this.names.value(expression), item: first };

    const isDone = name.text === "then" && parent.arguments[0] === fn;
    const value = isDone ? this.names.value(expression) : unseenValue;
    return { list: { kind: "list" as const, items: [value] }, item: first };
  }

  /** Code that runs later, or at each call of its name: no lock is sure in it. */
  private apart(walk: () => void) {
    const { locks, left, failed } = this;
    this.locks = noLock;
    this.left = new Map();

    walk();
    this.begun.push(...this.locks.orders);
    this.locks = locks;
    this.left = left;
    this.failed = failed;
  }

  private inside({ body }: Syntax.Callback, facts: Checks.Fact[]) {
    if (!body) return;

    this.inner += 1;
    if (isBlock(body)) this.block(body.statements, facts);
    else this.visit(body, facts);
    this.inner -= 1;
    this.locks = eitherAt(this.locks, this.taken("return"));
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

  /** Walks code that runs any number of times: two turns say each pair that more turns give. */
  private turns(walk: () => void, label?: string) {
    const { locks: before, left: outer, failed: above } = this;
    this.locks = { ...noLock, held: before.held };
    this.left = new Map();
    this.failed = nowhere;
    walk();

    const goesOn = [
      this.locks,
      this.taken(keyOf("continue")),
      this.taken(keyOf("continue", label)),
    ];
    const turn = goesOn.reduce(eitherAt);
    const once = eitherAt(before, nextAt(before, turn));
    const broke = nextAt(once, this.taken(keyOf("break")));
    this.locks = eitherAt(eitherAt(once, nextAt(once, turn)), broke);

    const { left, failed } = this;
    this.left = outer;
    for (const [key, at] of left) this.leave(key, nextAt(once, at));
    this.failed = eitherAt(above, nextAt(once, failed));
  }

  /** `db.transaction(async (tx) => { … })` is `new`; one of a transaction is a part of it. */
  private scopeOf(node: CallExpression): "new" | "part" | undefined {
    if (!isPropertyAccessExpression(node.expression)) return undefined;
    const { name, expression } = node.expression;
    if (name.text !== "transaction") return undefined;
    return this.isTransaction(expression) ? "part" : "new";
  }

  /** The locks of a transaction end with it. When a part of one fails, its locks end too. */
  private begins(node: Node, scope: "new" | "part", facts: Checks.Fact[]) {
    if (scope === "new") return this.apart(() => this.parts(node, facts));
    const { locks: before, failed } = this;
    this.parts(node, facts);
    this.failed = eitherAt(failed, before);
  }

  /** A call of an operation: what it does, with the facts that hold here. */
  private runs(node: CallExpression, label: string, facts: Checks.Fact[]) {
    const [options] = node.arguments;
    const { held } = this.locks;
    const input = options ? this.inputOf(this.names.value(options), label) : unseenValue;
    const done = this.app.outcomeOf(label, { input, held });
    this.times.set(label, (this.times.get(label) ?? 0) + 1);

    const here = checksOf(facts);
    for (const change of done.changes) {
      const checks = [...change.checks, ...here];
      this.changes.push({ ...change, checks, through: [label, ...change.through] });
    }
    this.begun.push(...done.begun);
    if (!isSettled(node)) this.names.gave(node, done.gives);
    this.locksOf(node, done);
  }

  /** What an operation gets: the `input` of a call, or else its `rawInput` by way of its schema. */
  private inputOf(given: Words.Value, label: string): Words.Value {
    const [input, raw] = [fieldOf(given, "input"), fieldOf(given, "rawInput")];
    if (raw.kind === "nothing" || !mayBeNothing(input)) return sentAs(input);
    return input.kind === "nothing" && this.app.hasPlainInput(label) ? sentAs(raw) : unseenValue;
  }

  /**
   * The locks of a call of an operation. After one that may fail and go on, none of them is sure.
   * One that nothing waits for runs between the code after it, so its orders stand apart.
   */
  private locksOf(node: CallExpression, { locks, answers }: Changes.Outcome) {
    const after = nextAt(this.locks, locks);
    this.failed = eitherAt(this.failed, after);
    if (!isSettled(node) && (isWaitedFor(node) || !this.isPromise(node))) {
      this.called.set(node, answers);
      this.locks = after;
    } else if (isWaitedFor(node, ["then", "catch", "finally"])) {
      const { orders } = eitherAt(this.locks, after);
      this.locks = { orders, held: this.locks.held };
    } else this.begun.push(...after.orders);
  }

  private isPromise(node: Expression) {
    return isThenable(this.checker.getTypeAtLocation(node));
  }

  private step(step: Tables.Step, facts: Checks.Fact[]) {
    const { verb, table, at } = step;
    const chain = chainOf(at);
    const { calls } = chain;
    this.locksRow(step, chain);

    const write = { table, at, checks: checksOf(facts) };
    if (verb === "put") this.puts(step, write, calls);
    if (verb === "set" && calls.has("set")) this.sets(write, calls);
    else if (verb === "set") this.texts(this.placed(step));
  }

  private placed(step: Tables.Step): Reading.Step {
    return { ...step, at: this.code.placeOf(step.at) };
  }

  /**
   * The row lock of a statement: of an update, a delete, a `select … for update`, or an insert
   * that updates the row that is there.
   */
  private locksRow({ verb, table, at }: Tables.Step, { calls, end }: Syntax.Chain) {
    const clause = calls.get("for");
    const isUpsert = calls.has("onConflictDoUpdate") || isUpsertText(at);
    const may = { read: this.isOfTable(clause, table), put: isUpsert, set: true, drop: true };
    if (!may[verb] || !isSentHere(end) || !this.inTransaction(at)) return;

    const isSure = verb === "read" ? this.isHolding(clause) : verb !== "put";
    const held = isSure && isWaitedFor(end) ? [table] : [];
    this.locks = nextAt(this.locks, { orders: [[table]], held });
    this.failed = eitherAt(this.failed, this.locks);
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
    if (!options) return true;
    const of = this.names.codeAt(options, "of");
    if (!of) return this.names.isShown(options);

    const tables = isArrayLiteralExpression(of) ? [...of.elements] : [of];
    return tables.some((each) => tableAt(this.checker, each) === table);
  }

  /** An update the graph reads no word of: by SQL text, or with a `set` in some other place. */
  private texts(step: Reading.Step) {
    for (const column of step.columns.length ? step.columns : [unseen]) {
      this.unread(step, "text", column);
    }
  }

  private unread({ table, at }: Reading.Step, verb: Changes.Change["verb"], column = unseen) {
    const change = { table, column, at, to: [unseen], written: false, checks: [], through: [] };
    this.changes.push({ ...change, verb });
  }

  private puts(step: Tables.Step, write: Write, calls: Syntax.Chain["calls"]) {
    const [value] = calls.get("values") ?? [];
    const rows = value ? rowsIn(this.checker, this.names, value) : [[anyColumn]];
    for (const row of rows) {
      const left = value ? this.leftOut(write.at, row) : [];
      this.writes({ ...write, verb: "put" }, [...row, ...left]);
    }

    const [upsert] = calls.get("onConflictDoUpdate") ?? [];
    if (upsert) this.upserts(step, write, this.names.codeAt(upsert, "set"));
    else if (isUpsertText(write.at)) this.texts(this.placed(step));
  }

  private upserts(step: Tables.Step, write: Write, set: Expression | undefined) {
    if (!set) return this.texts(this.placed(step));
    this.updates(write, set);
  }

  /** The columns an insert may leave out, and that its table has a word for. */
  private leftOut(insert: Node, row: Rows.Column[]) {
    const [table] = isCallExpression(insert) ? insert.arguments : [];
    const own = table ? defaultsOf(this.checker, this.names, table) : [];
    return own.filter(({ column }) => !row.some((each) => each.column === column && each.sure));
  }

  private sets(write: Write, calls: Syntax.Chain["calls"]) {
    const [where] = calls.get("where") ?? [];
    const [value] = calls.get("set") ?? [];
    const guards = where ? this.guards(where, write.table) : [];

    if (value) this.updates({ ...write, checks: [...guards, ...write.checks] }, value);
  }

  private updates(write: Write, value: Expression) {
    const rows = rowsIn(this.checker, this.names, value);
    for (const row of rows) {
      const columns = row.map((each) => {
        const isOne = rows.length === 1 && each.sure && each.to.length === 1;
        return { ...each, by: isOne ? undefined : this.pickedBy(write, each.column, value) };
      });
      this.writes({ ...write, verb: "set" }, columns);
    }
  }

  /** `row.status === "a" ? "b" : "c"`: what a write puts in a column for each word it had. */
  private pickedBy({ table, checks }: Write, column: string, value: Expression) {
    if (column === unseen) return undefined;
    const own = checks.filter((check) => check.column === column);
    const asked = new Set(own.flatMap(({ pass }) => ("only" in pass ? pass.only : pass.but)));
    const wordsBy = (word: string) => {
      const names = this.names.supposing({ table, column, word, asked });
      const all = rowsIn(this.checker, names, value).flat();
      return [...new Set(all.flatMap((each) => (each.column === column ? each.to : [])))];
    };

    const others = wordsBy(otherWord);
    const words: Changes.ByWord["words"] = {};
    for (const word of asked) words[word] = wordsBy(word);
    return { words, others };
  }

  private writes(
    change: Write & Pick<Changes.Change, "verb">,
    columns: Array<Rows.Column & Pick<Changes.Change, "by">>,
  ) {
    const at = this.code.placeOf(change.at);
    for (const { column, to, written, by } of columns) {
      this.changes.push({ ...change, at, column, to, written, by, through: [] });
    }
  }

  /** What the `where` of a write asks of the columns of its table, or of its opposite. */
  private guards(where: Expression, table: string, truth = true): Checks.Check[] {
    const node = this.names.codeOf(where);
    if (!isCallExpression(node)) return [];

    const asks = ownSymbol(this.checker, node.expression)?.name ?? "";
    const lets = comparisons.get(asks);
    if (lets !== undefined) return this.guard(node, table, lets === truth);
    return joining.has(asks) ? this.joined(node, asks, table, truth) : [];
  }

  /** `and(…)`, `or(…)` and `not(…)`: an `undefined` among the tests says nothing. */
  private joined(node: CallExpression, asks: string, table: string, truth: boolean) {
    const [one = [], ...others] = node.arguments
      .filter((test) => !isNothing(test))
      .map((test) => this.guards(test, table, (asks !== "not") === truth));
    const isBoth = (asks === "and") === truth;
    return isBoth ? [...one, ...others.flat()] : others.reduce(eitherWay, one);
  }

  /** `eq(pr.status, "draft")`. A guard with a word the graph cannot read lets `?` through. */
  private guard({ arguments: [read, given] }: CallExpression, table: string, truth: boolean) {
    const column = read && this.columnOf(read, table);
    if (column === undefined || !given) return [];

    const words = truth ? this.names.words(given) : sureWords(this.names.value(given));
    const pass = passed(words?.length ? words : [unseen], truth);
    const isAsRead = readIn(this.names.value(given))?.column === column;
    return [{ table, column, pass, after: [], isWhere: true, isAsRead }];
  }

  /** `pr.status` in a query: a column of this table, and not of another row by `alias(pr, …)`. */
  private columnOf(read: Expression, table: string) {
    const node = bare(read);
    if (!isPropertyAccessExpression(node)) return undefined;
    const made = this.names.codeOf(node.expression);
    if (isCallExpression(made) && this.isAlias(made)) return undefined;
    return tableAt(this.checker, node.expression) === table ? node.name.text : undefined;
  }

  /** `alias(pr, "other")`, by any name that the app imports it with. */
  private isAlias({ expression }: CallExpression) {
    const name = isPropertyAccessExpression(expression) ? expression.name : expression;
    return ownSymbol(this.checker, name)?.name === "alias";
  }

  /** What holds when a test passes, or when it does not. */
  private assume(test: Expression, truth: boolean): Checks.Fact[] {
    const node = bare(test);
    if (isNot(node)) return this.assume(node.operand, !truth);
    if (isBinaryExpression(node)) return this.assumeBoth(node, truth);

    const answers = this.answersOf(node);
    if (answers) return [{ answers, kind: passed([kinds.empty], !truth) }];
    if (isCallExpression(node)) return this.asksList(node, truth);
    const made = isIdentifier(node) ? this.names.madeBy(node) : undefined;
    return made ? this.assume(made, truth) : [];
  }

  private assumeBoth(node: BinaryExpression, truth: boolean) {
    const asked = asksSame(node);
    if (asked !== undefined) return this.compare(node.left, node.right, asked === truth);
    if (!isOneOf(node, [...ands, ...ors])) return [];
    const [left, right] = [this.assume(node.left, truth), this.assume(node.right, truth)];
    return isOneOf(node, ands) === truth ? [...left, ...right] : eitherFact(left, right);
  }

  /** `words.includes(row.status)`, or `words.some((word) => word === row.status)`. */
  private asksList({ expression, arguments: [asked] }: CallExpression, truth: boolean) {
    if (!isPropertyAccessExpression(expression) || !asked) return [];
    const list = this.names.value(expression.expression);
    if (!isList(list)) return [];

    const { text: method } = expression.name;
    if (asking.has(method)) return this.checked(asked, list, truth) ?? [];
    return method === "some" && isArrowFunction(asked) ? this.asksSome(asked, list, truth) : [];
  }

  /** The test holds for one item of the list or for another; when it does not, for none. */
  private asksSome(
    { parameters: [param], body }: ArrowFunction,
    list: Words.Value,
    truth: boolean,
  ) {
    if (!param || isBlock(body) || list.kind !== "list" || !list.items.length) return [];
    const { items, rest } = list;
    const each = [...items, ...(truth && rest ? [rest] : [])].map((value) => {
      this.names.give(param, value);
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

  /**
   * What a test of a value with some words says. A row that may be missing is none of the words,
   * so `row?.status !== "paid"` says nothing of a row.
   */
  private checked(asked: Expression, given: Words.Value, truth: boolean) {
    const value = this.names.value(asked);
    const mayMiss = mayBeNothing(value);
    const pass = passOf(truth && !mayMiss ? solid(given) : given, truth);
    if (!pass) return undefined;

    const answers = this.askedKind(bare(asked));
    if (answers) return [{ answers, kind: pass }];
    const read = truth || !mayMiss ? readIn(value) : undefined;
    return read && [{ check: checkOf(read, pass) }];
  }

  /** `answer.kind`, or a `kind` taken out of an answer: the answers it asks about. */
  private askedKind(node: Expression) {
    if (isPropertyAccessExpression(node)) {
      return node.name.text === "kind" ? this.answersOf(node.expression) : undefined;
    }
    const from = isIdentifier(node) ? this.names.kindFrom(node) : undefined;
    return from && this.answersOf(from);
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
    if (node && this.raises(node)) return;
    this.gives.push(node ? this.names.value(node) : undefinedValue);
    this.answersIn(node, facts);
  }

  private answersIn(node: Expression | undefined, facts: Checks.Fact[]): void {
    if (!node || isNothing(node)) return this.answersWith(kinds.empty, facts);
    if (this.raises(node)) return;
    if (isConditionalExpression(node)) {
      this.answersIn(bare(node.whenTrue), [...facts, ...this.assume(node.condition, true)]);
      this.answersIn(bare(node.whenFalse), [...facts, ...this.assume(node.condition, false)]);
    } else if (isOneOf(node, fallbacks)) {
      this.answersIn(bare(node.left), facts);
      this.answersIn(bare(node.right), facts);
    } else this.answeredBy(node, facts);
  }

  private answeredBy(node: Expression, facts: Checks.Fact[]) {
    const answers = this.answersOf(node);
    if (!answers) {
      for (const kind of this.kindsOf(node)) this.answersWith(kind, facts);
      return;
    }

    for (const kind of answers.keys()) {
      if (!mayBe(facts, answers, kind)) continue;
      this.answersWith(kind, [...facts, { answers, kind: { only: [kind] } }]);
    }
  }

  /** The words of an answer's `kind`. One with no `kind` may be empty, when its type may. */
  private kindsOf(node: Expression) {
    const words = wordsIn(fieldOf(this.names.value(node), "kind"));
    const type = words ? undefined : this.names.typeOf(node);
    return words ?? [type && isFull(type) ? kinds.full : kinds.maybe];
  }

  private answersWith(kind: string, facts: Checks.Fact[]) {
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

/** How code leaves a block: by `break held`, or by a plain `break`. */
const keyOf = (word: "break" | "continue", label = "") => `${word} ${label}`;

/** The words that pass a test for one of the given words, or for none of them. */
function passOf(given: Words.Value, truth: boolean) {
  const words = truth ? wordsIn(given) : sureWords(given);
  return words?.length ? passed(words, truth) : undefined;
}

/** A check in the code of a value that was read before. */
const checkOf = ({ tables, column, after }: Words.Column, pass: Words.Pass): Checks.Check => ({
  table: tables?.[0],
  column,
  pass,
  after,
  isWhere: false,
});

/** Whether a value of this type passes `if (value)`: an object does, a text may be empty. */
const isFull = (type: Type): boolean =>
  type.isUnionType()
    ? type.getTypes().every(isFull)
    : (type.flags & (TypeFlags.Object | TypeFlags.Intersection)) !== 0 && !isThenable(type);
