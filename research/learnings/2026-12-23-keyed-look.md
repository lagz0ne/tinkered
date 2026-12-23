# A keyed resource looked at its whole chain on each read

Card `core/keyed-look`. ADR 0157, decision 4.

## The flaw

- `BuiltEntry.get` started a new pass each time.
- A pass looks at each source, and each source
  looks at its own sources.
- A write wakes each entry of a chain in turn,
  and each one reads the one above it.
- So one write into a chain of n makes n x n looks.

Counted on the real code, one write:

- diamond: 40 looks, now 6;
- chain of 50: 2,500 looks, now 50;
- grid of 1,000 x 5: 33,328 looks, now 124.

## The fix

One count, `changes`. A cell write and a release
raise it. An entry looks again only when the count
moved since its last look. Preact Signals does the
same with its `globalVersion`.

Times for one write, Node 24, a shared cloud
container, so read only the ratio:

- chain of 3: 0.016 to 0.028 ms, now 0.010 ms;
- chain of 10: 0.10 ms, now 0.06 ms;
- chain of 50: 1.0 to 1.2 ms, now 0.12 ms.

`op`, `create`, `warm`, `session` and one cell:
no difference we can see (5 runs a side).
The queue on the box did not run this.

## What it does not give

- The longest chain in our five apps is 3.
- On the mail app's list with 1,000 mails, no gain
  shows. Most of the time is the app's own work:
  it groups rows and writes dates as text.
- So this fixes a cost that grows with the square.
  It is not a faster app today.

## Rules it gives

1. **Count the work before you time it.**
   The count said n x n. The time then agreed.
2. **Read the apps before you claim a ratio.**
   A big ratio on a shape that no app has is
   not a gain for a user.
3. **Compare with a plain model.**
   A first version passed every Core test and
   was wrong on 14 of 60 random graphs. The
   random-graph test is now in the suite.
