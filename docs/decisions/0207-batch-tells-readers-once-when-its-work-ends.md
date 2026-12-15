# 0207 `batch` tells readers once, when its work ends

Date: 2026-12-15. Status: accepted (Duke,
2026-12-15, option B).
Adds: `batch`, a function of
`@tinkered/core`.
Replaces: "No batch API" in ADR 0152, under
"Where ours is simpler". The rest of ADR
0152 stands.
Decision 10 is replaced by ADR 0211:
`setMany`.
From: GitHub #137.

## What the user said

- "#137: B".
- 2026-12-13: "we don't reserve more than
  one way to do thing."

## Context

A write tells its readers at once (ADR
0152). A keyed resource that reads a part
builds again at each write to that part.

An app got a page of rows from a socket and
wrote them in a loop. With 10 rows, each
reader of the part built 10 times, with 10
spans. The app counted about 450 spans a
second while its list scrolled (#137).

Core merges writes in one place: the writes
a watcher makes are told after the watcher
ends. Then a reader hears once. The app
used that: it wrote a cell that holds
nothing, and made its real writes in that
cell's watcher. That took about 45 lines.

The app's writes are of three kinds: a page
of rows (sets), a replace (deletes, then
sets), and the events of one frame (sets,
deletes, and a write to a second cell).

With a `remoteData` board, `load` and the
paged read (ADR 0195) bring rows in. They
do not fit a socket that is not a board.

## Precedent

- **Preact Signals, `batch(fn)`.** It
  combines "multiple signal writes into one
  single update that is triggered at the end
  when the callback completes".
- **Solid, `batch`.** "Nested `batch` calls
  behave like a single larger batch." A read
  inside gives the new value.
- **MobX, `runInAction`.** "No reactions
  will be run until the outer-most action
  has finished".
- **TanStack Store** has `batch(fn)` too.
- **Redux Toolkit's entity adapter** has
  `setMany`, `addMany` and `removeMany`: one
  call for each kind of write, on one
  collection.
- **Svelte's store,** the model of ADR 0152,
  has no batch.
- **Where ours is simpler.** It adds no
  queue: `work` runs as a round, and its
  writes wait as a watcher's writes do. It
  gives no value back.

## Decision

1. `batch(work)` is exported from
   `@tinkered/core`. It runs `work` at once
   and gives nothing back.
2. A write made in `work` keeps its value at
   once. A read inside sees it (ADR 0152,
   decision 2).
3. The readers of those writes are told when
   `work` ends, by the queue of ADR 0152.
4. A watcher hears each cell once: the value
   from before the batch, and the last one.
   A cell that ends on the value it began
   with tells no one.
5. A reader of a part, and a keyed resource
   that reads it, hears once and builds
   once.
6. Two cells are told in the order of their
   first write.
7. A batch inside a batch, or inside a
   watcher, is part of the outer one. Its
   end tells no one.
8. When `work` throws, the writes it made
   stay, and their readers are told. Then
   the error goes to the caller.
9. Only the writes made before `work`
   returns are held. A write after an
   `await` is told at once.
10. `set` is still the one way to change a
    member (ADR 0158). Core gets no
    `setMany`.
11. The depth limit and the errors of ADR
    0152 hold: `UpdateDepth` and
    `WriteInRead` (once `WriteInDerived`).
12. The size cap of Core with rpc goes up by
    what `batch` costs, and no more. The
    spike read +35 B: 35,547 B against a cap
    of 35,513 B. Core alone fits its cap.

```ts
import { batch } from "@tinkered/core";

batch(() => {
  for (const gone of shown) lines.delete(gone);
  for (const row of page) lines.set(row);
});
```

## Options considered

- **A, no change.** The skill would name the
  watcher pattern. Each app would build its
  45 lines again.
- **C, `setMany(members)`.** +26 B. It
  covers the page of rows. The replace and
  the frame's events would keep the
  workaround. Then `deleteMany` comes next.
- **`scope.batch`.** The queue is one for
  every scope (ADR 0152). A method on a
  scope would promise a border that is not
  there.
- **A scheduler,** as Vue has: readers are
  told in a microtask. No name to learn. A
  read right after a write would then see a
  reader that has not built yet. ADR 0152
  chose against it.
- **`batch` gives the value of `work`
  back,** as Solid does. No use asked for
  it.

## Consequences

- A batch is not a transaction. A throw
  takes no write back.
- An `async` function as `work` holds only
  its first part, up to its first `await`.
- A watcher inside a batch hears nothing
  until the batch ends. Code that waits for
  a watcher inside `work` waits for ever.
- There are now two places where writes are
  told late: a watcher and a batch. They use
  one queue and one rule.
- The rules above were measured on a spike
  on main (`3007265d`): 10 sets and 1 delete
  gave 1 build and 1 call of the watcher.
- The mission app can drop its tick cell.

## Chart

The round check holds the rules above:
13 rules, 7,260 states, 0 breaks
(`docs/states/round`).
The chart shows one call.

```mermaid
---
title: "A write in a round waits for the round (ADR 0152), and so does a batch's (ADR 0207): cells A and B"
---
stateDiagram-v2
  state "Legend" as legend {
    lg0: rest
    lg1: work
    lg2: round
  }
  class lg0 blue
  class lg1 teal
  class lg2 yellow
  s0: Nothing runs
  s1: A write's round: its watchers hear it
  s2: A batch's work runs: its writes wait
  s3: A batch in a reader's build: its work runs
  s4: Waiting rounds run, an error is held
  s5: Waiting rounds run
  s6: A write's round: its watchers hear it, an error is held
  [*] --> s0
  s0 --> s1: you write a cell
  s0 --> s2: you call batch
  s0 --> s3: you call batch in a reader's build
  s1 --> s6: the cell's eq throws: the error is held or a watcher throws
  s2 --> s5: the work returns
  s2 --> s4: the work throws: the error is held
  s3 --> s4: the work writes a cell: WriteInRead is held or the work throws: the error is held
  s3 --> s5: the work returns
  s4 --> s0: the last round ends: the call throws the first error or a round past the limit: UpdateDepth
  s5 --> s0: the last round ends: the call returns or a round past the limit: UpdateDepth
  s6 --> s0: the last round ends: the call throws the first error
  s5 --> s4: the cell's eq throws: the error is held or a watcher throws
  s1 --> s0: the last round ends: the call returns
  s1 --> s5: the next waiting round runs
  s6 --> s4: the next waiting round runs
  class s0 blue
  class s1 yellow
  class s2 teal
  class s3 teal
  class s4 yellow
  class s5 yellow
  class s6 yellow
```
