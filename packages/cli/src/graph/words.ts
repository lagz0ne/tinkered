export declare namespace Words {
  /**
   * A value as the graph reads it from the code, as far as it holds words: a word, a flag, a list,
   * a record, or one of two. The `rest` of a list or a record is what the code spreads in it and
   * the graph cannot read. `given` is no row: it came in with the input of the call the graph
   * starts at, or the code alters it. `unseen` is any other value the graph cannot read.
   */
  type Value =
    | { kind: "word"; word: string }
    | { kind: "flag"; flag: boolean }
    | List
    | { kind: "record"; fields: Record<string, Value>; rest?: Value }
    | { kind: "either"; items: Value[] }
    | { kind: "given" }
    | { kind: "unseen" };

  type List = { kind: "list"; items: Value[]; rest?: Value };

  /** The words a check lets through: only these, or every word but these. */
  type Pass = { only: string[] } | { but: string[] };
}

export const unseenValue: Words.Value = { kind: "unseen" };

export const givenValue: Words.Value = { kind: "given" };

/** One of some values. With nothing to read in any of them it is unseen, as a row is. */
export const oneOf = (items: Words.Value[]): Words.Value =>
  items.every(({ kind }) => kind === "unseen") ? unseenValue : { kind: "either", items };

/** Two lists as one. */
export const listOf = (one: Words.List, other: Words.List): Words.List => ({
  kind: "list",
  items: [...one.items, ...other.items],
  rest: one.rest && other.rest ? oneOf([one.rest, other.rest]) : (one.rest ?? other.rest),
});

const allOf = ({ items, rest }: Words.List) => (rest ? [...items, rest] : items);

/** One item of a list: any of its values. An item of what the caller sent is sent too. */
export function eachOf(value: Words.Value): Words.Value {
  if (value.kind === "given") return value;
  if (value.kind === "either") return oneOf(value.items.map(eachOf));
  return value.kind === "list" ? oneOf(allOf(value)) : unseenValue;
}

/** The words a value may be, or a list may hold: `undefined` when one of them is unseen. */
export function wordsIn(value: Words.Value): string[] | undefined {
  if (value.kind === "word") return [value.word];
  if (value.kind !== "list" && value.kind !== "either") return undefined;
  const items = (value.kind === "list" ? allOf(value) : value.items).map(wordsIn);
  return items.every((item) => item !== undefined) ? items.flat() : undefined;
}

export const shared = (one: string[], other: string[]) =>
  one.filter((word) => other.includes(word));

/**
 * The words a value surely is, or a list surely holds. A check that says "not this" shuts out
 * only these: a value that is one of two words may be the other one.
 */
export function sureWords(value: Words.Value): string[] {
  if (value.kind === "word") return [value.word];
  if (value.kind === "list") return value.items.flatMap(sureWords);
  return value.kind === "either" ? value.items.map(sureWords).reduce(shared) : [];
}

/** The `length` of a list, as a test reads it: whether it surely has an item, or surely has none. */
const hasItems = ({ items, rest }: Words.List): Words.Value =>
  rest && !items.length ? unseenValue : { kind: "flag", flag: items.length > 0 };

/** What a record holds under a key, through each side of an `either`. */
export function fieldOf(value: Words.Value, key: string): Words.Value {
  if (value.kind === "record") return value.fields[key] ?? value.rest ?? unseenValue;
  if (value.kind === "list" && key === "length") return hasItems(value);
  if (value.kind !== "either") return value.kind === "given" ? value : unseenValue;
  return oneOf(value.items.map((item) => fieldOf(item, key)));
}

const without = (words: string[], gone: string[]) => words.filter((word) => !gone.includes(word));

const joined = (one: string[], other: string[]) => [...one, ...without(other, one)];

/** What passes when the check does not. */
export const turned = (pass: Words.Pass): Words.Pass =>
  "only" in pass ? { but: pass.only } : { only: pass.but };

/** What passes one check or the other. */
export function eitherPass(one: Words.Pass, other: Words.Pass): Words.Pass {
  if ("only" in one) {
    return "only" in other
      ? { only: joined(one.only, other.only) }
      : { but: without(other.but, one.only) };
  }
  return "only" in other ? eitherPass(other, one) : { but: shared(one.but, other.but) };
}

/** What passes both checks. */
export const bothPass = (one: Words.Pass, other: Words.Pass) =>
  turned(eitherPass(turned(one), turned(other)));

/** The words of a column that pass: `all` are the words the app knows for it. */
export const passing = (pass: Words.Pass, all: string[]) =>
  "only" in pass ? pass.only : without(all, pass.but);
