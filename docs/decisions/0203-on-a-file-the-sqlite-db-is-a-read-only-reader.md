# 0203 On a file, the SQLite db is a read-only reader

Date: 2026-12-12. Status: accepted (Duke,
2026-12-12, option C).
Changes: what `connection.db` of
`@tinkered/bun/sqlite` means.
From: GitHub #131.

## What the user said

- "Proof the 131 firstly".
- "so what is the code and code strategy
  should be".
- "#131: C, fix the driver".

## Context

`bunSqlite.connection` opened one connection.
Its `db`, `migrate` and `begin` all used it.

The template's facade gives `db` for reads and
`tx` for writes. A session takes the write
turn only when it depends on `tx`.

A reporter asked for reads that take no write
turn (#131). A read on `db` takes none: that
exists. Two tests in the template
(`tinker-app` at `b0f300f`, Tinker 0.36.0)
showed what else is true:

- A read on `db` beside another session's
  open transaction sees its uncommitted row.
- A write on `db` there reports success. It
  joins that transaction. When that session
  fails, the row is gone, and no error says
  so.

The cause: one connection has one
transaction. Each statement on it runs inside
the open one.

## Precedent

- **SQLite in WAL mode.** Its page says:
  "writers do not block readers and readers
  do not block writers". Each connection
  reads committed rows only.
- **GRDB's `DatabasePool`.** It opens the
  file in WAL mode. Its reads "do not see
  changes performed by concurrent writes".
- **SQLite in memory.** Each connection to
  `:memory:` gets a new database. So a second
  connection cannot read the first one's
  rows.
- **Where ours is simpler.** One reader, not
  a pool. `bun:sqlite` is sync, so one
  statement runs at a time.

## Decision

1. On a file, `bunSqlite.connection` opens
   two connections: a writer, and a reader
   opened read-only.
2. `connection.db` is the reader.
3. `begin` and `migrate` use the writer. The
   `tx` that `begin` gives is the writer.
4. A read on `db` sees committed rows only.
   It waits for no write turn. Each statement
   reads the newest commit.
5. A write on `db` fails with SQLite's own
   error: "attempt to write a readonly
   database". Tinker adds no error kind.
6. In memory (`:memory:`, the default) there
   is one connection, as before. There `db`
   is the writer.
7. Both connections close with the scope.
8. No new public name. The connection keeps
   its three fields: `db`, `migrate` and
   `begin`. The template's facade does not
   change.

## The trial

A copy of the driver with the two
connections, under the template's own facade:
5 of 5 tests passed.

- A read on `db` beside an open write gave
  `[]` in 4 ms. After the commit it gave the
  row.
- A write on `db` failed with the error of
  decision 5, alone and beside an open write.
- In one session, `tx` read its own write.
  `db` did not, until the commit.
- The template's own checks held: a
  rollback, ten parallel commits, and own.

## Options considered

- **A, words only.** The template says "read
  on `db`, write through `tx`". The lost
  write stays possible.
- **B, a new name `read`.** One snapshot for
  a whole request, on a reader of its own. It
  does not stop a write on `db`. It waits for
  the reporter's code. In the trial, such a
  reader cost about 256 µs to open, read and
  close.

## Consequences

- An app that writes on `db` gets the error
  of decision 5 on a file. It writes through
  `tx`. So the release is a minor one.
- In one session, a read on `db` after a
  write on `tx` does not see that write
  before the commit. Read through `tx`.
- A test on `:memory:` does not show the
  error of decision 5. A test of a write
  path uses a file.
- The Postgres drivers do not change. They
  were not probed here.
