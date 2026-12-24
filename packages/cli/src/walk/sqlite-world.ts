import { type Row, type Shot, type World, createWorld } from "./world";

export declare namespace SqliteWorld {
  /** A SQLite database: `bun:sqlite`, `node:sqlite` and `better-sqlite3` all give these two. */
  type Db = { rows: (sql: string) => Row[]; exec: (sql: string) => void };
}

const name = (text: string) => `"${text.replaceAll('"', '""')}"`;
const quote = (text: string) => `'${text.replaceAll("'", "''")}'`;

/** A column that holds a moment as a number: SQLite has no type for one. */
const timeKey = /(^|_)at$/;
const isText = (type: unknown) => /char|text|clob/i.test(String(type));

/** A value of the snapshot as SQL. Bytes are kept as `{ "$bytes": "…" }`, for JSON has none. */
function literal(cell: unknown) {
  if (cell === null || cell === undefined) return "NULL";
  if (typeof cell === "string") return quote(cell);
  if (typeof cell === "object" && "$bytes" in cell) return `x'${String(cell.$bytes)}'`;
  return String(Number(cell));
}

type Table = {
  table: string;
  columns: { column: string; type: string; key: boolean }[];
  /** The columns of each unique index but the key's own. */
  uniques: string[][];
  links: Row[];
};

function readTable({ rows }: SqliteWorld.Db, table: string): Table {
  const uniques = rows(`PRAGMA index_list(${name(table)})`).filter(
    (index) => index.unique === 1 && index.origin !== "pk",
  );
  return {
    table,
    columns: rows(`PRAGMA table_info(${name(table)})`).map((each) => ({
      column: String(each.name),
      type: String(each.type),
      key: Number(each.pk) > 0,
    })),
    uniques: uniques.map((index) =>
      rows(`PRAGMA index_info(${name(String(index.name))})`).map((each) => String(each.name)),
    ),
    links: rows(`PRAGMA foreign_key_list(${name(table)})`),
  };
}

const keyOf = ({ columns }: Table) => columns.filter(({ key }) => key).map(({ column }) => column);

/** The text columns of its key and its unique indexes. */
function namesOf(each: Table) {
  const own = new Set([...keyOf(each), ...each.uniques.flat()]);
  return each.columns
    .filter(({ column, type }) => own.has(column) && isText(type))
    .map(({ column }) => column);
}

/** Its search indexes (`fts5`) count as one table each, with no look at their own parts. */
function readTables(db: SqliteWorld.Db, keep: string[]) {
  const all = db.rows(
    `SELECT name FROM pragma_table_list WHERE schema = 'main' AND type IN ('table', 'virtual') ORDER BY 1`,
  );
  return all
    .map((row) => String(row.name))
    .filter((table) => !keep.includes(table) && !table.startsWith("sqlite_"))
    .map((table) => readTable(db, table));
}

function schemaOf(tables: Table[], more: World.Link[]): World.Schema {
  const keys = Object.fromEntries(tables.map((each) => [each.table, keyOf(each)]));
  const names = Object.fromEntries(tables.map((each) => [each.table, namesOf(each)]));
  const links = tables.flatMap(({ table, links }) =>
    links.map((each) => {
      const to = String(each.table);
      return { table, column: String(each.from), to, at: String(each.to ?? keys[to][0]) };
    }),
  );
  const factOf = ({ table }: Table, { column, type }: Table["columns"][number]): World.Fact => {
    const id = keys[table].join() === column && /^int/i.test(type);
    const link = [...links, ...more].find(
      (each) => each.table === table && each.column === column && each.at === "id",
    );
    return {
      time: timeKey.test(column) && !isText(type),
      id,
      ...(link ? { refers: link.to } : {}),
    };
  };

  return {
    tables: tables.map(({ table }) => table),
    keys,
    names,
    links,
    facts: Object.fromEntries(
      tables.map((each) => [
        each.table,
        Object.fromEntries(each.columns.map((column) => [column.column, factOf(each, column)])),
      ]),
    ),
    unique: new Set(
      tables
        .filter(
          ({ table, uniques }) => uniques.length || keys[table].length > 1 || names[table].length,
        )
        .map(({ table }) => table),
    ),
  };
}

function createStore(db: SqliteWorld.Db, tables: Table[]): World.Store {
  const counted = db.rows(`SELECT 1 FROM sqlite_schema WHERE name = 'sqlite_sequence'`).length > 0;

  const readRows = ({ table, columns }: Table) => {
    const cells = columns.map(({ column }) => {
      const cell = name(column);
      return `${quote(column)}, CASE typeof(${cell}) WHEN 'blob' THEN json_object('$bytes', hex(${cell})) ELSE ${cell} END`;
    });
    const all = db.rows(`SELECT json_object(${cells.join(", ")}) AS row FROM ${name(table)}`);
    return `[${all
      .map(({ row }) => String(row))
      .toSorted()
      .join()}]`;
  };
  const writeRows = ({ table, columns }: Table, text: string) => {
    const rows: Row[] = JSON.parse(text);
    const into = `INSERT INTO ${name(table)} (${columns.map(({ column }) => name(column)).join()})`;
    const lines = rows.map((row) => columns.map(({ column }) => literal(row[column])).join());
    return [`DELETE FROM ${name(table)};`, ...lines.map((line) => `${into} VALUES (${line});`)];
  };
  const writeSequences = (sequences: Shot["sequences"]) => [
    `DELETE FROM sqlite_sequence;`,
    ...Object.entries(sequences).map(
      ([table, at]) =>
        `INSERT INTO sqlite_sequence (name, seq) VALUES (${quote(table)}, ${at ?? 0});`,
    ),
  ];

  return {
    read: async () => {
      const sequences = counted ? db.rows(`SELECT name, seq FROM sqlite_sequence ORDER BY 1`) : [];
      return {
        tables: Object.fromEntries(tables.map((each) => [each.table, readRows(each)])),
        sequences: Object.fromEntries(
          sequences.map((each) => [String(each.name), String(each.seq)]),
        ),
      };
    },
    put: async (to, now) => {
      const other = tables.filter(({ table }) => to.tables[table] !== now.tables[table]);
      const same = JSON.stringify(to.sequences) === JSON.stringify(now.sequences);
      if (!other.length && same) return;

      const writes = [
        ...other.flatMap((each) => writeRows(each, to.tables[each.table])),
        ...(counted ? writeSequences(to.sequences) : []),
      ];
      db.exec(`PRAGMA foreign_keys = OFF; BEGIN;`);
      try {
        db.exec(`${writes.join(" ")} COMMIT;`);
      } catch (error) {
        db.exec(`ROLLBACK;`);
        throw error;
      } finally {
        db.exec(`PRAGMA foreign_keys = ON;`);
      }
    },
  };
}

/**
 * A SQLite database as a value, as `pgWorld` gives one of Postgres. It has no gate: SQLite lets
 * one writer in at a time, so the statements of two calls are the app's own to order.
 */
export function sqliteWorld(db: SqliteWorld.Db, options: World.Options = {}): World.Handle {
  const tables = readTables(db, options.keep ?? []);
  return createWorld(schemaOf(tables, options.links ?? []), createStore(db, tables), options);
}
