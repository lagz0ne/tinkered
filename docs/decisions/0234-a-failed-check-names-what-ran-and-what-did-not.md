# 0234 A failed check names what ran and what did not

Decided on 2026-12-25, from #164 and #167. Duke
picked both.
Changes: ADR 0156, "at most 5 findings", for the
stages after the tests. The words of `--no-tests`
(#104) name one stage more.

## The need

`tinker check` prints the findings of the first
stage that fails. The report did not say what came
after it.

- **An app of about 800 operations** had a red
  exits stage for some time. Behind it,
  `tinker.effects` got more than 100 new lines, and
  no one knew (#164).
- **`tinker check --write` wrote a file and did not
  say so**, when the check then failed (#164).
- **The exits came 5 at a time.** The tests of that
  app take 11 minutes, so each next 5 cost 11
  minutes. The check knew all of them (#167).
- **A return type wider than the code** gives an
  exit that no test can reach. The text said only
  "add a test" (#167).

## Precedent

- **`make -k`**: do all that one run can do, tell
  each failure, and name the targets that were not
  made because of one.
- **GitHub Actions, Go's test runner**: a step that
  did not run is there in the report, as `skipped`.

## The decision

1. **Each report has `ran`.** It names each stage
   that ran, also the one that failed. A stage with
   findings has their count, and a stage that wrote
   its file says so:

   ```text
   ran: tsc, lint, rules (66 files), graph (…),
   tests, exits (7 findings),
   effects (212 lines, 108 findings)
   ```

2. **Each report but `ok` has `skipped`.** It names
   each stage of this app that did not run. These
   are the two words that a clean report had.
3. **One test run gives three stages:** the exits,
   the effects and the kept answers. The check
   prints the findings of the first one, and counts
   those of the others. New tests change them, so to
   read them all is too early.
4. **Before the tests, at most 5 findings print:**
   types, rules, graph and budget. The next look is
   fast. **After them all print**, also those of a
   stage from outside.
5. **The skill's text says what to do** when the
   declared return type is wider than the code.
6. `--no-tests` names each stage that it skips, so
   `effects` too.

`--json` has the same data, in the same words.

## Limits

- The count of the effects while the exits fail
  holds what a new test will change. To see them,
  run `tinker check --write` and read the diff.
- The check does not say which answer the code
  never gives. It reads the declared type.
