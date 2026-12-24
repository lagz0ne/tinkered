# 0211 A keyed cell writes many members in one copy

Date: 2026-12-15. Status: accepted (Duke,
2026-12-15, option B).
Adds: `setMany`, a method of a keyed
controller.
Replaces: decision 10 of ADR 0207 ("Core
gets no `setMany`"). The rest of ADR 0207
stands.
From: `mission/bugee` (an app on Core 0.48),
not a GitHub issue.

## What the user said

- "Can be B if that really a optimized set,
  otherwise should be a".
- 2026-12-13: "we don't reserve more than
  one way to do thing."

## Context

Each `set` on a keyed cell copies the cell's
map of members and makes a new list (ADR
0135: about 1 ms a write at 10,000
members). `batch` holds back the telling,
not the copy.

An app's feed writes 1,000 to 2,000 rows into
one keyed cell in one `batch`. Its profile
showed 215 to 511 ms in the map copy and 121
to 238 ms in the list. So n sets cost n
copies: the time grows with the square of n.

The lead's probe on main, n sets in one
`batch`:

- 1,000 rows: 79 ms.
- 2,000 rows: 317 ms.
- 4,000 rows: 1,029 ms.

## Precedent

- **Redux Toolkit's entity adapter** has
  `setMany`: one call writes many entities
  into one collection, with one copy.
- **Clojure's transients** and **Immer's
  drafts** copy once, then change the copy in
  place. That is option A below.
- **Where ours is simpler.** `setMany` takes
  only the members to set. Core gets no
  `addMany` and no `deleteMany`.

## Decision

1. A keyed controller has
   `setMany(members)`. It takes a list of
   members.
2. Each member is read by the cell's `parse`
   and keyed as `set` does.
3. It is one write: the map is copied once
   and the list is made once. Its readers are
   told once, as for one `set`. Since ADR 0227
   a write over the cell's own value does not
   copy the map.
4. A key that comes twice in the list: the
   last member wins. A new key goes to the
   end, in the order of the list. That is
   what the same `set` calls in a row give.
5. A member that `eq` finds equal to the one
   held keeps the old one. When no member
   changed, nothing is written and no one is
   told.
6. A member that fails `parse` or its key
   throws before any write. The cell keeps
   its value.
7. Inside a `batch` it is one write of that
   batch (ADR 0207).
8. `set` stays the way to write one member.
   A list of members that arrive together
   goes through `setMany`.
9. The size caps of Core go up by what
   `setMany` costs, and no more. The spike
   read Core alone at 24,754 B: +77 B on main.

```ts
lines.setMany(page);
```

## Options considered

- **A, a copy once a batch.** The first
  `set` in a batch copies; the next ones
  change that copy. No new name, and a batch
  of sets gets fast. The spike: +162 B, and
  one test of the served keyed cell failed.
  A read in the batch must end the copy, or
  a list it holds changes under it.
- **C, no change.** The app splits its rows
  over a few cells, or keeps them in one
  plain cell. It loses `of` and `where`.
- Duke's rule: B if it is a set that is
  really fast. The spike of B: 4,000 rows in
  15 ms, one copy, every Core test green.

## Consequences

- A replace (deletes, then the new rows)
  still copies once for each delete. A
  `deleteMany` waits for a user who needs it.
- The readers of a cell do not look for the
  members a `setMany` changed: each part of
  the cell is checked once, as after a `batch`.
- The served keyed cell sends what a
  `batch` of sets sends. The build pins it
  with a test.
- The mission app can call `setMany` and
  drop its loop of sets.

## As built

Card `core/set-many`, 2026-12-23.

- The new value names the keys it changed. The
  spike did not. On a served cell that cost
  two things:
  - every part was marked dirty, also a part
    with no changed member;
  - on a board with a `load`, a `setMany` in a
    session reached the readers before the
    session's commit (against ADR 0180). They
    asked the store too early and never saw
    the rows.
- The served cell now sends what the same
  sets send, and a session holds them until it
  ends. Two tests pin it.
- `tinker.graph` prints it as a write:
  `writes{issues.list.setMany}`.
- Cost: +106 B for Core alone (25,274 B) and
  +108 B with rpc (36,127 B). The spike's
  +77 B had no keys in the value.
- 4,000 rows, one write, a shared cloud
  container: 2.5 ms on Node. The same sets in
  a `batch`: 1,000 to 1,300 ms on Node, 174 ms
  on Bun.
