/**
 * A value as the graph reads it from the code, as far as it holds words: a word, a flag, a list,
 * a record, or one of two. `unseen` is a value the graph cannot read.
 */
export type Value =
  | { kind: "word"; word: string }
  | { kind: "flag"; flag: boolean }
  | { kind: "list"; items: Value[] }
  | { kind: "record"; fields: Record<string, Value> }
  | { kind: "either"; items: Value[] }
  | { kind: "none" }
  | { kind: "unseen" };

export const unseenValue: Value = { kind: "unseen" };

/** The words a value may be, or a list may hold: `undefined` when one of them is unseen. */
export function wordsIn(value: Value): string[] | undefined {
  if (value.kind === "word") return [value.word];
  if (value.kind !== "list" && value.kind !== "either") return undefined;
  const items = value.items.map(wordsIn);
  return items.every((item) => item !== undefined) ? items.flat() : undefined;
}

/** What a record holds under a key, through each side of an `either`. */
export function fieldOf(value: Value, key: string): Value {
  if (value.kind === "record") return value.fields[key] ?? unseenValue;
  if (value.kind !== "either") return unseenValue;
  return { kind: "either", items: value.items.map((item) => fieldOf(item, key)) };
}

/** The words a check lets through: only these, or every word but these. */
export type Pass = { only: string[] } | { but: string[] };

const without = (words: string[], gone: string[]) => words.filter((word) => !gone.includes(word));

const shared = (one: string[], other: string[]) => one.filter((word) => other.includes(word));

const joined = (one: string[], other: string[]) => [...one, ...without(other, one)];

/** What passes when the check does not. */
export const turned = (pass: Pass): Pass =>
  "only" in pass ? { but: pass.only } : { only: pass.but };

/** What passes one check or the other. */
export function eitherPass(one: Pass, other: Pass): Pass {
  if ("only" in one) {
    return "only" in other
      ? { only: joined(one.only, other.only) }
      : { but: without(other.but, one.only) };
  }
  return "only" in other ? eitherPass(other, one) : { but: shared(one.but, other.but) };
}

/** What passes both checks. */
export const bothPass = (one: Pass, other: Pass) => turned(eitherPass(turned(one), turned(other)));

/** The words of a column that pass: `all` are the words the app knows for it. */
export const passing = (pass: Pass, all: string[]) =>
  "only" in pass ? pass.only : without(all, pass.but);
