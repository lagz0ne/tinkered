# 0243 A step earns its own operation

Decided by Duke on 2027-01-01 (14:42 UTC, option
"Correct the skill only"). His question of
2026-12-28: "If the work is too simple and not
reusbale, they should not be independent, and the
other way around as well, too complex should be
destruct".
Changes: ADR 0186 decision 11 (the skill entry "a
long run body"), and Duke's rule of 2026-11-01:
"When both would work, just make them ops".

## The need

The `core/operation` skill showed `user.grown` as
the right way to shorten a long body. It is one
comparison with one user. So the skill asked for
operations that are too small.

The largest app that uses Tinker was read on
2026-12-28:

- 3,292 operations. 21 are over 15.
- 636 have a complexity of 0 or 1 and one user.
- Of one week's 1,101 new operations, 200 were
  simple with one user: 18 %.
- Of 374 simple operations with one user on
  2026-12-08, 224 were still there. 23 of them had
  a second user: 1 in 10.

Too big has proof there: an operation over 15 gets
about twice the fixes for each line. Too small has
none. It costs reading time: the wrapper is longer
than the work.

## Precedent

- Fowler, Extract Function and Inline Function: the
  two moves are a pair.
- Ousterhout and Martin disagree on how far to cut.
  Both say code can be cut too small.
- Rust Clippy has a rule for a function with one
  caller. It is off by default.
- El Emam and others (2000) found no size where
  faults jump, on three systems.

## The decision

1. The skill entry "a long run body" says when a
   step gets its own operation. One of these is
   true:
   - two or more units use it;
   - it is a step of its own: a query, a write, a
     call to another system, one case of a set;
   - its caller goes over 15 without it.
2. Else its lines stay in the caller.
3. The example keeps a small check in the caller,
   and moves a write out.
4. There is no new check. `tinker/complexity` and
   `tinker/copy` stay as they are.
5. `tinker/plain` stays: a function that app code
   calls by name is still an operation or a
   closure. This decision is about when to cut
   lines out of a `run`, not about helpers.

## Not taken

- **A warning `tinker/small`.** Tried by hand on the
  largest app: 18 results with the strict rule, 13
  right. The wrong ones had a reason to stay: a
  write, a library that loads late, one of a set.
  It would save about 60 lines there.
- **Leave it.** Agents go on with the small shape.

## How to see if it works

The share of new operations that are simple with
one user was 18 % in one week. It must go down.
No new code is needed to read it: `own{}` and the
users are in `tinker.graph`.
