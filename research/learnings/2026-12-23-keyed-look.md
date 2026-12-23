# A keyed resource looks at its whole chain on each read

Card `core/keyed-look`, Parked. Built, reviewed and
taken out on the same day. ADR 0157, decision 4.

## The flaw

- `BuiltEntry.get` starts a new pass each time.
- A write wakes each entry of a chain in turn, and
  each one reads all that is above it.
- So one write into a chain of n makes n x n looks:
  2,500 for a chain of 50, where 50 are enough.

## What was tried

One count, raised by a cell write and by a release.
An entry looked again only when the count moved, as
Preact Signals does with its `globalVersion`.

One write, Node 24, a shared cloud container:

- chain of 50: about 1.1 ms, then 0.12 ms;
- chain of 3: about 0.02 ms, then 0.01 ms.

## Why it is out

It gave an old value in three cases. Main is right in
each:

1. A source lost its last watcher and ran its ends.
   An unwatched reader kept the closed value.
2. A reader was read while its source built again. It
   kept the old value, and its watcher heard nothing.
3. A nearer namespace built its own resource. The
   reader kept the one of the outer namespace.

A signal reads cells only, so one count is enough
there. A keyed resource also reads resources, ends
and namespaces. Each of them needs its own raise, and
a missed one is an old value with no error.

The gain does not pay for that. The longest chain in
our five apps is 3. On the mail app's list with 1,000
mails no gain showed.

## Rules it gives

1. **All tests green is not proof.** 1,720 Core tests
   and 6,060 random graphs passed. The random graphs
   had no ends, no namespaces and no reader that
   left. A second reader found all three in ten
   minutes, with an old-against-new run.
2. **Compare the old and the new build** on random
   worlds with every kind of source, before a change
   that skips work.
3. **Weigh a cache by what it can miss.** Skipped work
   is a gain only when a miss is impossible or loud.
4. **Read the apps before you claim a ratio.**
