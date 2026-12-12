import { Database } from "bun:sqlite";

import { capsule, resource, tag } from "@tinkered/core";
import { drizzle } from "drizzle-orm/bun-sqlite";
import { migrate } from "drizzle-orm/bun-sqlite/migrator";

// SQLite through Bun's own `bun:sqlite`: sync, in process. On a file, two connections: a writer
// and a read-only reader (ADR 0203); in memory, one. The connection is what a Drizzle facade takes
// (`drizzleSqlite({ driver: bunSqlite.connection })`): its db, its migrator, and `begin`, a plain
// BEGIN and COMMIT on the writer.

/** The database file; `:memory:` keeps it in memory. */
const file = tag<string>({
  label: "bunSqlite.file",
  default: ":memory:",
  parse: (raw) => {
    if (typeof raw !== "string" || raw === "") throw new TypeError("not a file name");
    return raw;
  },
});

/**
 * The database, in WAL mode; both connections close with the scope. On a file, `db` is a
 * read-only reader: it sees committed rows only, waits for no write turn, and a write on it
 * throws SQLite's "attempt to write a readonly database". `migrate` and `begin` use the
 * writer, which has foreign keys on. In memory, a second connection would be a new empty
 * database, so `db` is the writer there (ADR 0203).
 */
const connection = resource({
  label: "bunSqlite.connection",
  depends: { file },
  factory: async ({ file }, { defer }) => {
    const writer = new Database(file);
    writer.exec("PRAGMA journal_mode = WAL");
    writer.exec("PRAGMA foreign_keys = ON");
    defer(() => writer.close());
    const tx = drizzle({ client: writer });

    let db = tx;
    if (file !== ":memory:") {
      const reader = new Database(file, { readonly: true });
      defer(() => reader.close());
      db = drizzle({ client: reader });
    }

    return {
      db,
      migrate: async (folder: string) => void migrate(tx, { migrationsFolder: folder }),
      // A sync driver: the facade's write turn keeps other sessions' transactions off it.
      begin: async () => {
        writer.exec("BEGIN IMMEDIATE");

        return {
          tx,
          end: async (commit: boolean) => void writer.exec(commit ? "COMMIT" : "ROLLBACK"),
        };
      },
    };
  },
});

/** SQLite on `bun:sqlite`. */
export const bunSqlite = capsule({
  label: "bunSqlite",
  config: { file },
  exports: { connection },
});
