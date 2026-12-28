# 0224 tinker graph keeps what it read of each file

Accepted by Duke on 2026-12-23 (13:55 UTC,
option "Keep facts per file first").
Adds to: ADR 0219 (format 5), ADR 0190 (the
engine and the check that runs side by side).
Changed by: ADR 0239. The facts of the state and lock
lines are gone: how values go in a file, what an
operation does, and decision 5.

## What the user said

- "Don't trust the initial discovery, it can go
  way faster than this. Use more advanced
  techniques" (2026-12-23 11:12).
- "Keep facts per file first", on the card that
  asked to land format 5 (13:55).

## The need

A person edits one file, and `tinker graph` reads
the whole app again. The lines of format 5 look
at all code: who changes this object, which
function gets that row. So one skipped file can
make a line wrong.

## Precedent

- **IntelliJ and Sorbet**: facts for each file by
  itself, then a cheap step over all facts. Only
  a file that changed is read again.
- **Shake and Salsa**: an answer keeps the list
  of what it read (a verifying trace). It holds
  while that is the same. When a part gives the
  same result again, nothing above it is old
  (early cutoff).
- **`tsc --incremental`**: a file is old for
  others only when its printed declarations
  (`.d.ts`) change.
- **`rustc`**: it can compute a kept result again
  and compare (`incremental_verify_ich`). Our
  proof is the same.
- **Babel, ESLint, Prettier**: a tool keeps its
  files in `node_modules/.cache/<tool>`.

## Decision

1. `tinker graph` and `tinker check` keep the
   facts of each file for the next run, in
   `node_modules/.cache/tinker/`. There is no
   flag. To delete the file costs time only.
2. A file is **as it was** when three things are:
   - its text;
   - what the names of its imports lead to;
   - the printed declarations of each file that
     its types can reach.

   So a new body of a function leaves the files
   that import it as they were. A new type of an
   export does not.

3. The types that a file can reach go by the
   imports of the printed declarations, not of
   the code.
   - When `tsc` cannot print the declarations of
     a file, its text and the imports of its code
     count.
   - `declare module "x"` counts for a file that
     can meet the package `x`. A `declare global`
     and a script count for all.
4. Facts come in three kinds:
   - The **lines** of a file, and **how values
     go** in it. They hang on that file and on
     each file that the reader took code from.
   - **Whether a value is state**. It hangs on
     its files, and on each place in the app that
     uses the name.
   - **What an operation does**. It hangs on its
     files, on the lines of each operation that
     it calls, and on what the app does to each
     name on the way.
5. A change of a value is named by its field and
   its type, not by its place. So a new
   `row.status = "a"` makes old only the
   operations that such a change can touch.
6. No fact holds with another CLI, engine,
   config, or package.
7. **These runs read everything:**
   - a run with `CI` set, so a wrong kept fact
     cannot pass the gate;
   - an app with `runExternalCode` in its
     tsconfig: what such code says of a file is
     not in its text;
   - `tinker build`: an old fact there is a wrong
     answer in production.

## How we know that a kept answer is right

Printed lines are a weak proof. Random edits,
with the lines of a kept read against those of a
full read, found no difference in 44 rounds. But
three bugs were there:

- a schema that two calls of one operation share
  was remembered without its files;
- an operation did not hang on a helper function
  of an operation that it calls;
- a file with no import and nothing to follow
  hung on no file, not even on itself.

Put back one at a time, the random edits missed
all three. So the proof is now a **sweep**:

- One edit at a time, from the same clean start:
  each word, `await`, database verb, schema and
  line; each file gone; and each export changed
  by each other file, in seven forms.
- After each edit it compares **each kept fact
  and what it hangs on** with a new read, not
  only the lines. Then it takes the edit back,
  and compares again.
- It finds each of the three bugs in 50 seconds.

Result on 2026-12-23: 1,440 edits on five small
apps and 96 on acountee, omarchy-mail and Hedl.
No fact and no line differs.

Each of the three bugs has a test in
`packages/cli/tests/kept.test.ts` that fails
without its fix.

## Limits

- An edit of the database schema, or of a type
  that most files see, makes most files old. Then
  a run takes as long as a full one.
- A first run writes the facts too. It takes 1
  to 2 s more than a full read, once.
- Facts hang on files, not on functions. An edit
  of a file that many operations call makes all
  of them old. The next step is known: one
  summary for each operation, as Infer has for
  each function. It gives no gain yet, because
  the check waits for the lint.
- The lint keeps nothing. After an edit it is
  now the longest part of `tinker check`: 3 s in
  acountee.

## As built

Measured on 2026-12-23 in the cloud container (4
cores), turn by turn, middle of 3 edits of 3
files. "Main" is 0.52.0 with graph format 4: it
prints fewer lines, and runs the types, the lint
and the graph one after another. Hedl is a copy
of its main of that day.

- **The whole `tinker check` after an edit**,
  before the tests:
  - acountee: 9.1 s on main, 6.7 s now;
  - omarchy-mail: 10.2 s, now 7.8 s;
  - Hedl: 18.9 s, now 12.8 s.
- **The same with `"types": "tsrs"`**:
  - acountee: 5.5 s, now 3.3 s;
  - omarchy-mail: 5.3 s, now 2.9 s;
  - Hedl: 10.4 s, now 4.8 s.
- **The same with `CI` set**, a full read, 2 runs:
  10.2 to 7.1 s, 11.1 to 8.2 s, and 21.4 to
  15.6 s.
- **`tinker graph` alone, after an edit:**
  - acountee: 3.2 s, now 2.0 s;
  - omarchy-mail: 3.3 s, now 2.7 s;
  - Hedl: 8.2 s, now 3.6 s.
- **`tinker graph` alone, a full read:** 3.0 to
  3.7 s, 3.4 to 4.2 s, and 7.5 to 10.3 s. The
  lines of format 5 cost that.
- **The first run**, which writes the facts: 4.6,
  5.3 and 12.3 s.
- **With no edit:** 0.6, 0.7 and 1.4 s.
- An edit of a file that many operations call
  gains nothing: `store.server.ts` in omarchy-mail
  takes 3.5 s, and 3.3 s on main.
- One edit of Hedl's board makes 2 operations
  old. It was 170 when a change had its place in
  the kept text (decision 5).

## Amended 2026-12-25: names on a disk that ignores case

- On a Mac and on Windows the types engine names
  the file of a declaration in lower case.
- A fact then hung on a path that no file has, so
  an edit of that file did not make it old.
- `Trace` now turns such a name into the one that
  the program has.
- The test starts the engine as it is on a Mac
  (`tests/kept.test.ts`).

## Rejected

- **A process that stays** (a daemon, as `tsc
  --watch`): it is faster still, but a person or
  an agent must start and stop it, and it holds
  memory. A file has no life to manage.
- **`tinker check --changed`** (ADR 0190,
  decision 6): it is a part of the check, so it
  can say OK too early. Kept facts give the full
  answer.
- **A flag to turn it on or off**: `CI=1` reads
  everything, and one more flag is one more thing
  to know.
- **A smaller file.** Hedl's file has 23 MB, and
  to read and write it takes 0.25 s. A smaller
  form gives nearly no time.
