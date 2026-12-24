# 0227 A keyed cell has one map of its members

Asked by Duke on 2026-12-24: "How about the keyed
data, can we make that way faster". The size:
Duke, the same day, "Yes, raise both by 206 B".

Changes the cost in ADR 0135 (Consequences). No
API changes.

## The need

A `set` of one member copied the map of all
members, and then made the list from the map. So
one changed row cost more when the list was
longer. One `set`, on a shared cloud machine:

- 100 members: 11 us on Node, 4 us on Bun.
- 1,000 members: 90 us and 15 us.
- 10,000 members: 1,350 us and 170 us.

After a change in its part, a `where` reader also
looked at every member of the cell again.

## Precedent

- **Swift's arrays** copy on a write only when
  another owner still holds the storage
  (`isKnownUniquelyReferenced`). Else the write
  goes in place.
- **Baker's persistent arrays**, as Conchon and
  Filliâtre use them: the newest version holds the
  real array, and an old version can be made again
  from it.
- **Where ours is simpler.** An old value keeps its
  own list. So it makes its map again from that
  list, and no chain of changes is kept.

## Decision

1. The newest value of a cell holds the map. A
   write takes the map from the value it replaces,
   and changes it in place.
2. A write takes the map only from the value that it
   replaces: the same layer and the same namespace.
   A call's signal does not count, because its
   writes land where its caller's do. A session or a
   namespace that writes over a value from outside
   copies the map: that value lives on.
3. A value without its map makes it again from its
   list when it is read by key or part. So the rule
   of decision 2 is for speed only. An old value
   gives the right answer. One exception: a list
   given to a cell with another `key` function (the
   card `core/keyed-list-of-other-cell`).
4. The list is still a new array for each write. A
   `set` or `delete` copies the old list and changes
   one place in it.
5. A value also names what its one `set` or `delete`
   did. A held `where` reader does the same to its
   last answer. It does so only when its answer is
   for the value just before.
6. Such a reader gives the same list as before when
   that one write was outside its part. After two or
   more writes, or a `setMany`, it looks at every
   member once, as before.
7. `setMany` and a server's answer take the map in
   the same way. They still make the list in one
   pass.

## Options considered

- **A persistent map** (as in Immutable.js or
  Clojure). A write costs the same at any size, but
  the map needs its own code, and the list that apps
  read must still be made.
- **Make the list only when it is read.** Faster for
  a cell that no one reads whole. But an array that
  Core has not filled yet could leave Core empty by
  one missed path.
- **A count of changes in place of a check**, as in
  `core/keyed-look`. Not used: it gave old values.

## Consequences

One `set`, before and after, on the same machine:

- 100 members: Node 11 to 3 us, Bun 4 to 2.
- 1,000 members: Node 90 to 5 us, Bun 15 to 5.
- 10,000 members: Node 1,350 to 35 us, Bun 170 to 35.

What follows from it:

- An app with 1,000 rows saves less than 0.1 ms for
  one change. You see the gain when many changes
  come one by one, or when a list is very long.
- `setMany` stays the way to write members that
  arrive together: it tells its readers once and
  makes one list.
- Core grows by 204 B: 25,475 B, and 36,455 B with
  rpc.
- `key` runs again for each member when an old value
  makes its map again. So `key` must give the same
  key for the same member at any time.
- A held `where` reader keeps its last list until
  you read it again. So a reader that no one reads
  keeps those rows in memory. Before, it kept none.

These writes still copy the map once, as before:

- the first write in a session or a namespace over a
  list from outside it;
- so each write that a request makes to a served
  cell with no load, and each call with a tag.

These writes are slower than before, because the
list that stays makes its map again. With 1,000
rows, about 0.1 ms became 0.5 to 1 ms:

- a write that a `write` hook refuses or drops;
- a write whose hook reads the cell by key or part
  before `next()`. A read after `next()`, or of the
  whole list with `get()`, costs nothing more;
- a `setMany` in which `eq` throws, or reads the
  cell by key;
- the first write in each new scope, when many
  scopes start from one list of another scope. A
  plain array as the preset always cost this.

We keep that cost: no app of ours has a `write`
hook on a keyed cell.

## Proof

- `keyed-one-map.test.ts`, and one test in
  `remote-data-keyed-window.test.ts`.
- Twelve planted faults: the tests see eleven. The
  twelfth copies the map in a call with a signal,
  so it is only slow.
- An independent review found that a held reader
  gave a wrong list when the caller changed the key
  object it gave to `delete`. Now a value names
  Core's own key.
- Random plays on the old and the new Core gave the
  same lines, also with hooks that refuse, delay or
  repeat a write, and with served boards.
