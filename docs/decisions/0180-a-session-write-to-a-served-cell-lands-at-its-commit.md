# 0180 A session's write to a served cell lands at its commit

Date: 2026-11-30. Status: accepted (Duke,
2026-11-30 04:18 UTC, option A).
Changes: ADR 0138 decision 15.
Issue: #98.

## What the user said

- 04:18: picked "A: after the session commits".

## Context

A request runs in a session.
A tx resource commits at the session's end.
A served cell wrote to the root at once.
So the tab read the row before the commit.
A rollback still left the row on the tab.

The repro: 4 rows in one request.
The store had 4 rows.
The tab's next read showed 0.

## Precedent

- **Rails `after_commit`.** A callback runs
  only once the transaction commits.
- **Django `transaction.on_commit`.** The same
  rule. A rollback drops the callback.
- **The transactional outbox.** A message goes
  out only after its row is stored.

## Decision

1. On a serving root, a session holds each
   write to a keyed key that has a `load`.
   The store is the truth there.
   The store commits at the session's end.
2. The session ends with `success`: each held
   write reaches the root, in order. The root
   tells the readers, as before.
3. Any other end drops the held writes. This is
   a rollback. A forced close is such an end.
4. A write is held as its member: a set or a
   delete of one key. So two sessions at once
   do not lose a member of the other.
5. A write that is not one step of the list
   reaches the root at once, as before.
6. A cell with no `load` is the truth (ADR 0138
   decision 12). Its write reaches the root at
   once, as before. There is no commit to wait
   for.
7. A write outside a session reaches the root
   at once, as before.

## Why not each served cell

The first build held every served cell.
The site's tests then failed:

- 10 requests at once each added a note.
- Each session read the old list.
- At the commits, the last list won: 1 note,
  not 10.

This is the "lost update" of a database.
A cell with no `load` has no store to commit.
So holding it only adds that fault.
Duke's pick holds where a store commits.

ADR 0138 decision 15 now reads: a served keyed
cell lives at the root. A session holds its
writes to a key with a `load` only until its
end.

## Code

```ts
board({ serve: true, load: { lines: load } });

const add = operation({
  label: "lines.add",
  depends: { tx, cell: lines.controller },
  run: ({ tx, cell }, { input }) => {
    tx.insert(input);
    cell.set(input); // held by the session
  },
});
// The session ends with success: tx commits,
// then the set reaches the root and the tabs.
// It throws: the set is dropped.
```

## Cost

- No new API.
- The rpc chunk grows a little.
  The no-rpc chunk does not change.
- A write in a long session shows late.
  That is the point of the rule.
