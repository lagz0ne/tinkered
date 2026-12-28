# 0219 tinker.graph prints status changes and lock order

> Superseded by [ADR 0239](0239-the-state-and-lock-lines-are-gone.md)
> (2026-12-28): the lines are gone.

Accepted by Duke on 2026-12-23 (02:28 UTC,
option "A: state and lock lines").
Adds to: ADR 0161 (the graph file), ADR 0186
(the erosion facts), ADR 0218 (format 5).

## What the user said

- "How might we actually [incorporate] this right
  into the tinker check, not on the surface, but
  in depth integration from first principle"
  (2026-12-22 14:10, about tla-ts).
- "the userland may not be value from the tlats
  because we are not writing code in the normal
  sense, how might [we] combine both, the value of
  our graph and onto the value of tla" (15:22).

## The need

A TLA+ model is a list of actions. Each action
says when it may run (its guard) and what it
changes. An app's operations are that list
already, but `tinker.graph` leaves two facts out:

- which status an operation moves a row from,
  and to;
- the order in which it locks tables.

So a lost guard is not in the diff. Test on
acountee, 2026-12-22, in a scratch copy: with
`inArray(pr.status, input.from)` removed from
`approvals.transition`, all four parts of the
graph stay the same, and any PR can go to any
status.

Measured with a scratch reader:

- acountee `476fb18`, before its state review:
  6 of the 29 bugs that review found are a
  status change with no guard, and 1 is a lock
  order.
- acountee today: one pair of operations locks
  `teams` and `users` in opposite order. Two
  calls at once deadlock on a real Postgres 16.

## Precedent

- **TLA+**: an action is a guard and a next
  state. One transaction is one action.
- **UML and XState**: a status chart is a list
  of `from > to`, each with the event that makes
  it. The event here is an operation.
- **Linux lockdep**: it records the order in
  which code takes lock classes, not lock
  instances, and compares the orders. A table is
  our lock class.
- **Soteria** (USENIX ATC 2018): it reads the
  state model out of the source of 65 apps, with
  no annotation.

## Decision

1. One line for each status change:

   ```text
   state pr.status#draft>requested
     where{approvals.request}
   state pr.status#requested>approved
     locked{approvals.approve}
   state invoices.status#any>imported
     by{invoices.reimport}
   ```

   (Each is one line in the file.)

2. A **status column** is a column that the app
   writes with two or more different words, and
   the code of an update names one of them. A
   word is a string written in the code. No list
   of names, and no mark in the app.

3. `from` is what the guard lets through:
   - `where{…}`: the `where` of the write names
     the words. The database holds this guard.
   - `locked{…}`: the code checks the words, and
     it read the row after it locked a row of
     that table.
   - `check{…}`: the code checks the words, and
     the graph sees no lock before the read.
   - `by{…}`, with `any`: the graph sees no
     check of this column.
     An insert has `new` as its `from`. One that
     leaves the column out writes the word of the
     table's own `.default("draft")`.

   With two guards, the place is the first one
   in this list that is enough alone: it lets no
   more through than all of them together.

   A check is an `if`, a `switch`, a `?:`, or a
   call that raises. It may be in an operation
   that the run calls: words go down through the
   input of a call, and a check comes back
   through the `kind` of an answer.

   A check counts only where it must hold. One
   in a `try`, in a branch that may not run, in a
   `settle` call, or in a call nothing waits for
   is no guard. A lock that may not run gives
   `check`, not `locked`.

   A check counts only for a **row that the code
   read from that table**. The graph follows the
   row from its read to the check: through a
   name, a list, a spread, a `parse`, the input
   of a call and its answer. So a word that the
   caller sent (`input.patch.status`) is no row,
   and nor is the `status` of a row of some other
   table. `locked` needs the lock before the
   read, wherever the check is.

   **What the graph has no rule for is unknown.**
   It reads only the calls, schemas, keys and
   options that this record or the README names.
   All others lose the word they touch, and only
   that one:

   - A field that the code changes after it made
     the value has no known word, by any name and
     in any file. A `let` that only gets whole
     values holds one of them.
   - A call of a function that the graph cannot
     tell, as in `rules[0](row)`, may make each
     change that some function of the app makes of
     what it is given.
   - A value that may be missing is none of the
     words: `!== "a"` with a `return` is a guard,
     and `=== "b"` with a `return` is none.
   - A schema gives the row back only when each
     call in it changes no word.
   - A lock holds only after the code waits for
     it. A part of a transaction that fails gives
     its locks back.

   **Two words before and two after:** the code
   may pick one by the other, as in
   `row.status === "a" ? "b" : "c"`. The graph
   reads the write again for each word before, so
   it prints `a>b` and `b>c`, and no `a>c`. With
   only a `where` that lets both through, and no
   lock, it prints all three: another call can
   change the row between the read and the write.

4. An item in the part is the **lowest
   operation** that makes this change whoever
   calls it. It holds the guard, so it is the
   TLA+ action, and it is the place to read. An
   insert names the lowest operation too. An
   update that nothing checks names the **entry
   operation**: one that an address runs, or one
   that no other operation calls. There the
   question is who can start it.

5. One line for each lock order of two tables or
   more:

   ```text
   lock teams>users by{admin.updateTeam}
   lock users>teams by{admin.deleteTeam}
   ```

   A row lock comes from `for("update")`, an
   update, or a delete, on a transaction. It
   holds until the transaction ends. Each way
   through the code gives an order of its own: an
   `if` with two sides gives two. SQLite has one
   writer and no row lock, so a SQLite table is
   not in a lock line. The item is the lowest
   operation that gives the whole order.

6. These lines are facts. No finding judges
   them. An app can turn them off (ADR 0238; there
   was no setting at first). A changed line
   is a `tinker/graph` finding, as for every
   other line, until `--write`.

7. A word the graph cannot read is `?`. So an
   update by SQL text, or in a plain function
   that the `run` calls, prints `#?>?`, and such
   an insert `#new>?`: it is in the file, not
   hidden. A row written by a spread
   (`{ ...input.patch }`) gives the words of its
   type.

8. The lines are part of format 5, with the
   `serve` lines and the tables of an operation,
   so an app meets one change of format.

## Limits

A line may miss a guard, and then it says `any`.
It must not name one that does not hold. So a
limit here gives `any` or `?`, or no line. The
few that can give a wrong word have a **mark**.

**Checks that read as `any`:**

- `row.status ?? "a"`, `{ status = "a" } = row`,
  and a word looked up by the status
  (`next[row.status]`).
- `switch (true)`, a `switch` with the guard
  after it, a `while (true)` with a `break`, and
  `ok = row.status === "a" ? true : false`.
- A check in a plain function, one in
  `Promise.all`, and one whose answer is `true`
  or `false` and not a `kind`.
- A check in the read and not in the write:
  `where(eq(pr.status, "a"))` of a `select`, or
  `rows.filter((row) => row.status === "a")`.
- `isNull`, `setWhere`, and tests that a list
  holds (`and(...tests)`).
- A row whose name gets a second row, or that
  comes out of a `Map`.
- Work that starts in one place and is waited for
  in another: `const work = part.run()`, or an
  update kept in a `const` and awaited later. Its
  locks are in no lock line.
- A function that a list holds.

This list is not complete. A form that is not
here can also read as `any`.

**Words and tables:**

- The words come from drizzle calls. An update by
  SQL text, also in drizzle's `sql` tag, gives
  `#?>?` and its lock. A `select … for update` in
  SQL text gives no lock, nor does
  `pg_advisory_xact_lock`, nor a statement in a
  plain function that the `run` calls.
- An update whose word is only in its type, or is
  changed after it was made (`patch.status =
  "b"`), does not make a status column alone. The
  code of one update must name a word.
- A table that the code picks (`paid ? pr :
  invoices`) has no state line, nor has a write
  in `$with(…).as(…)`, in `$onUpdate`, or in a
  function that a function returns.
- A lock whose options the graph cannot read
  (`for("update", options)`) counts as no lock.
- **Mark:** a row that a package changes, that a
  `refine` of a schema changes, or that code
  changes behind a cast to a type that does not
  fit, still reads as the row.
- **Mark:** a row that a method gives back and was
  not given, when another object of the same type
  has its own method of that name: the graph does
  not see the code that then changes the row. Nor
  does it see a setter that `Object.assign` runs.
- **Mark:** `db.transaction` beside the `tx`
  resource reads as the same transaction.
- `null` is no word: a row with no status shows
  in no line.
- A check of a word that the app never writes in
  the column is not seen, but for one in the
  `where`.
- For a row that SQL text read, the graph may not
  know the table. Then a check counts by the name
  of the property and by its words.
- A relational read (`tx.query.pr`) counts when
  the relation has the name of the table's
  `const`.

**Rows:**

- **Mark:** two rows of one table in one operation
  read as one row.
- **Mark:** a row that is missing counts as a row
  that needs no change: `mine?.status === "b"`
  with a `return` is a guard. That is wrong when
  the write finds its row by other columns than
  the read did.
- **Mark:** when the code picks the word before and
  the word after together, but not by the row
  (`from[next]`, or a `next` that a caller sends),
  the graph prints a line for each pair.
- **Mark:** two changes of one row in one call. A
  check of `a`, then a
  write of `b`, then of `c` prints `a>b` and
  `a>c`. The second move is in truth `b>c`: the
  graph keeps the word that the code checked.
- Two checks that cannot both hold are of two
  rows, or of two moments. Then the `where` of
  the write counts, or else the check of the
  lowest operation. With neither the word is `?`.
- `locked` says that a row of the table was
  locked. It does not say that it was the same
  row.
- `for("share")` is in a lock line, but it gives
  no `locked`: two calls can hold it at once.
- A foreign key also locks the parent row. The
  graph does not show it.

**Size:** calls that call calls can make more
ways than a check can follow. The graph follows
100 inputs of one operation, 12 items of a list,
and 50 lock orders of one place. Past the first
two it reads the input or the item as unknown.
Past the third a lock order can be missing.

## As built

Measured on 2026-12-23, on each app's main:

- **acountee**: 21 state lines, 13 lock lines,
  0.8 s of 4.4 s. The two orders of `teams` and
  `users` stand beside each other.
- **acountee `476fb18`**, before its state
  review: 8 of the 9 lines that update
  `pr.status` or `invoices.status` say `any`.
  Today 3 of 15 say it.
- **Hedl**: 33 state lines, no lock line (one
  writer), 3.3 s of 9.3 s. `task.status` prints
  as a full chart: 11 moves, each with a guard,
  and 6 ways to insert (an import can insert any
  status).
- **omarchy-mail**: no line of either kind, for
  1.3 s of 4.6 s.
- **The first form of format 5** made
  `tinker graph` about twice as slow as format 4.
  Duke, 2026-12-23: "Make it faster first". Then:
  "it can go way faster than this. Use more
  advanced techniques".
- **Round one** (acountee, omarchy-mail, Hedl),
  middle of three, turn by turn, in the cloud
  container:
  - format 4: 3.2, 3.7 and 6.5 s;
  - the first form: 5.8, 6.5 and 14.3 s;
  - after round one: 4.4, 4.6 and 9.3 s.
- **Round two**, the same way, on a slower day of
  the same machine:
  - format 4: 4.0, 3.9 and 9.1 s;
  - after round one: 5.9, 6.0 and 14.4 s;
  - now: 5.0, 5.2 and 13.3 s.
- **What made it faster**, with the same lines in
  each app:
  - One batch asks the types of all `run`s
    (ADR 0190 decision 3).
  - Questions that lead to a next question go in
    rounds: the first ones of all operations in
    one round trip, then the next ones. This is
    how Haxl batches. Exits, deps and the fits of
    the state lines go this way.
  - A test of the text goes before a question. A
    name can be one that a pattern binds only
    when its file binds or imports that text.
  - Hedl asks 11,200 questions. It asked 61,000
    in the first form and 28,300 after round one.
  - Each file is walked once, and all readers use
    that list.
  - The walk starts only at a call that can reach
    a statement: 156 of 317 in Hedl.
  - The imports of a file, the deps of an
    operation and the function of a name are read
    once.
  - Code lines are counted with no token list.
- **Tried, with no gain, so not built:** two or
  three engine processes (4.1 to 4.6 s, one takes
  4.5 s), Node's compile cache, a larger young
  heap, V8's baseline flags, and one batch of all
  shapes (1.3 s more).
- **What is left of a first run** is the engine:
  60% of the time in acountee. It checks the
  types of the code, and no batch saves that.
- **After an edit, only the files that it can
  change are read again**: ADR 0224.
- **`tinker check` hides the added time**: it now
  reads the graph while `tsc` and the lint run
  (ADR 0190 decision 8).
- **A lost guard** (`inArray(pr.status,
  input.from)` out of `approvals.transition`):
  four `where` lines become four `any` lines.
- **A lost lock** (`for("update")` out of the
  read of a PR): `locked` becomes `check` for
  approve and unapprove, and six lock lines
  change.

- **Four reviews broke the first four readers.**
  Each reviewer wrote small operations
  to fool the reader:
  - The first, with 84, broke a reader that
    looked at each check alone.
  - The second, with 250, broke one that followed
    each way through the code, but took a check
    by the name of the column and not by its row.
    So a check of what the caller sent, or of a
    row read before the lock, was a guard. The
    rule "a row that the code read" came from
    that.
  - The third, with 324, broke one that knew a
    list of changes and took all others as no
    change. The rule "what the graph has no rule
    for is unknown" came from that.
  - The fourth, with 344, broke one that lost a
    change when it could not follow the function
    that made it, and that joined each word before
    with each word after. It found no false lock
    line. The rules for `rules[0](row)` and for
    two words before and after came from that.
- **Code forms**: 510 small operations, one per
  way to write a check, a change, a write or a
  lock (`packages/cli/tests/state-*.test.ts`),
  and one with 262,144 ways through it.
- **Planted bugs**: a sample of 442 in the state
  files. The first run caught 354. The forms of
  `state-items.test.ts` came from what it missed.
- **The apps**: the lines of the four apps stayed
  the same through all five readers, but for one
  lock line of acountee `476fb18` that was false.
- **Two calls in one**: in Hedl one operation
  claims a task and then ends it. The check of
  the claim hid the check of the end, and four
  lines said `?`. They are gone.

## Rejected

- **Stale-check lines** (option B): a read, then
  a write that depends on it, with another call
  between. On acountee 9 of 23 such lines were
  false alarms. Not now.
- **A replay stage** (option C): it needs a real
  database in the check.
- **A `status` mark in the app**: a person can
  forget it, and the code already says it.
- **A gate on `any`**: some moves are free by
  design. The reader of the diff judges.
