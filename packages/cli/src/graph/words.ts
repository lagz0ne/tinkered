import { unseen } from "./file";

export declare namespace Words {
  /**
   * A value as the graph reads it from the code, as far as it holds words: a word, a flag, a list,
   * a record, or one of some. The `rest` of a list or a record is what the code spreads in it.
   * `nothing` is `null` or `undefined`, by its `word`. `unseen` is any value the code does not
   * show, so the graph says nothing about it.
   */
  type Value =
    | { kind: "word"; word: string }
    | { kind: "flag"; flag: boolean }
    | List
    | Fields
    | { kind: "either"; items: Value[] }
    | { kind: "nothing"; word: "null" | "undefined" }
    | Read
    | { kind: "unseen" };

  type List = { kind: "list"; items: Value[]; rest?: Value };

  type Fields = { kind: "record"; fields: Record<string, Value>; rest?: Value };

  /**
   * What a statement of the run read: rows of its `tables`, or one of them, or the `column` of
   * one. With no `tables`, the code does not say which. `after` are the tables the run had locked
   * by then.
   */
  type Read = {
    kind: "read";
    tables?: string[];
    after: string[];
    column?: string;
    /** The columns that the code changed in the rows after it read them. */
    changed?: string[];
  };
  type Column = Read & { column: string };

  /** The words a check lets through: only these, or every word but these. */
  type Pass = { only: string[] } | { but: string[] };
}

/** A word that is none of those the code asks for: no app writes one with a space first. */
export const otherWord = " other";

/** A change of a field that the code does not name. */
export const anyField = "*";

/** A change that puts other items in a list. */
export const moreItems = "+";

/** A change that takes items out of a list, or moves them. */
export const fewerItems = "-";

export const unseenValue: Words.Value = { kind: "unseen" };

export const undefinedValue: Words.Value = { kind: "nothing", word: "undefined" };

/** One of some values, each of them once. With nothing to read in any of them it is unseen. */
export function oneOf(values: Words.Value[]): Words.Value {
  const all = values.flatMap((value) => (value.kind === "either" ? value.items : [value]));
  const items = [...new Map(all.map((value) => [JSON.stringify(value), value])).values()];
  const [first = unseenValue] = items;
  return items.length > 1 ? { kind: "either", items } : first;
}

/** Two lists as one. */
export const listOf = (one: Words.List, other: Words.List): Words.List => ({
  kind: "list",
  items: [...one.items, ...other.items],
  rest: one.rest && other.rest ? oneOf([one.rest, other.rest]) : (one.rest ?? other.rest),
});

const allOf = ({ items, rest }: Words.List) => (rest ? [...items, rest] : items);

/**
 * One item of a list, or one row of those a statement read: any of its values. The word of a
 * column is no list.
 */
export function eachOf(value: Words.Value): Words.Value {
  if (value.kind === "read") return value.column === undefined ? value : unseenValue;
  if (value.kind === "either") return oneOf(value.items.map(eachOf));
  if (value.kind === "record") {
    return oneOf([...Object.values(value.fields), ...(value.rest ? [unseenValue] : [])]);
  }
  return value.kind === "list" ? oneOf(allOf(value)) : unseenValue;
}

/** The methods that give some or all items of what they are called on, in some order. */
const picking = new Set("filter slice sort toSorted reverse toReversed values".split(" "));

/** The methods that give one item, or `undefined`. */
const taking = new Set(["find", "findLast", "at"]);

/**
 * What a method gives that only picks items: a list with any of them, or one. `rows.at(0)` reads
 * as `rows[0]`: a statement that gives no row has none to change.
 */
export function pickedBy(method: string, value: Words.Value): Words.Value {
  const each = eachOf(value);
  if (method === "at" && value.kind === "read") return each;

  if (taking.has(method)) return oneOf([each, undefinedValue]);
  if (picking.has(method)) return { kind: "list", items: [], rest: each };
  if (method !== "entries") return unseenValue;
  return { kind: "list", items: [], rest: { kind: "list", items: [unseenValue, each] } };
}

/** `Object.entries(next)`, or its `keys` or `values`, when the code spells out each field. */
export function listedIn(callee: string, value: Words.Value): Words.Value {
  if (value.kind !== "record" || value.rest) return unseenValue;
  const items = Object.entries(value.fields).map(([key, each]): Words.Value => {
    const word: Words.Value = { kind: "word", word: key };
    if (callee === "Object.entries") return { kind: "list", items: [word, each] };
    return callee === "Object.keys" ? word : each;
  });
  return { kind: "list", items };
}

/** The words a value is one of, or a list may hold: `undefined` when it may be another thing. */
export function wordsIn(value: Words.Value): string[] | undefined {
  if (value.kind === "word") return [value.word];
  if (value.kind !== "list" && value.kind !== "either") return undefined;
  const items = (value.kind === "list" ? allOf(value) : value.items).map(wordsIn);
  return items.every((item) => item !== undefined) ? items.flat() : undefined;
}

/**
 * The words a write of a value may put in a column, with `?` for a part the graph cannot read. An
 * `undefined` writes nothing.
 */
export function partsIn(value: Words.Value): string[] {
  if (value.kind === "word") return [value.word];
  if (value.kind === "either") return [...new Set(value.items.flatMap(partsIn))];
  return value.kind === "nothing" && value.word === "undefined" ? [] : [unseen];
}

/** Whether a value may be `undefined`: a write leaves its column out then. */
export const mayBeLeftOut = (value: Words.Value): boolean =>
  value.kind === "either"
    ? value.items.some(mayBeLeftOut)
    : value.kind === "nothing" && value.word === "undefined";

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

const isPlace = (key: string) => /^\d+$/.test(key);

/**
 * What a list holds under a key. Its `length` is a flag, as a test reads it: it surely has an
 * item, or surely has none. The graph reads a list of rows as one of them.
 */
function inList(list: Words.List, key: string): Words.Value {
  const { items, rest } = list;
  if (key === "length") {
    return rest && !items.length ? unseenValue : { kind: "flag", flag: items.length > 0 };
  }
  if (!isPlace(key)) return fieldOf(eachOf(list), key);
  return rest ? eachOf(list) : (items[Number(key)] ?? undefinedValue);
}

/**
 * What the rows of a statement hold under a key: its column, or the row of one of its tables. A
 * key of a column is a part of its value. With two tables, a key does not say which one has it.
 */
function inRead(read: Words.Read, key: string): Words.Value {
  if (read.column !== undefined) return unseenValue;
  if (isPlace(key) || key === "rows") return read;

  const { tables = [] } = read;
  const table = key.toLowerCase();
  if (tables.includes(table)) return { ...read, tables: [table] };
  return tables.length > 1 ? unseenValue : columnIn(read, key);
}

const columnIn = (read: Words.Read, column: string): Words.Value =>
  read.changed?.includes(column) ? unseenValue : { ...read, column };

const inFields = ({ fields, rest }: Words.Fields, key: string): Words.Value =>
  fields[key] ?? (rest ? fieldOf(rest, key) : undefinedValue);

/** What a value holds under a key, through each side of an `either`. */
export function fieldOf(value: Words.Value, key: string): Words.Value {
  if (value.kind === "read") return inRead(value, key);
  if (value.kind === "list") return inList(value, key);
  if (value.kind === "record") return inFields(value, key);
  if (value.kind === "either") return oneOf(value.items.map((item) => fieldOf(item, key)));
  return value.kind === "nothing" ? undefinedValue : unseenValue;
}

/** Whether a value has fields or items that the graph knows. */
export const hasParts = (value: Words.Value): boolean =>
  value.kind === "either"
    ? value.items.some(hasParts)
    : value.kind === "list" || value.kind === "record" || value.kind === "read";

const isFilled = ({ kind }: Words.Value) => kind !== "nothing";

/** The left side of `left ?? right`, where the right one is not used. */
export const filledIn = (value: Words.Value): Words.Value[] =>
  (value.kind === "either" ? value.items : [value]).filter(isFilled);

/** What a value is where the code has read a part of it: `null` has none, so the run failed. */
export const solid = (value: Words.Value): Words.Value =>
  value.kind === "either" ? oneOf(filledIn(value)) : value;

/** What `...rest` of a pattern holds: all of a value but what the pattern took out of it. */
export function restOf(value: Words.Value, taken: string[]): Words.Value {
  if (value.kind === "either") return oneOf(value.items.map((item) => restOf(item, taken)));
  if (value.kind === "list") {
    return value.rest
      ? { kind: "list", items: [], rest: eachOf(value) }
      : { kind: "list", items: value.items.slice(taken.length) };
  }

  if (value.kind === "read") return { ...value, changed: [...(value.changed ?? []), ...taken] };
  if (value.kind !== "record") return value;
  const gone = Object.fromEntries(taken.map((key) => [key, undefinedValue]));
  return { ...value, fields: { ...value.fields, ...gone } };
}

/** One record for all that a value may be. */
function eitherFields(records: Words.Fields[]): Words.Fields {
  const keys = new Set(records.flatMap(({ fields }) => Object.keys(fields)));
  const fields = Object.fromEntries(
    [...keys].map((key) => [key, oneOf(records.map((each) => fieldOf(each, key)))]),
  );
  const isOpen = records.some(({ rest }) => rest);
  const rest = isOpen ? oneOf(records.map((each) => each.rest ?? undefinedValue)) : undefined;
  return { kind: "record", fields, rest };
}

/** `{ ...one, ...other }`: with an `other` the code does not show, no field of `one` is sure. */
export function spreadOn(one: Words.Fields, other: Words.Value): Words.Fields {
  if (other.kind === "nothing" || other.kind === "flag") return one;
  if (other.kind === "either") {
    return eitherFields(other.items.map((item) => spreadOn(one, item)));
  }
  if (other.kind !== "record") return { kind: "record", fields: {}, rest: other };
  if (other.rest) return other;
  return { ...one, fields: { ...one.fields, ...other.fields } };
}

/**
 * What an operation gets of the input a call gives it: its schema may have a default for a field
 * that is left out.
 */
export function sentAs(input: Words.Value): Words.Value {
  if (input.kind === "either") return oneOf(input.items.map(sentAs));
  if (input.kind !== "record") return input;
  const sent = Object.entries(input.fields).filter(([, value]) => isFilled(value));
  return { kind: "record", fields: Object.fromEntries(sent), rest: input.rest ?? unseenValue };
}

/** Whether a value is a list, or one of some lists. */
export const isList = (value: Words.Value): boolean =>
  value.kind === "list" || (value.kind === "either" && value.items.every(isList));

const placeOf = ({ tables, column }: Words.Column) => `${tables?.join()}.${column}`;

/** One column that two values were read from. */
const bothRead = (one: Words.Column | undefined, other: Words.Column | undefined) =>
  one && other && placeOf(one) === placeOf(other)
    ? { ...one, after: shared(one.after, other.after) }
    : undefined;

/**
 * Whether a value is a row or an object the graph knows. A test of it fails only for a statement
 * that gave no row, and then there is no row to change.
 */
export const isRow = (value: Words.Value): boolean =>
  value.kind === "either"
    ? value.items.every(isRow)
    : value.kind === "record" || (value.kind === "read" && value.column === undefined);

/** Whether a value may be `null`, `undefined` or `false`, so that it is no word of a column. */
export const mayBeNothing = (value: Words.Value): boolean =>
  value.kind === "either"
    ? value.items.some(mayBeNothing)
    : value.kind === "nothing" || value.kind === "flag";

/** The column a value was read from. A side that is `null` or `undefined` is no other column. */
export function readIn(value: Words.Value): Words.Column | undefined {
  if (value.kind === "read") {
    const { column } = value;
    return column === undefined ? undefined : { ...value, column };
  }
  if (value.kind !== "either") return undefined;
  const [first, ...others] = value.items.filter(isFilled).map(readIn);
  return others.reduce(bothRead, first);
}

/**
 * What a schema gives back: each part that a statement read is the same, and any other part may
 * have a default.
 */
export function parsedFrom(value: Words.Value): Words.Value {
  if (value.kind === "read" || value.kind === "nothing") return value;
  if (value.kind === "either") return oneOf(value.items.map(parsedFrom));
  if (value.kind !== "record") return unseenValue;

  const fields = Object.entries(value.fields).map(([key, each]) => [key, parsedFrom(each)]);
  const rest = value.rest ? parsedFrom(value.rest) : unseenValue;
  return { kind: "record", fields: Object.fromEntries(fields), rest };
}

const butNot = (words: string[], gone: string[]) => words.filter((word) => !gone.includes(word));

const joined = (one: string[], other: string[]) => [...one, ...butNot(other, one)];

/** What passes when the check does not. */
export const turned = (pass: Words.Pass): Words.Pass =>
  "only" in pass ? { but: pass.only } : { only: pass.but };

/** What passes one check or the other. */
export function eitherPass(one: Words.Pass, other: Words.Pass): Words.Pass {
  if ("only" in one) {
    return "only" in other
      ? { only: joined(one.only, other.only) }
      : { but: butNot(other.but, one.only) };
  }
  return "only" in other ? eitherPass(other, one) : { but: shared(one.but, other.but) };
}

/** What passes both checks. */
export const bothPass = (one: Words.Pass, other: Words.Pass) =>
  turned(eitherPass(turned(one), turned(other)));

/** The words of a column that pass: `all` are the words the app knows for it. */
export const passing = (pass: Words.Pass, all: string[]) =>
  "only" in pass ? pass.only : butNot(all, pass.but);
