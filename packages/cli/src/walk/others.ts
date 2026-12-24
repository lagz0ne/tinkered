import { groupBy } from "./spread";
import {
  type Row,
  type Rows,
  type Shot,
  type World,
  idKey,
  mapLeaves,
  rowText,
  rowsOf,
  showRow,
} from "./world";

/** How far another person's id is from the id of the row it was made from. */
const far = 1_000_000;

/** The new names of other people's rows, so that none is the name of a row of mine. */
function newNames({ names, alike = {} }: World.Handle, both: Rows[]) {
  const all = Object.entries(names).flatMap(([table, columns]) =>
    columns
      .filter((column) => !alike[table]?.includes(column))
      .flatMap((column) => both.flatMap((rows) => rows[table].map((row) => row[column]))),
  );
  return new Map(
    all.filter((name) => typeof name === "string").map((name) => [name, `twin.${name}`]),
  );
}

/** A value with its ids moved and its names changed, at every depth. */
const moved = (value: unknown, isId: boolean, names: ReadonlyMap<string, string>) =>
  mapLeaves(
    value,
    (each, key) => {
      if (typeof each === "number") return idKey.test(key) ? each + far : each;
      return typeof each === "string" ? (names.get(each) ?? each) : each;
    },
    isId ? "id" : "",
  );

export declare namespace Others {
  type Placed = { shot: Shot; others: Rows };
}

/**
 * The same database with other people's rows beside it: those of `other`, a state of the same app,
 * under other ids and other names, with links only among themselves. They are stored first, and
 * mine in turned order, so a read that forgot its `where` or its `order by` meets the wrong row.
 */
export function placeOthers(world: World.Handle, shot: Shot, other: Shot): Others.Placed {
  const { tables, facts } = world;
  const shared = new Set(world.shared);
  const [mine, all] = [rowsOf(world, shot), rowsOf(world, other)];
  for (const table of shared) all[table] = [];
  const names = newNames(world, [all, mine]);

  const isId = (table: string, column: string) => {
    const { id, refers } = facts[table][column];
    return refers ? !shared.has(refers) : id || idKey.test(column);
  };
  const others = Object.fromEntries(
    tables.map((table) => [
      table,
      all[table].map((row): Row =>
        Object.fromEntries(
          Object.entries(row).map(([column, cell]) => [
            column,
            moved(cell, isId(table, column), names),
          ]),
        ),
      ),
    ]),
  );

  const both = tables.map((table) => [
    table,
    JSON.stringify([...others[table], ...mine[table].toReversed()]),
  ]);
  return { others, shot: { tables: Object.fromEntries(both), sequences: shot.sequences } };
}

/** Takes other people's rows out again: what is left, and each one that is not as it was. */
export function takeOthers(world: World.Schema, shot: Shot, others: Rows) {
  const touched: string[] = [];
  const rest = Object.entries(rowsOf(world, shot)).map(([table, all]) => {
    /** With no key, one of theirs may be the same as one of mine: only one of the two goes. */
    const left = groupBy(all, rowText);
    const gone = others[table].filter((row) => !left.get(rowText(row))?.pop());
    touched.push(...gone.map((row) => showRow(table, row)));

    return [table, JSON.stringify([...left.values()].flat())];
  });
  const own: Shot = { tables: Object.fromEntries(rest), sequences: shot.sequences };
  return { own, touched };
}
