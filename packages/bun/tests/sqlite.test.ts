import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createScope } from "@tinkered/core";
import { sql } from "drizzle-orm";
import { afterAll, afterEach, expect, test } from "vite-plus/test";

import { bunSqlite } from "@/sqlite";

// bun:sqlite as a Drizzle driver. On a file: a writer in WAL mode with foreign keys on, which
// migrates and runs BEGIN and COMMIT, and a read-only reader behind db (ADR 0203). In memory:
// one connection. Both close with the scope.

const folder = mkdtempSync(join(tmpdir(), "bun-sqlite-"));
afterAll(() => rmSync(folder, { recursive: true, force: true }));

const closers: Array<() => unknown> = [];

afterEach(async () => {
  for (const c of closers.splice(0).reverse()) await c();
});

const migrations = new URL("fixtures/migrations/sqlite", import.meta.url).pathname;

/** A scope on one database file; `conn` is its connection. */
async function open(file = join(folder, `${crypto.randomUUID()}.db`)) {
  const scope = await createScope({ capsules: [bunSqlite({ file })] }).ready;
  closers.push(() => scope.close());

  const conn = await scope.resolve(bunSqlite.connection);
  return { scope, conn, file };
}

const titles = (rows: Array<{ title: string }>) => rows.map((r) => r.title);

/** A write on `db`: what SQLite said when it threw, which Drizzle keeps as the cause. */
async function writeOnDb(conn: Awaited<ReturnType<typeof open>>["conn"], title: string) {
  try {
    await conn.db.run(sql`INSERT INTO notes (title) VALUES (${title})`);
  } catch (thrown) {
    const { code, message } = Object(Object(thrown).cause);
    return { code, message };
  }
  return "written";
}

test("a file opens in WAL mode, and the writer has foreign keys on", async () => {
  const { conn } = await open();

  const { tx, end } = await conn.begin();
  const foreignKeys = await tx.get(sql`PRAGMA foreign_keys`);
  await end(false);

  expect(await conn.db.get(sql`PRAGMA journal_mode`)).toEqual({ journal_mode: "wal" });
  expect(foreignKeys).toEqual({ foreign_keys: 1 });
});

test("migrate runs the folder's migrations once, and db reads the new table", async () => {
  const { conn } = await open();

  await conn.migrate(migrations);
  await conn.migrate(migrations);
  const { tx, end } = await conn.begin();
  await tx.run(sql`INSERT INTO notes (title) VALUES ('a')`);
  await end(true);

  expect(await conn.db.all(sql`SELECT title, votes FROM notes`)).toEqual([
    { title: "a", votes: 0 },
  ]);
});

test("begin and end: a commit keeps the writes, a rollback drops them", async () => {
  const { conn } = await open();
  await conn.migrate(migrations);

  const kept = await conn.begin();
  await kept.tx.run(sql`INSERT INTO notes (title) VALUES ('kept')`);
  await kept.end(true);
  const dropped = await conn.begin();
  await dropped.tx.run(sql`INSERT INTO notes (title) VALUES ('dropped')`);
  await dropped.end(false);

  expect(titles(await conn.db.all(sql`SELECT title FROM notes`))).toEqual(["kept"]);
});

test("a read on db beside an open transaction sees committed rows only", async () => {
  const { conn } = await open();
  await conn.migrate(migrations);

  const kept = await conn.begin();
  await kept.tx.run(sql`INSERT INTO notes (title) VALUES ('kept')`);
  const besideKept = titles(await conn.db.all(sql`SELECT title FROM notes`));
  await kept.end(true);
  const dropped = await conn.begin();
  await dropped.tx.run(sql`INSERT INTO notes (title) VALUES ('dropped')`);
  const besideDropped = titles(await conn.db.all(sql`SELECT title FROM notes`));
  await dropped.end(false);

  expect({ besideKept, besideDropped }).toEqual({ besideKept: [], besideDropped: ["kept"] });
});

test("a write on db on a file fails with SQLite's read-only error, and none of it is kept", async () => {
  const { conn } = await open();
  await conn.migrate(migrations);

  const alone = await writeOnDb(conn, "alone");
  const kept = await conn.begin();
  await kept.tx.run(sql`INSERT INTO notes (title) VALUES ('kept')`);
  const besideCommit = await writeOnDb(conn, "beside a commit");
  await kept.end(true);
  const dropped = await conn.begin();
  const besideRollback = await writeOnDb(conn, "beside a rollback");
  await dropped.end(false);

  const readOnly = { code: "SQLITE_READONLY", message: "attempt to write a readonly database" };
  expect([alone, besideCommit, besideRollback]).toEqual([readOnly, readOnly, readOnly]);
  expect(titles(await conn.db.all(sql`SELECT title FROM notes`))).toEqual(["kept"]);
});

test("begin takes the write lock at once: a second writer is busy", async () => {
  const one = await open();
  await one.conn.migrate(migrations);
  const two = await open(one.file);

  const held = await one.conn.begin();
  await expect(two.conn.begin()).rejects.toThrow(/locked|busy/i);
  await held.end(true);
});

test("both connections close with the scope: db and begin fail", async () => {
  const { scope, conn } = await open();
  await scope.close();

  expect(() => conn.db.run(sql`SELECT 1`)).toThrow();
  await expect(conn.begin()).rejects.toThrow();
});

test("the default file is in memory, on one connection: tx and db meet one database", async () => {
  const scope = await createScope({ capsules: [bunSqlite({})] }).ready;
  closers.push(() => scope.close());
  const conn = await scope.resolve(bunSqlite.connection);

  await conn.migrate(migrations);
  const { tx, end } = await conn.begin();
  await tx.run(sql`INSERT INTO notes (title) VALUES ('a')`);
  await end(true);

  expect(await conn.db.get(sql`PRAGMA journal_mode`)).toEqual({ journal_mode: "memory" });
  expect(titles(await conn.db.all(sql`SELECT title FROM notes`))).toEqual(["a"]);
});

test("a file that is not a non-empty name stops the start", () => {
  for (const file of ["", 7]) {
    let error: unknown = null;
    try {
      createScope({ capsules: [bunSqlite({ file } as never)] });
    } catch (thrown) {
      error = thrown;
    }
    const { kind, payload } = Object(error);
    expect([kind, payload?.label, String(payload?.cause)]).toEqual([
      "DataValidationFailed",
      "bunSqlite.file",
      "TypeError: not a file name",
    ]);
  }
  expect(bunSqlite.label).toBe("bunSqlite");
  expect(bunSqlite.connection.label).toBe("bunSqlite.connection");
});
