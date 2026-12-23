import { bothPass, eitherPass, shared } from "./words";
import type { Words } from "./words";

export declare namespace Checks {
  /**
   * A check of a column that holds at some place of a run: the words that pass, and the tables the
   * run had locked when it read the value. With no `table`, the code does not say which one the
   * row is of. `isWhere` is a check in the `where` of a write, and `isAsRead` one that asks for
   * the word that the code read before.
   */
  type Check = {
    table?: string;
    column: string;
    pass: Words.Pass;
    after: string[];
    isWhere: boolean;
    isAsRead?: boolean;
  };

  /**
   * The answers of an operation by their `kind`, each with the checks of every way to it. An
   * answer with no `kind` has one of `kinds`.
   */
  type Answers = Map<string, Check[][]>;

  /** What holds at some place of a run: a check, or that an operation's answer had some `kind`. */
  type Fact = { check: Check } | { answers: Answers; kind: Words.Pass };
}

/** The kinds of an answer with no `kind`, as no app writes them: `null`, a value, or either. */
export const kinds = { empty: " empty", full: " full", maybe: " maybe" };

/** The words that pass, the other way round when `truth` is false. */
export const passed = (words: string[], truth: boolean): Words.Pass =>
  truth ? { only: words } : { but: words };

const twin = (one: Checks.Check, other: Checks.Check) =>
  one.table === other.table && one.column === other.column && one.isWhere === other.isWhere;

/** The checks that hold on one way or on the other: a column both ways check. */
export function eitherWay(one: Checks.Check[], other: Checks.Check[]): Checks.Check[] {
  return one.flatMap((check) => {
    const match = other.find((each) => twin(check, each));
    if (!match) return [];
    const after = shared(check.after, match.after);
    const isAsRead = check.isAsRead && match.isAsRead;
    return [{ ...check, pass: eitherPass(check.pass, match.pass), after, isAsRead }];
  });
}

/** What holds when a test of two parts passes by one of them: only checks, never an answer. */
export const eitherFact = (one: Checks.Fact[], other: Checks.Fact[]): Checks.Fact[] =>
  eitherWay(checksIn(one), checksIn(other)).map((check) => ({ check }));

const checksIn = (facts: Checks.Fact[]) =>
  facts.flatMap((fact) => ("check" in fact ? [fact.check] : []));

const passes = (pass: Words.Pass, word: string) =>
  "only" in pass ? pass.only.includes(word) : !pass.but.includes(word);

/** The kinds each answer may still have where the facts hold. */
function kindsLeft(facts: Checks.Fact[]) {
  const kinds = new Map<Checks.Answers, Words.Pass>();
  for (const fact of facts) {
    if ("check" in fact) continue;
    const held = kinds.get(fact.answers);
    kinds.set(fact.answers, held ? bothPass(held, fact.kind) : fact.kind);
  }
  return kinds;
}

/**
 * An answer the graph cannot read may be of any `kind`. A `full` one does not pass a test for
 * `null`; one that is `maybe` empty passes that one too.
 */
const mayPass = (pass: Words.Pass, kind: string) =>
  passes(pass, kind) || kind === kinds.maybe || (kind === kinds.full && !passes(pass, kinds.empty));

/** Whether an answer may still have this `kind` where the facts hold. */
export function mayBe(facts: Checks.Fact[], answers: Checks.Answers, kind: string) {
  const left = kindsLeft(facts).get(answers);
  return left === undefined || mayPass(left, kind);
}

/** The checks that hold where the facts do: an answer's `kind` brings its operation's own. */
export function checksOf(facts: Checks.Fact[]): Checks.Check[] {
  const brought = [...kindsLeft(facts)].flatMap(([answers, pass]) => {
    const ways = [...answers].flatMap(([kind, each]) => (mayPass(pass, kind) ? each : []));
    return ways.length ? ways.reduce(eitherWay) : [];
  });
  return [...checksIn(facts), ...brought];
}
