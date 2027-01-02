# 0246 A new copy of a function fails the check

Decided by Duke on 2027-01-02 (06:28 UTC, "Yes,
should be an error", on the question of what the
check does with the copies that an app has).
Changes: ADR 0245 point 7, and its "Not taken: a
finding".
Changed by: ADR 0247 (point 3: only from 50 tokens
and 5 lines).

## The need

The same lines (ADR 0245) are a fact, and a warning
on a fact stops nothing: the next copy goes in.

To fail on each copy at once stops the work. On
2027-01-02 two apps had 135 and 96 same lines.

## Precedent

- **Clean as You Code** (SonarQube). The gate is on
  new code. Old code does not block a change.
- **A baseline file** (PHPStan's baseline, ESLint's
  bulk suppressions). One committed file lists the
  faults that are there. A new one fails. One that
  is fixed leaves the file.

Ours is the baseline file, and it is simpler on one
point: the file is `tinker.graph`, which the app
commits already. There is no second file and no
command of its own.

## The decision

1. The `same` lines of the committed `tinker.graph`
   are the copies that the app has.
2. A same line of the code is known when the file
   has one of these:
   - a line of the same code, with as many places
     or more;
   - a line with each of its places.
3. A same line that is not known is a finding,
   `tinker/same`, of the graph stage. It is at the
   first place that the file's line does not have.
4. `--write` does not write such a line. The line
   that it grew from stays as the file has it.
   `tinker graph --write` does the same, and says
   how many it left out.
5. A file that can hold no same line takes each one
   at its first write: no file, or a file from
   before format 7.
6. A copy that the file has stays under the warning
   of ADR 0245 point 7.
7. There is no exception key.

```text
src/order/ops.ts:40 tinker/same a new copy:
  src/order/ops.ts#idOf has the code of
  src/cart/key.ts#keyOf
  help: keep one of them, and use it in each
  place
```

## Why two ways to be known

- The same code, as many places: a holder gets a
  new name, or its file moves. The code's name
  stays, the place changes.
- Each of its places: one edit of every copy, or an
  import that gets a new name. The places stay, the
  code's name changes.

Without the second, one new name of a shared import
makes each old copy that uses it a finding.

## As built

- `sameAgainst` in `packages/cli/src/graph/same.ts`,
  and `fileRows` in `graph.ts`.
- Places count: `a a b` against `a b` has one new
  place, the second `a`.
- `tinker graph` with no `--write` prints each
  line of the code, the new ones too.

## Limits

- A file that moves, with a copy that uses another
  name of that file: the code's name and the place
  change at once. It reads as a new copy.
- A copy with one token changed is no same line, so
  it passes. The judge of look-alikes (ADR 0245,
  Next) is the answer to that.
- To delete `tinker.graph` and write it again takes
  each copy. The diff of the file shows it.

## Not taken

- **Fail on each copy.** It stops the work on an
  app with many copies.
- **A warning only.** It stops no new copy.
- **An exception in `tinker.json`.** No case asks
  for one yet. One function that both places use
  is always possible for code with the same
  imports.
- **Git as the baseline.** It needs the history,
  and a CI clone is often one commit deep.
