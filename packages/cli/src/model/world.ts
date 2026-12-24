/* oxlint-disable eslint/complexity, tinker/body-steps -- a trial (2026-12-24): split these functions before it lands. */

export type Row = Record<string, unknown>;
export type Rows = Record<string, Row[]>;

/** All there is in the database at one moment, as text Postgres can take back with no loss. */
export type Shot = { tables: Record<string, string>; sequences: Record<string, string | null> };
/** Keys that hold a time inside a JSON value. */
const timeKey = /_at$|[a-z]At$/;
/** How far a twin's id is from the id of its row. */
export const far = 1_000_000;

/** A row as one text, whatever order its keys come in. */
const canonical = (row: Row) =>
  JSON.stringify(Object.entries(row).toSorted(([a], [b]) => (a < b ? -1 : 1)));

/** What an app says of other people's rows. */
export type Twin = {
  /** Tables whose rows rule everyone, such as the one flow that is on: they get no twin. */
  shared?: string[];
  /** Text columns that say which row is which with no unique index to tell so, by table. */
  names?: Record<string, string[]>;
  /** Columns of a key whose texts everyone uses alike, such as the folder "INBOX", by table. */
  alike?: Record<string, string[]>;
};

/** Keys that hold an id inside a JSON value or an answer. */
const idKey = /(^|_)ids?$|[a-z]Ids?$/;

export declare namespace World {
  /** What a database says of its tables: the rest of a world is worked out from this alone. */
  type Schema = {
    tables: string[];
    /** Tables where two inserts alone can meet: another unique key than the row's own id. */
    unique: Set<string>;
    /** The columns of each table's own key: they say which row is which. */
    keys: Map<string, string[]>;
    /** Text columns that say which row is which: a twin row needs its own value there. */
    names: (readonly [table: string, column: string])[];
    facts: Map<string, Map<string, { time: boolean; id: boolean; refers?: string }>>;
    /** How rows refer to each other: a column, and the table and column it names. */
    links: Link[];
  };
  /** A column that names a row of another table by a column of that table. */
  type Link = { table: string; column: string; to: string; at: string };
  type Options = {
    /** Tables that stay as they are, such as the list of migrations. */
    keep?: string[];
    /** Links the database has no foreign key for: without them, their rows look like strangers. */
    links?: Link[];
  };
  /** Reads the database whole, and puts it back; `now` is what it holds, so only what differs is written. */
  type Store = { read: () => Promise<Shot>; put: (to: Shot, now: Shot) => Promise<void> };
}

/** A database as a value, whatever keeps it: compared, twinned and marked by its schema alone. */
export function worldOf(
  { tables, unique, keys, names, facts, links }: World.Schema,
  { read, put }: World.Store,
) {
  const rows = (shot: Shot): Rows =>
    Object.fromEntries(tables.map((each) => [each, JSON.parse(shot.tables[each]!) as Row[]]));

  const plain = (each: unknown): unknown => {
    if (Array.isArray(each)) return each.map(plain);
    if (typeof each !== "object" || each === null) return each;
    return Object.fromEntries(
      Object.entries(each).map(([key, inner]) => [
        key,
        idKey.test(key) ? "#" : timeKey.test(key) && inner !== null ? "time" : plain(inner),
      ]),
    );
  };

  /**
   * The rows as a set with no ids and no times: which id a row got, and when, says nothing of an
   * order of two calls. A row that refers to another carries what that other row holds.
   */
  const shape = (shot: Shot, noise: ReadonlySet<string> = new Set()) => {
    const all = rows(shot);
    const seen = new Map<string, string>();
    const shown = (table: string, row: Row, deep: number): string => {
      const key = `${table}:${String(row.id)}:${deep}`;
      const known = seen.get(key);
      if (known) return known;
      const of = facts.get(table)!;
      const cells = Object.entries(row).flatMap(([column, cell]) => {
        const fact = of.get(column)!;
        if (fact.id) return [];
        if (noise.has(`${table}.${column}`)) return [`${column}:any`];
        if (fact.time) return [`${column}:${cell === null ? "null" : "time"}`];
        if (fact.refers && cell !== null) {
          const there = deep > 2 ? undefined : all[fact.refers]?.find(({ id }) => id === cell);
          return [`${column}:${there ? shown(fact.refers, there, deep + 1) : "#"}`];
        }
        if (typeof cell === "number" && idKey.test(column)) return [`${column}:#`];
        return [`${column}:${JSON.stringify(plain(cell))}`];
      });
      const text = `{${cells.join(" ")}}`;
      if (row.id !== undefined) seen.set(key, text);
      return text;
    };
    return Object.fromEntries(
      tables.map((table) => [table, all[table]!.map((row) => shown(table, row, 0)).sort()]),
    );
  };

  /** The rows as they are, ids too, but for times and `noise`: for two runs of one call from one place. */
  const exact = (shot: Shot, noise: ReadonlySet<string> = new Set()) => {
    const all = rows(shot);
    return tables
      .map((table) =>
        all[table]!.map((row) =>
          JSON.stringify(
            Object.entries(row).map(([column, cell]) =>
              cell !== null &&
              (facts.get(table)!.get(column)!.time || noise.has(`${table}.${column}`))
                ? 0
                : cell,
            ),
          ),
        )
          .sort()
          .join(),
      )
      .join("|");
  };

  /**
   * Columns that two runs of the same calls from the same place fill in two ways: a clock, a random
   * name. Only the same row counts, by its key: the order Postgres keeps rows in says nothing, and
   * a column wrongly called noise would hide every fault in it.
   */
  const noiseOf = (one: Shot, two: Shot) => {
    const [a, b] = [rows(one), rows(two)];
    return tables.flatMap((table) => {
      const key = keys.get(table);
      if (!key || one.tables[table] === two.tables[table]) return [];
      const same = (row: Row) => JSON.stringify(key.map((column) => row[column]));
      const others = new Map(b[table]!.map((row) => [same(row), row]));
      return a[table]!.flatMap((row) => {
        const other = others.get(same(row));
        if (!other) return [];
        return Object.keys(row)
          .filter((column) => JSON.stringify(row[column]) !== JSON.stringify(other[column]))
          .map((column) => `${table}.${column}`);
      });
    });
  };

  /**
   * What a call wrote over or deleted, each as `table#key`, and the texts those rows held. Two
   * calls meet when one names, or writes, what the other writes: a person joins a team by its name
   * while another call gives that team a new one.
   */
  const marksOf = (before: Shot, after: Shot) => {
    const marks = new Set<string>();
    for (const table of tables) {
      if (before.tables[table] === after.tables[table]) continue;
      const left = new Set(rows(after)[table]!.map(canonical));
      for (const row of rows(before)[table]!) {
        if (left.has(canonical(row))) continue;
        marks.add(
          `${table}#${(keys.get(table) ?? Object.keys(row)).map((each) => String(row[each])).join()}`,
        );
        for (const cell of Object.values(row)) {
          if (typeof cell === "string" && cell.length > 2) marks.add(cell);
        }
      }
    }
    return marks;
  };

  /**
   * Rows a call changed or deleted that it has no way to name: no value of its input leads to
   * them, not even through the rows that refer to each other. A write with its `where` lost, or
   * with the wrong one, changes such rows.
   */
  const strangers = (before: Shot, after: Shot, named: unknown[]) => {
    const other = tables.filter((table) => before.tables[table] !== after.tables[table]);
    if (!other.length) return [];
    const [was, is] = [rows(before), rows(after)];
    const values = new Set<unknown>();
    const collect = (each: unknown): void => {
      if (typeof each === "object" && each !== null) {
        for (const inner of Object.values(each)) collect(inner);
      } else if (typeof each === "number" || (typeof each === "string" && each.length > 1)) {
        values.add(each);
      }
    };
    named.forEach(collect);

    const known = new Set<Row>();
    let next: [string, Row][] = tables.flatMap((table) =>
      was[table]!.filter((row) =>
        Object.entries(row).some(
          ([column, cell]) => values.has(cell) && (typeof cell === "string" || column === "id"),
        ),
      ).map((row): [string, Row] => [table, row]),
    );
    for (const [, row] of next) known.add(row);
    for (let hop = 0; hop < 4 && next.length; hop++) {
      const found: [string, Row][] = [];
      for (const [table, row] of next) {
        for (const link of links) {
          const pairs: [string, (each: Row) => boolean][] = [];
          if (link.table === table && row[link.column] !== null) {
            pairs.push([link.to, (each) => each[link.at] === row[link.column]]);
          }
          if (link.to === table) {
            pairs.push([link.table, (each) => each[link.column] === row[link.at]]);
          }
          for (const [there, same] of pairs) {
            for (const each of was[there]!) {
              if (known.has(each) || !same(each)) continue;
              known.add(each);
              found.push([there, each]);
            }
          }
        }
      }
      next = found;
    }
    return other.flatMap((table) => {
      const left = new Set(is[table]!.map((row) => JSON.stringify(row)));
      return was[table]!.filter((row) => !known.has(row) && !left.has(JSON.stringify(row))).map(
        (row) => `${table} ${JSON.stringify(row).slice(0, 160)}`,
      );
    });
  };

  /**
   * Rows a call changed or deleted under another key than the one it names: it says `pid: "m1"`,
   * and the row of `m2` is not as it was. Only a field at the top of the input that has the name of
   * a key column counts, and never `id`, which each table has. A new row is not a change.
   */
  const mistaken = (before: Shot, after: Shot, input: unknown) => {
    const plainName = (each: string) => each.replaceAll("_", "").toLowerCase();
    const said = new Map(
      Object.entries(Object(input)).flatMap(([field, value]) => {
        const all = (Array.isArray(value) ? value : [value]).filter(
          (each) => typeof each === "string" || typeof each === "number",
        );
        return all.length ? [[plainName(field), new Set<unknown>(all)] as const] : [];
      }),
    );
    return tables.flatMap((table) => {
      if (before.tables[table] === after.tables[table]) return [];
      const named = (keys.get(table) ?? []).flatMap((column) => {
        const wants = column === "id" ? undefined : said.get(plainName(column));
        return wants ? [[column, wants] as const] : [];
      });
      if (!named.length) return [];
      const left = new Set(rows(after)[table]!.map(canonical));
      return rows(before)[table]!.flatMap((row) => {
        const wrong = named.find(([column, wants]) => !wants.has(row[column]));
        if (!wrong || left.has(canonical(row))) return [];
        return [`${table}.${wrong[0]}: ${JSON.stringify(row).slice(0, 160)}`];
      });
    });
  };

  /**
   * The same database with other people's rows beside it: those of `other`, a state of the same
   * app, under other ids and other names, with links only among themselves. These twins are stored first and the rest in turned order, so a read that forgot
   * its `where` or its `order by` meets the wrong row. `shared` names tables that rule everyone.
   */
  const twin = (
    shot: Shot,
    other: Shot,
    { shared: rule = [], names: more = {}, alike = {} }: Twin = {},
  ) => {
    const shared = new Set(rule);
    const own = [
      ...names,
      ...Object.entries(more).flatMap(([table, all]) =>
        all.map((column) => [table, column] as const),
      ),
    ];
    const [mine, all] = [rows(shot), rows(other)];
    const renamed = new Map<string, string>();
    for (const [table, column] of own) {
      if (shared.has(table) || alike[table]?.includes(column)) continue;
      for (const row of all[table] ?? []) {
        if (typeof row[column] === "string") renamed.set(row[column], `twin.${row[column]}`);
      }
    }
    const moved = (cell: unknown, isId: boolean): unknown => {
      if (Array.isArray(cell)) return cell.map((each) => moved(each, isId));
      if (typeof cell === "object" && cell !== null) {
        return Object.fromEntries(
          Object.entries(cell).map(([key, inner]) => [key, moved(inner, idKey.test(key))]),
        );
      }
      if (typeof cell === "number") return isId ? cell + far : cell;
      return typeof cell === "string" ? (renamed.get(cell) ?? cell) : cell;
    };
    const twins = Object.fromEntries(
      tables.map((table): [string, Row[]] => {
        if (shared.has(table)) return [table, []];
        const of = facts.get(table)!;
        const isId = (column: string) => {
          const { id, refers } = of.get(column)!;
          return refers ? !shared.has(refers) : id || idKey.test(column);
        };
        return [
          table,
          all[table]!.map((row) =>
            Object.fromEntries(
              Object.entries(row).map(([column, cell]) => [column, moved(cell, isId(column))]),
            ),
          ),
        ];
      }),
    );
    const both = Object.fromEntries(
      tables.map((table) => {
        const text = JSON.stringify([...twins[table]!, ...mine[table]!.toReversed()]);
        return [table, text];
      }),
    );
    return { shot: { tables: both, sequences: shot.sequences }, twins };
  };

  /** Takes the twins out again: what is left, and each twin that is no longer as it was. */
  const apart = (shot: Shot, twins: Rows) => {
    const touched: string[] = [];
    const rest = Object.entries(rows(shot)).map(([table, all]) => {
      const left = new Map<string, Row>(all.map((row) => [canonical(row), row]));
      for (const row of twins[table]!) {
        if (!left.delete(canonical(row))) {
          touched.push(`${table} ${JSON.stringify(row).slice(0, 160)}`);
        }
      }
      return [table, JSON.stringify([...left.values()])];
    });
    const own: Shot = { tables: Object.fromEntries(rest), sequences: shot.sequences };
    return { own, touched };
  };

  return {
    tables,
    unique,
    marksOf,
    strangers,
    mistaken,
    read,
    put,
    rows,
    shape,
    exact,
    noiseOf,
    plain,
    twin,
    apart,
  };
}

export type World = ReturnType<typeof worldOf>;
