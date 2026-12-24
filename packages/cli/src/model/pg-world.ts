import { type Shot, type World, worldOf } from "./world";

/* oxlint-disable eslint/complexity, tinker/body-steps -- a trial (2026-12-24): split these functions before it lands. */
/** Runs one text of SQL, which may hold many statements, and gives the rows of the last one. */
export type Query = (text: string) => Promise<Record<string, unknown>[]>;

const name = (text: string) => `"${text.replaceAll('"', '""')}"`;
const value = (text: string) => `'${text.replaceAll("'", "''")}'`;

/**
 * The database as a value: read it whole, put it back whole, compare two of them. `keep` names
 * tables that stay as they are, such as the list of migrations.
 */
export async function pgWorld(query: Query, keep: string[] = []) {
  const kept = new Set(keep);
  const tables = (
    await query(`SELECT tablename AS name FROM pg_tables WHERE schemaname = 'public' ORDER BY 1`)
  ).flatMap(({ name }) => (kept.has(String(name)) ? [] : [String(name)]));
  const columns = await query(`
SELECT c.relname AS table, a.attname AS column,
  a.atttypid IN ('timestamp'::regtype, 'timestamptz'::regtype) AS time,
  COALESCE((SELECT true FROM pg_index i WHERE i.indrelid = c.oid AND i.indisprimary
    AND i.indnatts = 1 AND a.attnum = ANY (i.indkey) AND a.atttypid IN ('int4'::regtype, 'int8'::regtype)), false) AS id,
  (SELECT f.relname FROM pg_constraint k JOIN pg_class f ON f.oid = k.confrelid
    WHERE k.contype = 'f' AND k.conrelid = c.oid AND k.conkey = ARRAY[a.attnum] LIMIT 1) AS refers,
  (SELECT fa.attname FROM pg_constraint k JOIN pg_attribute fa ON fa.attrelid = k.confrelid AND fa.attnum = k.confkey[1]
    WHERE k.contype = 'f' AND k.conrelid = c.oid AND k.conkey = ARRAY[a.attnum] LIMIT 1) AS refers_to
FROM pg_class c JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r'`);
  /** Tables where two inserts alone can meet: another unique key than the row's own id. */
  const unique = new Set(
    (
      await query(`SELECT DISTINCT c.relname AS name FROM pg_index i JOIN pg_class c ON c.oid = i.indrelid
WHERE i.indisunique AND NOT i.indisprimary AND c.relnamespace = 'public'::regnamespace`)
    ).map((row) => String(row.name)),
  );
  /** The columns of each table's own key: they say which row is which. */
  const keys = new Map<string, string[]>();
  for (const { table, column } of await query(`SELECT c.relname AS table, a.attname AS column
FROM pg_index i JOIN pg_class c ON c.oid = i.indrelid
JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum = ANY (i.indkey)
WHERE i.indisprimary AND c.relnamespace = 'public'::regnamespace`)) {
    keys.set(String(table), [...(keys.get(String(table)) ?? []), String(column)]);
  }
  /** Text columns that say which row is which: a twin row needs its own value there. */
  const names = (
    await query(`SELECT DISTINCT c.relname AS table, a.attname AS column
FROM pg_index i JOIN pg_class c ON c.oid = i.indrelid
JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum = ANY (i.indkey)
WHERE i.indisunique AND c.relnamespace = 'public'::regnamespace AND a.atttypid IN ('text'::regtype, 'varchar'::regtype)`)
  ).map(({ table, column }) => [String(table), String(column)] as const);
  const facts = new Map<string, Map<string, { time: boolean; id: boolean; refers?: string }>>();
  for (const each of columns) {
    const of = facts.get(String(each.table)) ?? new Map();
    const refers = each.refers && each.refers_to === "id" ? { refers: String(each.refers) } : {};
    of.set(String(each.column), { time: each.time === true, id: each.id === true, ...refers });
    facts.set(String(each.table), of);
  }

  // Rows in the order of their text: the order Postgres keeps them in may change with no write.
  const reading = [
    ...tables.map(
      (each) =>
        `SELECT 't' AS kind, ${value(each)} AS name, (SELECT jsonb_agg(to_jsonb(x) ORDER BY to_jsonb(x)::text)::text FROM ${name(each)} x) AS value`,
    ),
    `SELECT 's', sequencename, last_value::text FROM pg_sequences WHERE schemaname = 'public'`,
  ].join(" UNION ALL ");

  const read = async (): Promise<Shot> => {
    const shot: Shot = { tables: {}, sequences: {} };
    for (const { kind, name, value } of await query(reading)) {
      if (kind === "s") shot.sequences[String(name)] = value === null ? null : String(value);
      else shot.tables[String(name)] = value === null ? "[]" : String(value);
    }
    return shot;
  };

  /** Puts the database at `to`; `now` is what it holds, so only what differs is written. */
  const put = async (to: Shot, now: Shot) => {
    const other = tables.filter((each) => to.tables[each] !== now.tables[each]);
    const ahead = Object.keys(to.sequences).filter(
      (each) => to.sequences[each] !== now.sequences[each],
    );
    if (!other.length && !ahead.length) return;
    const rows = other.map((each) => {
      const all = to.tables[each]!;
      const back = `INSERT INTO ${name(each)} OVERRIDING SYSTEM VALUE SELECT * FROM jsonb_populate_recordset(NULL::${name(each)}, ${value(all)})`;
      return `DELETE FROM ${name(each)}; ${all === "[]" ? "" : `${back};`}`;
    });
    const counts = ahead.map((each) => {
      const at = to.sequences[each];
      return `SELECT setval(${value(name(each))}, ${at ?? 1}, ${at !== null});`;
    });
    await query(
      `BEGIN; SET LOCAL session_replication_role = replica; ${rows.join(" ")} ${counts.join(" ")} COMMIT;`,
    );
  };

  /** How rows refer to each other: a column, and the table and column it names. */
  const links = columns.flatMap((each) =>
    each.refers
      ? [
          {
            table: String(each.table),
            column: String(each.column),
            to: String(each.refers),
            at: String(each.refers_to),
          },
        ]
      : [],
  );

  return worldOf({ tables, unique, keys, names, facts, links }, { read, put });
}

export type PgWorld = World;
