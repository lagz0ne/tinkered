import {
  type Row,
  type Rows,
  type Shot,
  type World,
  changedIn,
  lostRows,
  rowsOf,
  showRow,
} from "./world";

/**
 * What a call wrote over or deleted, each as `table#key`, and the texts those rows held. Two calls
 * meet when one names, or writes, what the other writes: a person joins a team by its name while
 * another call gives that team a new one.
 */
export function marksOf(world: World.Schema, from: Shot, to: Shot) {
  const [was, is] = [rowsOf(world, from), rowsOf(world, to)];
  const marks = changedIn(world, from, to).flatMap((table) =>
    lostRows(was[table], is[table]).flatMap((row) => {
      const key = (world.keys[table] ?? Object.keys(row)).map((column) => String(row[column]));
      const texts = Object.values(row).filter((cell) => typeof cell === "string");
      return [`${table}#${key.join()}`, ...texts.filter((text) => text.length > 2)];
    }),
  );
  return new Set(marks);
}

/** Every number, and every text of two letters or more, in a value. */
function valuesIn(value: unknown): unknown[] {
  if (typeof value === "object" && value !== null) return Object.values(value).flatMap(valuesIn);
  if (typeof value === "number") return [value];
  return typeof value === "string" && value.length > 1 ? [value] : [];
}

type Found = { table: string; row: Row };

const pick = (rows: Rows, table: string, column: string, cell: unknown): Found[] =>
  rows[table].filter((row) => row[column] === cell).map((row) => ({ table, row }));

/** The rows that a row names, and the rows that name it. */
const nextTo = (links: World.Link[], rows: Rows, { table, row }: Found) =>
  links.flatMap((link) => {
    const names = link.table === table && row[link.column] !== null;
    return [
      ...(names ? pick(rows, link.to, link.at, row[link.column]) : []),
      ...(link.to === table ? pick(rows, link.table, link.column, row[link.at]) : []),
    ];
  });

/** The rows that some values lead to, up to four links away. */
function reachedFrom({ tables, links }: World.Schema, rows: Rows, values: ReadonlySet<unknown>) {
  const names = ([column, cell]: [string, unknown]) =>
    values.has(cell) && (typeof cell === "string" || column === "id");
  let next = tables.flatMap((table) =>
    rows[table]
      .filter((row) => Object.entries(row).some(names))
      .map((row): Found => ({ table, row })),
  );
  const known = new Set(next.map(({ row }) => row));

  for (let hop = 0; hop < 4; hop++) {
    next = next.flatMap((each) => nextTo(links, rows, each)).filter(({ row }) => !known.has(row));
    for (const { row } of next) known.add(row);
  }
  return known;
}

/**
 * Rows a call changed or deleted that it has no way to name: no value of its input or answer leads
 * to them. A write with its `where` lost, or with the wrong one, changes such rows.
 */
export function strangers(world: World.Schema, from: Shot, to: Shot, named: unknown) {
  const changed = changedIn(world, from, to);
  if (!changed.length) return [];

  const [was, is] = [rowsOf(world, from), rowsOf(world, to)];
  const known = reachedFrom(world, was, new Set(valuesIn(named)));
  return changed.flatMap((table) =>
    lostRows(was[table], is[table])
      .filter((row) => !known.has(row))
      .map((row) => showRow(table, row)),
  );
}

const plainName = (name: string) => name.replaceAll("_", "").toLowerCase();

/** The texts and numbers at the top of an input, by the name of their field. */
const topValues = (input: unknown) =>
  new Map(
    Object.entries(Object(input)).map(([field, value]) => [
      plainName(field),
      new Set<unknown>(
        [value].flat().filter((each) => typeof each === "string" || typeof each === "number"),
      ),
    ]),
  );

/**
 * Rows a call changed or deleted under another key than the one it names: it says `pid: "m1"`, and
 * the row of `m2` is not as it was. `id` never counts: each table has one.
 */
export function mistaken(world: World.Schema, from: Shot, to: Shot, input: unknown) {
  const said = topValues(input);
  const wants = (column: string) => said.get(plainName(column)) ?? new Set();
  const [was, is] = [rowsOf(world, from), rowsOf(world, to)];

  return changedIn(world, from, to).flatMap((table) => {
    const key = (world.keys[table] ?? []).filter((each) => each !== "id" && wants(each).size);
    return lostRows(was[table], is[table]).flatMap((row) => {
      const wrong = key.find((column) => !wants(column).has(row[column]));
      return wrong ? [`${wrong} of ${showRow(table, row)}`] : [];
    });
  });
}
