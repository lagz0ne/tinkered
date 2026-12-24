import { type Row, type Shot, type World, worldOf } from "./world";

export declare namespace SqliteWorld {
  /** A SQLite database, as `bun:sqlite` and `better-sqlite3` give it. */
  type Db = { rows: (sql: string) => Row[]; exec: (sql: string) => void };
}

const name = (text: string) => `"${text.replaceAll('"', '""')}"`;
const text = (value: string) => `'${value.replaceAll("'", "''")}'`;
/** A column that holds a moment as a number, as SQLite has no type for one. */
const timeKey = /(^|_)at$/;

/** A value of the snapshot as SQL. Bytes are kept as `{ "$bytes": "…" }`, for JSON has none. */
function literal(cell: unknown) {
  if (cell === null || cell === undefined) return "NULL";
  if (typeof cell === "string") return text(cell);
  if (typeof cell === "object" && "$bytes" in cell) return `x'${String(cell.$bytes)}'`;
  return String(Number(cell));
}

/**
 * The same as `pgWorld`, for SQLite: the database as a value. A search index (`fts5`) counts as one table, with no look at its own parts.
 */
export function sqliteWorld(
  db: SqliteWorld.Db,
  { keep = [], links: more = [] }: World.Options = {},
): World {
  const kept = new Set(keep);
  const tables = db
    .rows(
      `SELECT name FROM pragma_table_list WHERE schema = 'main' AND type IN ('table', 'virtual') ORDER BY 1`,
    )
    .map((row) => String(row.name))
    .filter((each) => !kept.has(each) && !each.startsWith("sqlite_"));
  const columns = new Map(
    tables.map((table) => [table, db.rows(`PRAGMA table_info(${name(table)})`)]),
  );
  const uniques = new Map(
    tables.map((table) => [
      table,
      db
        .rows(`PRAGMA index_list(${name(table)})`)
        .filter((index) => index.unique === 1 && index.origin !== "pk")
        .map((index) =>
          db
            .rows(`PRAGMA index_info(${name(String(index.name))})`)
            .map((each) => String(each.name)),
        ),
    ]),
  );
  const keyOf = (table: string) =>
    columns
      .get(table)!
      .filter(({ pk }) => Number(pk) > 0)
      .map((each) => String(each.name));
  const isText = (type: unknown) => /char|text|clob/i.test(String(type));
  const declared = tables.flatMap((table) =>
    db.rows(`PRAGMA foreign_key_list(${name(table)})`).map((each) => ({
      table,
      column: String(each.from),
      to: String(each.table),
      at: String(each.to ?? keyOf(String(each.table))[0]),
    })),
  );
  const links = [...declared, ...more];
  const facts = new Map(
    tables.map((table) => {
      const [key, more] = keyOf(table);
      const of = columns.get(table)!.map((each) => {
        const column = String(each.name);
        const link = links.find((one) => one.table === table && one.column === column);
        const id = column === key && !more && /^int/i.test(String(each.type));
        const refers = link && link.at === "id" ? { refers: link.to } : {};
        return [
          column,
          { time: timeKey.test(column) && !isText(each.type), id, ...refers },
        ] as const;
      });
      return [table, new Map(of)];
    }),
  );

  const counted = db.rows(`SELECT 1 FROM sqlite_schema WHERE name = 'sqlite_sequence'`).length > 0;
  const read = async (): Promise<Shot> => {
    const shot: Shot = { tables: {}, sequences: {} };
    for (const table of tables) {
      const cells = columns.get(table)!.map(({ name: column }) => {
        const cell = name(String(column));
        return `${text(String(column))}, CASE typeof(${cell}) WHEN 'blob' THEN json_object('$bytes', hex(${cell})) ELSE ${cell} END`;
      });
      const all = db.rows(`SELECT json_object(${cells.join(", ")}) AS row FROM ${name(table)}`);
      shot.tables[table] = `[${all
        .map(({ row }) => String(row))
        .toSorted()
        .join()}]`;
    }
    for (const { name: table, seq } of counted
      ? db.rows(`SELECT name, seq FROM sqlite_sequence`)
      : []) {
      shot.sequences[String(table)] = String(seq);
    }
    return shot;
  };

  const put = async (to: Shot, now: Shot) => {
    const other = tables.filter((table) => to.tables[table] !== now.tables[table]);
    const same = JSON.stringify(to.sequences) === JSON.stringify(now.sequences);
    if (!other.length && same) return;

    const back = other.flatMap((table) => {
      const all: Row[] = JSON.parse(to.tables[table]!);
      const names = columns.get(table)!.map((each) => String(each.name));
      const lines = all.map((row) => `(${names.map((column) => literal(row[column])).join()})`);
      const into = `INSERT INTO ${name(table)} (${names.map(name).join()}) VALUES`;
      return [`DELETE FROM ${name(table)};`, ...lines.map((line) => `${into} ${line};`)];
    });
    const counts = counted
      ? [
          `DELETE FROM sqlite_sequence;`,
          ...Object.entries(to.sequences).map(
            ([table, at]) =>
              `INSERT INTO sqlite_sequence (name, seq) VALUES (${text(table)}, ${at ?? 0});`,
          ),
        ]
      : [];
    db.exec(`PRAGMA foreign_keys = OFF; BEGIN;`);
    try {
      db.exec(`${back.join(" ")} ${counts.join(" ")} COMMIT;`);
    } catch (error) {
      db.exec(`ROLLBACK;`);
      throw error;
    } finally {
      db.exec(`PRAGMA foreign_keys = ON;`);
    }
  };

  const names = tables.flatMap((table) => {
    const own = new Set([...keyOf(table), ...uniques.get(table)!.flat()]);
    return columns
      .get(table)!
      .filter((each) => own.has(String(each.name)) && isText(each.type))
      .map((each) => [table, String(each.name)] as const);
  });
  const keys = new Map(
    tables.map((table) => [table, keyOf(table)] as const).filter(([, key]) => key.length),
  );
  const unique = new Set(
    tables.filter(
      (table) =>
        uniques.get(table)!.length ||
        keyOf(table).length > 1 ||
        names.some(([each]) => each === table),
    ),
  );
  return worldOf({ tables, unique, keys, names, facts, links }, { read, put });
}
