import { type Gate, openGate } from "./gate";
import { type Row, type Shot, type World, createWorld } from "./world";

export declare namespace PgWorld {
  /** Runs one text of SQL, which may hold many statements, and gives the rows of the last one. */
  type Query = (text: string) => Promise<Row[]>;
  type Options = World.Options & {
    /** The database's own address. With it the world has a `gate`, for two calls at once. */
    url?: string;
  };
  type Gated = World.Handle & { gate: Gate.Handle };
}

const name = (text: string) => `"${text.replaceAll('"', '""')}"`;
const value = (text: string) => `'${text.replaceAll("'", "''")}'`;

const ours = `n.nspname = 'public' AND c.relkind = 'r'`;

const columnsSql = `
SELECT c.relname AS table, a.attname AS column,
  a.atttypid IN ('timestamp'::regtype, 'timestamptz'::regtype) AS time,
  a.atttypid IN ('int4'::regtype, 'int8'::regtype) AS whole,
  a.atttypid IN ('text'::regtype, 'varchar'::regtype) AS text,
  COALESCE(a.attnum = ANY (p.indkey), false) AS key,
  a.attgenerated = '' AS written,
  EXISTS (SELECT 1 FROM pg_index i WHERE i.indrelid = c.oid AND i.indisunique
    AND a.attnum = ANY (i.indkey)) AS named,
  EXISTS (SELECT 1 FROM pg_index i WHERE i.indrelid = c.oid AND i.indisunique
    AND NOT i.indisprimary) AS other_key,
  f.relname AS refers, fa.attname AS refers_to
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
LEFT JOIN pg_index p ON p.indrelid = c.oid AND p.indisprimary
LEFT JOIN pg_constraint k ON k.contype = 'f' AND k.conrelid = c.oid AND k.conkey = ARRAY[a.attnum]
LEFT JOIN pg_class f ON f.oid = k.confrelid
LEFT JOIN pg_attribute fa ON fa.attrelid = k.confrelid AND fa.attnum = k.confkey[1]
WHERE ${ours} ORDER BY c.relname, a.attnum`;

/** What one table's columns say, as the walk reads them. */
function factsOf(columns: Row[]) {
  const key = columns.filter((each) => each.key).map((each) => String(each.column));
  const facts = columns.map((each): [string, World.Fact] => {
    const id = each.key === true && key.length === 1 && each.whole === true;
    return [String(each.column), { time: each.time === true, id }];
  });
  return { key, facts: Object.fromEntries(facts) };
}

const linkOf = (each: Row): World.Link[] =>
  each.refers === null
    ? []
    : [
        {
          table: String(each.table),
          column: String(each.column),
          to: String(each.refers),
          at: String(each.refers_to),
        },
      ];

function schemaOf(all: Row[]): World.Schema {
  const tables = [...new Set(all.map((each) => String(each.table)))].map((table) => {
    const columns = all.filter((each) => each.table === table);
    return { table, columns, ...factsOf(columns) };
  });
  const named = (columns: Row[]) =>
    columns.filter((each) => each.named && each.text).map((each) => String(each.column));

  return {
    tables: tables.map(({ table }) => table),
    facts: Object.fromEntries(tables.map(({ table, facts }) => [table, facts])),
    keys: Object.fromEntries(tables.map(({ table, key }) => [table, key])),
    names: Object.fromEntries(tables.map(({ table, columns }) => [table, named(columns)])),
    unique: new Set(all.filter((each) => each.other_key).map((each) => String(each.table))),
    links: all.flatMap(linkOf),
  };
}

async function createStore(
  query: PgWorld.Query,
  tables: string[],
  columns: Row[],
): Promise<World.Store> {
  /** Rows in the order of their text: the order Postgres keeps them in may change with no write. */
  const readRows = (table: string) =>
    `SELECT 't', ${value(table)}, (SELECT jsonb_agg(to_jsonb(x) ORDER BY to_jsonb(x)::text)::text FROM ${name(table)} x)`;
  const readAll = [
    ...tables.map(readRows),
    `SELECT 's', sequencename::text, last_value::text FROM pg_sequences WHERE schemaname = 'public'`,
  ].join(" UNION ALL ");
  /**
   * The read is a function of the database, so Postgres plans it once and not at each call. It has
   * a schema of its own: the walk takes no table from there.
   */
  const makeRead = `
CREATE SCHEMA IF NOT EXISTS tinker_walk;
CREATE OR REPLACE FUNCTION tinker_walk.read() RETURNS TABLE (kind text, name text, value text)
LANGUAGE plpgsql AS ${value(`BEGIN RETURN QUERY ${readAll}; END`)}`;

  /** The type is told with its schema: a table may have the name of a built-in type, as `box`. */
  const writeRows = (table: string, rows: string) => {
    const written = columns.filter((each) => each.table === table && each.written);
    const list = written.map((each) => name(String(each.column))).join();
    const from = `jsonb_populate_recordset(NULL::public.${name(table)}, ${value(rows)})`;
    return `DELETE FROM ${name(table)}; INSERT INTO ${name(table)} (${list}) OVERRIDING SYSTEM VALUE SELECT ${list} FROM ${from};`;
  };
  const writeSequence = (sequence: string, at: string | null) =>
    `SELECT setval(${value(name(sequence))}, ${at ?? 1}, ${at !== null});`;

  await query(makeRead);
  return {
    read: async () => {
      const shot: Shot = { tables: {}, sequences: {} };
      for (const { kind, name, value } of await query("SELECT * FROM tinker_walk.read()")) {
        const text = value === null ? null : String(value);
        if (kind === "s") shot.sequences[String(name)] = text;
        else shot.tables[String(name)] = text ?? "[]";
      }
      return shot;
    },
    put: async (to, now) => {
      const rows = tables
        .filter((table) => to.tables[table] !== now.tables[table])
        .map((table) => writeRows(table, to.tables[table]));
      const sequences = Object.entries(to.sequences)
        .filter(([each, at]) => at !== now.sequences[each])
        .map(([each, at]) => writeSequence(each, at));
      const writes = [...rows, ...sequences];
      if (!writes.length) return;

      const alone = `SET LOCAL session_replication_role = replica;`;
      await query(`BEGIN; ${alone} ${writes.join(" ")} COMMIT;`);
    },
  };
}

/**
 * A Postgres database as a value: it is read whole, put back whole, and compared by what its
 * catalog says. Use a database of its own: the walk writes over all there is in `public`.
 */
export function pgWorld(
  query: PgWorld.Query,
  options: PgWorld.Options & { url: string },
): Promise<PgWorld.Gated>;

export function pgWorld(query: PgWorld.Query, options?: PgWorld.Options): Promise<World.Handle>;

export async function pgWorld(query: PgWorld.Query, options: PgWorld.Options = {}) {
  const { url, keep = [] } = options;
  const columns = (await query(columnsSql)).filter((each) => !keep.includes(String(each.table)));
  const schema = schemaOf(columns);
  const store = await createStore(query, schema.tables, columns);
  const world = createWorld(schema, store, options);
  if (url === undefined) return world;

  const blocked = async (pids: number[]) => {
    const waits = `cardinality(pg_blocking_pids(pid)) > 0`;
    const rows = await query(`SELECT pid FROM unnest(ARRAY[${pids.join()}]) AS pid WHERE ${waits}`);
    return rows.map(({ pid }) => Number(pid));
  };
  return { ...world, gate: await openGate(url, blocked) };
}
