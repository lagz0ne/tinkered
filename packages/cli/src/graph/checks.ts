import { bothPass, eitherPass } from "./words";
import type { Pass } from "./words";

/**
 * A check of a column that holds at some place of a run: the column, the words that pass, and
 * the tables the run had locked before it. `table` is set for a check in the `where` of a write.
 */
export type Check = { column: string; pass: Pass; after: string[]; table?: string };

/**
 * The answers of an operation by their `kind`, each with the checks of every way to it. An
 * answer with no `kind` is `value`, and `null` is `null`.
 */
export type Answers = Map<string, Check[][]>;

/** What holds at some place of a run: a check, or that an operation's answer had some `kind`. */
export type Fact = { check: Check } | { answers: Answers; kind: Pass };

/** The words that pass, the other way round when `truth` is false. */
export const passed = (words: string[], truth: boolean): Pass =>
  truth ? { only: words } : { but: words };

const twin = (one: Check, other: Check) => one.column === other.column && one.table === other.table;

/** The checks that hold on one way or on the other: a column both ways check. */
export function eitherWay(one: Check[], other: Check[]): Check[] {
  return one.flatMap((check) => {
    const match = other.find((each) => twin(check, each));
    if (!match) return [];
    const after = check.after.filter((table) => match.after.includes(table));
    return [{ ...check, pass: eitherPass(check.pass, match.pass), after }];
  });
}

/** What holds when a test of two parts passes by one of them: only checks, never an answer. */
export const eitherFact = (one: Fact[], other: Fact[]): Fact[] =>
  eitherWay(checksIn(one), checksIn(other)).map((check) => ({ check }));

const checksIn = (facts: Fact[]) => facts.flatMap((fact) => ("check" in fact ? [fact.check] : []));

const passes = (pass: Pass, word: string) =>
  "only" in pass ? pass.only.includes(word) : !pass.but.includes(word);

/** The kinds each answer may still have where the facts hold. */
function kindsLeft(facts: Fact[]) {
  const kinds = new Map<Answers, Pass>();
  for (const fact of facts) {
    if ("check" in fact) continue;
    const held = kinds.get(fact.answers);
    kinds.set(fact.answers, held ? bothPass(held, fact.kind) : fact.kind);
  }
  return kinds;
}

/** Whether an answer may still have this `kind` where the facts hold. */
export function mayBe(facts: Fact[], answers: Answers, kind: string) {
  const left = kindsLeft(facts).get(answers);
  return left === undefined || passes(left, kind);
}

/** `value` is an answer the graph cannot read: it may be of any `kind`, but it is not null. */
const mayPass = (pass: Pass, kind: string) =>
  passes(pass, kind) || (kind === "value" && !passes(pass, "null"));

/** The checks that hold where the facts do: an answer's `kind` brings its operation's own. */
export function checksOf(facts: Fact[]): Check[] {
  const brought = [...kindsLeft(facts)].flatMap(([answers, pass]) => {
    const ways = [...answers].flatMap(([kind, each]) => (mayPass(pass, kind) ? each : []));
    return ways.length ? ways.reduce(eitherWay) : [];
  });
  return [...checksIn(facts), ...brought];
}

/** The answers as a caller sees them: with the tables it had locked before the call. */
export const answersAfter = (answers: Answers, locks: string[]): Answers =>
  new Map([...answers].map(([kind, ways]) => [kind, ways.map((way) => checksAfter(way, locks))]));

export const checksAfter = (checks: Check[], locks: string[]) =>
  checks.map((check) => ({ ...check, after: [...new Set([...locks, ...check.after])] }));
