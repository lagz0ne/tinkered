import {
  type Row,
  type Rows,
  type Shot,
  type World,
  idKey,
  mapLeaves,
  rowsOf,
  timeKey,
} from "./world";

export declare namespace Shape {
  /** What no two runs of one call give alike, such as a clock or a random name. */
  type Noise = { columns: Set<string>; fields: Set<string> };
  /** What calls said, and the database after them. */
  type End = { ops: string[]; said: unknown[]; shot: Shot };
}

/** An answer with its ids and times hidden: which id a row got says nothing of the call. */
const plain = (value: unknown) =>
  mapLeaves(value, (each, key) => {
    if (each === null || each === undefined) return each;
    if (idKey.test(key)) return "#";
    return each instanceof Date || timeKey.test(key) ? "time" : each;
  });

/** A value with the fields in `fresh` hidden. */
function blur(value: unknown, at: string, fresh: ReadonlySet<string>): unknown {
  if (fresh.has(at)) return "~";
  if (Array.isArray(value)) return value.map((each) => blur(each, `${at}.*`, fresh));
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(
    Object.entries(value).map(([name, each]) => [name, blur(each, `${at}.${name}`, fresh)]),
  );
}

/** What a call answered, as text that a second run of it gives again. */
export const answerText = (op: string, said: unknown, { fields }: Shape.Noise) =>
  JSON.stringify(blur(plain(said), op, fields)) ?? "nothing";

/** Writes the rows of one shot with no ids: a row that refers to another carries what that holds. */
function rowWriter({ facts }: World.Schema, all: Rows, noise: Shape.Noise) {
  const seen = new Map<string, string>();

  const linked = (table: string, id: unknown, deep: number) => {
    const row = deep > 2 ? undefined : all[table]?.find((each) => each.id === id);
    return row ? write(table, row, deep + 1) : "#";
  };
  const cellText = (table: string, column: string, cell: unknown, deep: number) => {
    const { time, refers } = facts[table][column];
    if (noise.columns.has(`${table}.${column}`)) return "any";

    if (cell === null) return "null";
    if (time) return "time";

    if (refers) return linked(refers, cell, deep);
    return typeof cell === "number" && idKey.test(column) ? "#" : JSON.stringify(plain(cell));
  };
  const write = (table: string, row: Row, deep = 0): string => {
    const key = `${table}:${String(row.id)}:${deep}`;
    const known = row.id === undefined ? undefined : seen.get(key);
    if (known) return known;

    const cells = Object.entries(row)
      .filter(([column]) => !facts[table][column].id)
      .map(([column, cell]) => `${column}:${cellText(table, column, cell, deep)}`);
    const text = `{${cells.join(" ")}}`;
    seen.set(key, text);
    return text;
  };
  return write;
}

/** The rows of each table as a set of texts with no ids and no times. */
export function shapeOf(world: World.Schema, shot: Shot, noise: Shape.Noise) {
  const all = rowsOf(world, shot);
  const write = rowWriter(world, all, noise);
  return Object.fromEntries(
    world.tables.map((table) => [table, all[table].map((row) => write(table, row)).toSorted()]),
  );
}

const isObject = (value: unknown): value is object => typeof value === "object" && value !== null;

/** Where two answers of the same call differ in a text or a number; a list is one place. */
function unlike(one: unknown, two: unknown, at: string): string[] {
  if (isObject(one) && isObject(two)) {
    const other = new Map(Object.entries(two));
    return Object.entries(one).flatMap(([name, value]) =>
      unlike(value, other.get(name), `${at}.${Array.isArray(one) ? "*" : name}`),
    );
  }

  const isText = ["string", "number"].includes(typeof one) && typeof one === typeof two;
  return isText && one !== two ? [at] : [];
}

/**
 * Columns that two runs fill in two ways. Only the same row counts, by its key: a column wrongly
 * called noise would hide every fault in it.
 */
function unlikeColumns({ tables, keys }: World.Schema, one: Rows, two: Rows) {
  return tables.flatMap((table) => {
    const key = keys[table] ?? [];
    if (!key.length) return [];

    const nameOf = (row: Row) => JSON.stringify(key.map((column) => row[column]));
    const others = new Map(two[table].map((row) => [nameOf(row), row]));
    return one[table].flatMap((row) => {
      const other = others.get(nameOf(row)) ?? row;
      return Object.keys(row)
        .filter((column) => JSON.stringify(row[column]) !== JSON.stringify(other[column]))
        .map((column) => `${table}.${column}`);
    });
  });
}

/**
 * Learns the noise from two runs of the same calls, in the same order, from the same place. Two
 * runs of a race must never teach it: they can differ because of the race.
 */
export function learn(world: World.Schema, noise: Shape.Noise, one: Shape.End, two: Shape.End) {
  for (const column of unlikeColumns(world, rowsOf(world, one.shot), rowsOf(world, two.shot))) {
    noise.columns.add(column);
  }
  for (const [call, op] of one.ops.entries()) {
    for (const field of unlike(plain(one.said[call]), plain(two.said[call]), op)) {
      noise.fields.add(field);
    }
  }
}
