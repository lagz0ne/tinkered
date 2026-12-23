# 0219 tinker.graph prints status changes and lock order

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
   is no guard. A word that the caller sent
   (`input.patch.status`) is no row. A list or an
   object that the code changes after it made it
   has no known word. A lock that may not run
   gives `check`, not `locked`.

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
   them, and there is no setting. A changed line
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
- A list that another function gets and changes is
  read as it was made.
- A guard after a `switch`, or one whose answer
  is `true` or `false`, is not followed: the
  line says `any`, so it misses a guard there.
- A check counts for a column by the name of the
  property and by its words: `row.status` with a
  word of `pr.status`. Two rows of one table in
  one operation read as one row.
- Two checks that cannot both hold are of two
  rows, or of two moments. Then the `where` of
  the write counts, or else the check of the
  lowest operation. With neither the word is `?`.
- A property that a package declares is no
  column of a row: the `status` of what `settle`
  gives.
- A check of a word that the app never writes in
  the column is not seen, but for one in the
  `where`.
- `null` is no word: a row with no status shows
  in no line.
- `locked` says that a row of the table was
  locked. It does not say that it was the same
  row.
- `for("share")` is in a lock line, but it gives
  no `locked`: two calls can hold it at once.
- A foreign key also locks the parent row. The
  graph does not show it.

## As built

Measured on 2026-12-23, on each app's main:

- **acountee**: 21 state lines, 13 lock lines,
  0.15 s of 5.5 s. The two orders of `teams` and
  `users` stand beside each other.
- **acountee `476fb18`**, before its state
  review: 8 of the 9 lines that update
  `pr.status` or `invoices.status` say `any`.
  Today 3 of 15 say it.
- **Hedl**: 33 state lines, no lock line (one
  writer), 0.55 s of 10 s. `task.status` prints
  as a full chart: 11 moves, each with a guard,
  and 6 ways to insert (an import can insert any
  status).
- **omarchy-mail**: no line of either kind.
- **A lost guard** (`inArray(pr.status,
  input.from)` out of `approvals.transition`):
  four `where` lines become four `any` lines.
- **A lost lock** (`for("update")` out of the
  read of a PR): `locked` becomes `check` for
  approve and unapprove, and six lock lines
  change.

- **Traps**: an app written to fool the reader
  first gave 3 false guards, 1 false lock, 1
  missed guard and 2 changes with no line. All
  are fixed, and the traps are tests now
  (`packages/cli/tests/state-line.test.ts`).
- **A second reader**, with 84 small cases,
  broke the first reader of these lines on the
  same day. It read "not one of two" as "neither", a
  list as it was before a `push`, a lock in a
  loop as one that always runs, a row read before
  the lock as one read after it, and two
  transactions as one. The reader was written
  again: it follows each way through the code. The
  lines of the four apps stayed the same, but for
  one lock line of acountee `476fb18` that was
  false.
- **Code forms**: 169 small operations, one per
  way to write a check, a write or a lock
  (`packages/cli/tests/state-forms.test.ts`).
  They hold each case of the second reader. The
  first reader fails 57 of the 71 new ones.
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
