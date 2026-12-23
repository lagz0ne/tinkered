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
   that an update changes. A word is a string
   written in the code. No list of names, and no
   mark in the app.

3. `from` is what the guard lets through:
   - `where{…}`: the `where` of the write names
     the words. The database holds this guard.
   - `locked{…}`: the code checks the words, and
     it locked a row of that table before.
   - `check{…}`: the code checks the words, and
     the graph sees no lock before it.
   - `by{…}`, with `any`: the graph sees no
     check of this column.
     An insert has `new` as its `from`.

4. An item in the part is an **entry
   operation**: one that an address runs, or one
   that no other operation calls. It is the
   whole transaction, so it is the TLA+ action.
   The guard and the write may be in operations
   it calls: words go down through the input of
   a call, and a check comes back through the
   `kind` of an answer.

5. One line for each lock order of two tables or
   more:

   ```text
   lock teams>users by{admin.updateTeam}
   lock users>teams by{admin.deleteTeam}
   ```

   A row lock comes from `for("update")`, an
   update, or a delete, on a transaction. It
   holds until the transaction ends. SQLite has
   one writer and no row lock, so a SQLite table
   is not in a lock line.

6. These lines are facts. No finding judges
   them, and there is no setting. A changed line
   is a `tinker/graph` finding, as for every
   other line, until `--write`.

7. A word the graph cannot read is `?`.

8. The lines are part of format 5, with the
   `serve` lines and the tables of an operation,
   so an app meets one change of format.

## Limits

- A check counts for a column by the name of the
  property and by its words: `row.status` with a
  word of `pr.status`. Two rows of one table in
  one operation read as one row.
- `locked` says that the lock comes before the
  check. It does not say that the value was read
  after the lock.
- Both sides of an `if` give their locks, in the
  order of the code.
- A foreign key also locks the parent row. The
  graph does not show it.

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
