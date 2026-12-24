# 0223 `tinker check` warns over a limit on complexity and copies

Date: 2026-12-23. Status: accepted (Duke,
2026-12-23 16:08 UTC).
Changes: ADR 0186 ("facts only, no threshold").

## What the user said

- Duke, 16:00 UTC, asked where `tinker check`
  could "show the duplication as well".
- Duke, 16:05 UTC: "Depend on what consider as
  duplication. I guess we have sensible defsult
  and having similar configurable for both this
  and complexity".
- Duke, 16:08 UTC, on what to do with old code
  over the limit: "Let them do mark it as
  warning, but other than that, don't do
  anything special".

## Context

`tinker.graph` holds the facts since ADR 0186:
`own{n}` for each operation, and a `copy` line
for each part that repeats. The check printed
neither. A person had to read the file.

The precedent:

- SonarQube, rule S3776: 15 for one function in
  JS and TS.
- The rule of three (Fowler, "Refactoring"):
  two copies may stand, the third is the sign
  to extract.
- ESLint: a rule set to `warn` prints and does
  not change the exit status. `complexity` takes
  `{ max }`.

The apps on their main, 2026-12-23:

- Hedl: 105 of 683 operations over 15, and 7
  parts in 3 operations or more.
- omarchy-mail: 1 of 553, and none.
- acountee: 1 of 385, and none.

## Decision

1. The check warns of two things:
   - `tinker/complexity`: an operation whose
     `own{n}` is over the limit. Default 15.
   - `tinker/copy`: a `copy` line in more
     operations than the limit. Default 2.
     One operation that has the part twice
     counts once.
2. A warning is no finding. It does not change
   the exit status, and `tinker check: OK` still
   prints. No stage stops for it.
3. `limits` in `tinker.json` sets each number.
   One not named keeps its default. A name the
   check does not know stops the run.

   ```json
   { "limits": {
     "complexity": { "max": 15 },
     "copies": { "max": 2 }
   } }
   ```

4. The warnings print above the last line, after
   the budget's facts. Each rule shows its 5
   biggest, how many more, and one fix.
   `--json` holds all of them as `warnings`.
5. They come after a clean graph stage. A run
   that stops before it has none.

6. Added with graph format 5 (ADR 0218's `twice`
   lines): `tinker/repeat`, work that more
   operations below one address ask for than the
   limit. `"repeats": { "max": 2 }` is the
   default. The place of the warning is that
   work. The graph does not know if the inputs
   are the same, so this one is only a hint.

## Not chosen

- A list of old operations with a limit each,
  as ESLint's bulk suppressions.
- A check of changed operations only, as
  SonarQube's new code.
- A failure. Hedl would stay red until 105
  operations are split.

## Consequences

- No app changes a file on upgrade.
- An old app sees a count that should go down.
