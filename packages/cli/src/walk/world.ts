import type { Gate } from "./gate";

export type Row = Record<string, unknown>;
export type Rows = Record<string, Row[]>;

/** All there is in the database at one moment, as text it can take back with no loss. */
export type Shot = { tables: Record<string, string>; sequences: Record<string, string | null> };

export declare namespace World {
  /** What a database says of a column. `refers` is the table whose `id` it names. */
  type Fact = { time: boolean; id: boolean; refers?: string };
  /** A column that names a row of another table by a column of that table. */
  type Link = { table: string; column: string; to: string; at: string };
  /** What a database says of its tables: every rule is worked out from this alone. */
  type Schema = {
    tables: string[];
    facts: Record<string, Record<string, Fact>>;
    /** The columns of each table's own key: they say which row is which. */
    keys: Record<string, string[]>;
    /** Text columns that a unique index holds, by table. */
    names: Record<string, string[]>;
    /** Tables where two inserts alone can meet: another unique key than the row's own id. */
    unique: ReadonlySet<string>;
    links: Link[];
  };
  /** Reads the database whole, and puts it back; only what differs from `now` is written. */
  type Store = {
    read: () => Promise<Shot>;
    put: (to: Shot, now: Shot) => Promise<void>;
  };
  /** What the schema does not tell, so the app says it. */
  type Options = {
    /** Tables that stay as they are, such as the list of migrations. */
    keep?: string[];
    /** Links with no foreign key: without them, their rows look like strangers. */
    links?: Link[];
    /** Tables whose rows rule everyone, such as the one flow that is on. */
    shared?: string[];
    /** Text columns that say which row is which, with no unique index to tell so, by table. */
    names?: Record<string, string[]>;
    /** Columns of a key whose texts everyone uses alike, such as the folder "INBOX", by table. */
    alike?: Record<string, string[]>;
  };
  /** A database as a value: read whole, put back whole, and compared by its schema. */
  type Handle = Schema & Store & Pick<Options, "shared" | "alike"> & { gate?: Gate.Handle };
}

/** Keys that hold an id, or a time, inside a JSON value or an answer. */
export const idKey = /(^|_)ids?$|[a-z]Ids?$/;
export const timeKey = /_at$|[a-z]At$/;

/** An object with no class of its own: its fields are all there is to it. */
export const isPlain = (value: unknown): value is object =>
  typeof value === "object" &&
  value !== null &&
  [Object.prototype, null].includes(Object.getPrototypeOf(value));

/** Rebuilds a value: `leaf` gets each text, number and the like, with the key it stands under. */
export function mapLeaves(
  value: unknown,
  leaf: (each: unknown, key: string) => unknown,
  key = "",
): unknown {
  if (Array.isArray(value)) return value.map((each) => mapLeaves(each, leaf, key));
  if (!isPlain(value)) return leaf(value, key);
  return Object.fromEntries(
    Object.entries(value).map(([name, inner]) => [name, mapLeaves(inner, leaf, name)]),
  );
}

/** Joins what the database says of itself with what only the app can say. */
export function createWorld(
  schema: World.Schema,
  store: World.Store,
  { links = [], names = {}, shared, alike }: World.Options,
): World.Handle {
  const known = new Set(schema.tables);
  const all = [...schema.links, ...links].filter(
    ({ table, to }) => known.has(table) && known.has(to),
  );
  const facts = structuredClone(schema.facts);
  for (const { table, column, to, at } of all) if (at === "id") facts[table][column].refers = to;

  return {
    ...schema,
    ...store,
    facts,
    shared,
    alike,
    links: all,
    names: Object.fromEntries(
      schema.tables.map((table) => [
        table,
        [...(schema.names[table] ?? []), ...(names[table] ?? [])],
      ]),
    ),
  };
}

export function rowsOf({ tables }: World.Schema, shot: Shot): Rows {
  return Object.fromEntries(tables.map((table) => [table, JSON.parse(shot.tables[table])]));
}

export const changedIn = ({ tables }: World.Schema, from: Shot, to: Shot) =>
  tables.filter((table) => from.tables[table] !== to.tables[table]);

/** A row as one text, whatever order its keys come in. */
export const rowText = (row: Row) =>
  JSON.stringify(Object.entries(row).toSorted(([a], [b]) => (a < b ? -1 : 1)));

/** The rows of `was` that are not in `is` as they were: written over, or gone. */
export function lostRows(was: Row[], is: Row[]) {
  const left = new Set(is.map(rowText));
  return was.filter((row) => !left.has(rowText(row)));
}

/** A row in a message to a person. */
export const showRow = (table: string, row: Row) => `${table} ${JSON.stringify(row).slice(0, 160)}`;
