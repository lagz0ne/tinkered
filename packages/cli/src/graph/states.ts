import type { Graph } from "@/graph";

import { anyCall } from "./changes";
import type { Changes } from "./changes";
import type { Checks } from "./checks";
import { listed, sorted, unseen } from "./file";
import { longest } from "./locks";
import { bothPass, passing } from "./words";
import type { Words } from "./words";

/** Where the guard of a change is, in the order a line prints them (ADR 0219). */
const places = ["where", "locked", "check", "by"] as const;

type Place = (typeof places)[number];

/** One write of a status column by a call that starts at `entry`, as a line says it. */
type Move = Pick<Changes.Change, "to" | "by"> & { from: string[]; place: Place };

/** A line before the lines of one change join: its label, and one operation in one part. */
type Item = { label: string; place: Place; op: string };

/** A word as a line holds it: a character the line splits on is `_`. */
const inLine = (word: string) => word.replaceAll(/[\s{},#>]/g, "_");

const wordsOf = (pass: Words.Pass) => ("only" in pass ? pass.only : pass.but);

/**
 * The checks of the column a change writes. A row of a table the code does not say counts by the
 * column's name, when the check has a word of it. "Not this word" says nothing of a word the app
 * does not know.
 */
const checksOn = ({ table, column, checks }: Changes.Change, words: ReadonlySet<string>) =>
  checks.filter((check) => {
    if (check.column !== column || (check.table ?? table) !== table) return false;
    if (check.table !== undefined && "only" in check.pass) return true;
    return wordsOf(check.pass).some((word) => word === unseen || words.has(word));
  });

const isWhere = (check: Checks.Check) => check.isWhere;

/** The words that pass each check the graph can read, of those the app knows. */
function passingAll(checks: Checks.Check[], words: ReadonlySet<string>) {
  const known = checks.map(({ pass }) => pass).filter((pass) => !wordsOf(pass).includes(unseen));
  return known.length ? passing(known.reduce(bothPass), [...words]) : [];
}

/**
 * The words the checks let through. Checks that let nothing through are of two rows, or of two
 * moments. The database holds the ones in the `where` of the write, so those count then; with
 * none, the word is unseen.
 */
function fromOf(checks: Checks.Check[], words: ReadonlySet<string>) {
  const from = [checks, checks.filter(isWhere)].map((each) => passingAll(each, words));
  return from.find(({ length }) => length > 0) ?? [unseen];
}

/** The words that a write puts over one word: the code may pick them by it. */
function toFrom({ to, by }: Pick<Changes.Change, "to" | "by">, from: string) {
  if (!by || from === "any" || from === unseen) return to;
  return Object.hasOwn(by.words, from) ? (by.words[from] ?? []) : by.others;
}

/**
 * Where the guard of a change is: the first place whose own checks let no more changes through
 * than all of them do. A `where` that lets more through than the code before it is not the guard.
 */
function placeOf(change: Changes.Change, checks: Checks.Check[], words: ReadonlySet<string>) {
  const movesOf = (some: Checks.Check[]) =>
    sorted(fromOf(some, words).filter((from) => change.to.some((to) => to !== from))).join();

  const all = movesOf(checks);
  const holds = (some: Checks.Check[]) => some.length > 0 && movesOf(some) === all;
  if (holds(checks.filter(isWhere))) return "where";
  return holds(checks.filter((check) => isAfterLock(check, change))) ? "locked" : "check";
}

const isAfterLock = ({ isWhere: inWhere, after }: Checks.Check, { table }: Changes.Change) =>
  inWhere || after.includes(table);

/**
 * Whether the row still has the word that the code read, when it picks the new one by it. With a
 * `where` that lets more words through and no lock, another call may have changed it.
 */
const isStillRead = (change: Changes.Change, checks: Checks.Check[], place: Place) =>
  place !== "where" ||
  checks.some((check) => check.isAsRead || (!check.isWhere && isAfterLock(check, change)));

function moveOf(change: Changes.Change, words: ReadonlySet<string>): Move {
  if (change.verb === "put") return { from: ["new"], to: change.to, place: "by" };
  if (change.verb === "text") return { from: [unseen], to: change.to, place: "by" };
  const checks = checksOn(change, words);
  if (!checks.length) return { from: ["any"], to: change.to, place: "by" };

  const place = placeOf(change, checks, words);
  const by = isStillRead(change, checks, place) ? change.by : undefined;
  return { from: fromOf(checks, words), to: change.to, by, place };
}

/**
 * Each change of a move, from one word to one other. A guard that lets only the word of the write
 * through is a check of some other thing: a payment that is `paid`, and not the row.
 */
function changesOf({ from, to, by, place }: Move): Array<{ from: string; to: string }> {
  const all = from.flatMap((each) =>
    toFrom({ to, by }, each).map((word) => ({ from: each, to: word })),
  );
  const moved = all.filter((each) => each.from !== each.to || each.to === unseen);
  if (moved.length || place === "where") return moved;
  return to.map((word) => ({ from: unseen, to: word }));
}

/** Whether a move is one of the moves of another: the same guard, and a word that one writes. */
const isWithin = (one: Move, other: Move) =>
  one.place === other.place &&
  sorted(one.from).join() === sorted(other.from).join() &&
  one.to.every((word) => other.to.includes(word));

/** The words the app writes in a column, and those it checks beside them. */
function wordsIn(written: Changes.Change[]) {
  const wrote = new Set(written.flatMap(({ to }) => to));
  wrote.delete(unseen);
  const checked = written.flatMap((change) =>
    checksOn(change, wrote).flatMap(({ pass }) => ("only" in pass ? pass.only : [])),
  );
  return { wrote, words: new Set([...wrote, ...checked.filter((word) => word !== unseen)]) };
}

/**
 * A status column: the app writes two words or more in it, and the code of an update names one.
 * A table the graph cannot name has no column to follow.
 */
const isStatus = (writes: Changes.Change[], wrote: ReadonlySet<string>) =>
  wrote.size > 1 &&
  writes.some(({ verb, written, table }) => verb === "set" && written && table !== unseen);

function groupBy<Each>(items: Each[], keyOf: (item: Each) => string) {
  const groups = new Map<string, Each[]>();
  for (const item of items) {
    const key = keyOf(item);
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  return groups;
}

/**
 * The state lines and the lock lines of an app (ADR 0219). `entries` are the operations a call
 * starts at; each call is read as one transaction.
 */
export class States {
  private changes: Changes;
  private ops: ReadonlyMap<string, Graph.Line>;
  private calls: Array<{ entry: string; done: Changes.Outcome }>;

  constructor(changes: Changes, ops: readonly Graph.Line[], entries: readonly string[]) {
    this.changes = changes;
    this.ops = new Map(ops.map((op) => [op.label, op]));
    this.calls = entries.map((entry) => ({ entry, done: this.alone(entry) }));
  }

  /** What an operation does when the graph knows nothing of its input. */
  private alone(label: string) {
    return this.changes.outcomeOf(label, anyCall);
  }

  /**
   * One line for each change of a status column, from one word to one other. A write of a column
   * the code does not name may be a change of each status of its table.
   */
  states(): Graph.Row[] {
    const written = this.calls.flatMap(({ entry, done }) =>
      done.changes.map((change) => ({ ...change, through: [entry, ...change.through] })),
    );
    const named = written.filter(({ column }) => column !== unseen);
    const columns = groupBy(named, ({ table, column }) => `${table}.${column}`);
    const items = [...columns.values()].flatMap((group) => {
      const [{ table, column } = { table: unseen, column: unseen }] = group;
      const others = written.filter((each) => each.column === unseen && each.table === table);
      return this.statusItems(
        group,
        others.map((each) => ({ ...each, column })),
      );
    });
    return this.rows(items);
  }

  private statusItems(written: Changes.Change[], others: Changes.Change[]): Item[] {
    const { wrote, words } = wordsIn(written);
    if (!isStatus(written, wrote)) return [];

    return [...written, ...others].flatMap((change) => {
      const move = this.moveIn(change, words);
      const op = this.holderOf(change, move, words);
      return changesOf(move).map(({ from, to }) => ({
        label: `state ${change.table}.${change.column}#${inLine(from)}>${inLine(to)}`,
        place: move.place,
        op,
      }));
    });
  }

  /**
   * The move of a call. When the checks on the way to it let no word through, the first
   * operation on the way whose own checks do says it: its guard holds whoever calls it.
   */
  private moveIn(change: Changes.Change, words: ReadonlySet<string>) {
    const move = moveOf(change, words);
    if (!move.from.includes(unseen)) return move;
    const moves = change.through.flatMap((_, index) =>
      this.sameIn(change, index).map((each) => moveOf(each, words)),
    );
    return moves.find(({ from }) => !from.includes(unseen)) ?? move;
  }

  /** The same change as one operation on the way to it makes it, whoever calls that one. */
  private sameIn({ through, at, verb, column }: Changes.Change, index: number) {
    const rest = through.slice(index + 1).join();
    return this.alone(through[index] ?? "")
      .changes.filter(
        (each) =>
          each.at === at &&
          each.verb === verb &&
          [column, unseen].includes(each.column) &&
          each.through.join() === rest,
      )
      .map((each) => ({ ...each, column }));
  }

  /**
   * The operation a line names: the lowest one that makes the change whoever calls it, so it holds
   * the guard and its words. With no guard anywhere on the way, it is where the call starts.
   */
  private holderOf(change: Changes.Change, move: Move, words: ReadonlySet<string>) {
    const { through, verb } = change;
    const [entry = ""] = through;
    if (move.place === "by" && verb !== "put") return entry;

    const makes = (_: string, index: number) =>
      this.sameIn(change, index).some((each) => isWithin(move, moveOf(each, words)));
    return through.findLast(makes) ?? entry;
  }

  /** The orders in which one call may lock two tables or more: one for each way through it. */
  private ordersOf(label: string) {
    const { locks, begun } = this.alone(label);
    return longest([...locks.orders, ...begun]).map((order) => `lock ${order.join(">")}`);
  }

  /** One line for each order in which a call locks two tables or more. */
  locks(): Graph.Row[] {
    const items = this.calls.flatMap(({ entry }) =>
      this.ordersOf(entry).flatMap((label) =>
        this.lockers(entry, label).map((op): Item => ({ label, place: "by", op })),
      ),
    );
    return this.rows(items);
  }

  /** The lowest operations that give an order: those that call no other one that gives it. */
  private lockers(label: string, order: string, seen: string[] = []): string[] {
    const below = (this.ops.get(label)?.calls ?? []).filter(
      (call) => !seen.includes(call) && this.ordersOf(call).includes(order),
    );
    if (!below.length) return [label];
    return below.flatMap((call) => this.lockers(call, order, [...seen, label]));
  }

  /** One row for each label, at the first operation it names. */
  private rows(items: Item[]): Graph.Row[] {
    return [...groupBy(items, ({ label }) => label)].map(([label, group]) => {
      const parts = places.flatMap((place) => {
        const ops = group.filter((item) => item.place === place).map(({ op }) => op);
        return ops.length ? [listed(place, sorted(new Set(ops)))] : [];
      });
      const [first = ""] = sorted(group.map(({ op }) => op));
      const { path = "", line = 1 } = this.ops.get(first) ?? {};
      return { path, line, label, parts };
    });
  }
}
