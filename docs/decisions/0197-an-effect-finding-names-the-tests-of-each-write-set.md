# 0197 An effect finding names the tests of each write set

Date: 2026-12-10. Status: accepted (Duke,
2026-12-10, option A).
Issue: #117.
Adds to: ADR 0175 point 8 (what a
`tinker/effect` finding names).
Uses: ADR 0176 points 2, 3 and 7 (a test's
call, its link to a server run, its test line).

## What the user said

Duke, 2026-12-10, on the two options for the
second half of #117: "#117 pick: A".

The reporter, on #117: "The finding names the
operation and the exit. It does not name a
test. To find the test whose writes change, we
compared the lines that `--write` added with
the history of the code."

## Context

- `tinker check` compares the write sets of
  each exit with `tinker.effects` (ADR 0175).
- A write that depends on time lands inside the
  run in one test run and outside it in the
  next. Then the check is red by chance.
- Since 0.39.2 the fix text says so: writing
  the file again does not help.
- The finding still names no test. The line a
  run writes holds the operation, the exit and
  the cells only.
- The reads check already knows the test line
  of a test's call (ADR 0176). `tinker check`
  asks for both kinds of fact in one test run.

## Precedent

- **coverage.py, dynamic contexts** ("who tests
  what"): each line that ran is kept with the
  test that ran it. A report then names the
  tests of one line.
- **Stryker, `perTest` coverage**: each mutant
  is kept with the tests that reach it.
- **A snapshot test** (Jest, Vitest): a failed
  snapshot names its test.

Ours is simpler: no report of its own and no
flag. Only a finding names tests, and only for
its own exit.

## Options considered

- **A, chosen.** The finding names the tests of
  each write set the runs gave.
- **B.** No tool change. The person compares
  the diff of `--write` with the history.
- **A flag** that prints the tests. Not chosen:
  one more thing to know, for a finding that is
  rare.
- **A second test run** to tell "the code
  changed" from "the same code gave another
  set". Not chosen: it doubles a red check, and
  a write that depends on time can give the
  same set twice.
- **The test's name** in place of its line. Not
  chosen: the capsule runs under more than one
  test runner and knows none of them. A stack
  names a line under each.

## Decision

1. **The finding names tests.** Under a
   `tinker/effect` finding, each write set the
   runs gave has one line. The line names the
   tests that gave that set.
2. **A test is named by its test line**, as in
   ADR 0176 point 7: the line of the test's
   call, as a path from the app's root.
3. **The test of a run** is the test's call the
   run is inside. In one process that is the
   run above (ADR 0176 point 2). Across a real
   socket the call's execution id links them
   (ADR 0176 point 3). A run inside a run takes
   the test of the run above it.
4. **A run with no test's call** has no test
   line: a start hook, a timer, the sweeper. A
   set that only such runs gave says
   `no test's call`.
5. **A set's line is short.** Its test lines
   are sorted, each once. It shows the first 3,
   then `N more`.
6. **The line of each set looks like this:**

   ```text
   src/ops.ts:5 tinker/effect door.open locked:
     writes{doors.list} or writes{},
     file says writes{}
     writes{doors.list}: tests/door.test.ts:41
     writes{}: tests/door.test.ts:12,
       tests/door.test.ts:57,
       tests/lock.test.ts:8, 2 more
   ```

   The check prints the finding on one line and
   each set on one line. They wrap here.

7. **A set that only the file has** has no
   line: no run gave it, so no test did. The
   lines of the exit's other sets name the
   tests that reach the exit now. With
   `no run` the finding has no such line.
8. **Facts only**, as ADR 0175 point 9. The
   tool does not say which test is wrong, and
   it does not say "flaky".
9. **Nothing else changes.** The compare is the
   same. `tinker.effects` keeps its bytes and
   its format. The first line of a finding
   keeps its text. `--write` compares nothing,
   so it prints no such line.
10. **The capsule writes the tie only when the
    check asks**, as it writes the write sets
    (ADR 0175 point 12). The tie goes to the
    check's own files, not to a file the app
    commits. No Core change and no new export.
11. **A page test names no test**: it gives no
    line at all (ADR 0175 point 13).

## Not in this decision

- A report of every test of every exit.
- Telling a changed set from a set that comes
  and goes. One test run cannot.
- The test's name, or the test file alone.

## As built

Card cli/effect-names-tests, 2026-12-10.

- The tie goes to `reads.tsv`, the check's own
  file. `effects.tsv` and `tinker.effects`
  keep their lines.
- At its exit, a run under a test's call writes
  a `tested` line: its set, and the test line of
  the call at the top of its chain.
- A run with no test's call at the top, whose
  chain holds an execution id, writes a
  `served` line: its set, the id, and the id of
  the run that holds it. The farthest such run
  up the chain holds it: the server run a
  socket's message started, above each call it
  makes on (decision 3).
- The check links a `served` line by the reads
  check's open-call rule (ADR 0176 point 3),
  over every held call.
- A held test's call that throws writes where
  it ends too. Else it stays open, and a later
  server run with its execution id names no
  test.
- The `id` line of a call that holds an
  execution id now ends with the call's test
  line. So a server run names its test also when
  the call's answer is a plain value.
- The reads check links a server run only to a
  call with a judged answer. This check counts
  every test's call that holds the id. When two
  of them are open, the run names no test.
- A lifecycle hook (`onStart`, …) runs inside
  its call's chain. Its own set names the test
  of that call, as any run inside a run
  (decision 3).
- What a run costs more, under the check only:
  a walk up its chain, one string, and one look
  in the set of lines written. It reads no
  stack: the test line is the one the reads
  check reads already, once per test's call.
- The lines of the sets are part of the
  finding's text. So `tinker check --json`
  keeps its shape: `what` holds them.
- A timer that a test's call set keeps that
  call's chain. Its set names that call's test.
- So does a server or a loop that a test's call
  starts, `beforeAll` included: each request it
  serves later names that call's test line.
