# 0240 `tinker walk` is gone

Decided by Duke on 2026-12-28 (05:03 UTC, option
"Remove the walk too"). His rule from the same day,
04:17 UTC: "if we can't prove the value, we'd rather
clean our mess up".
Supersedes: ADR 0229, ADR 0231 and ADR 0232.

## The need

The walk made calls of every operation of a real app
from their own schemas, and two calls at once
(ADR 0229). It did find faults: five in one app, and
several in another.

But it has no user:

- No app has a `walk` file on its main. Five apps and
  the largest one were read on 2026-12-28.
- It needs a file from the app: the world, the
  people, the parts of a state. Nobody but its writer
  wrote one.
- `tinker check` does not run it, so nothing calls it
  back to mind.

Its price is paid by all of us: 2,900 lines of code,
2,800 lines of tests, four lanes of planted faults,
and four packages for its tests.

## The decision

1. The command `tinker walk`, the entry
   `@tinkered/cli/walk`, the key `walk` of
   `tinker.json` and the skill `walk` are gone.
2. An app that has the key takes it out: it does
   nothing.
3. 0.61.0 is the last version with the walk.
4. The template keeps its own small property and
   model tests. They use `fast-check` and need
   nothing from the CLI.
5. CI keeps its Postgres: the live tests of `bunSql`
   need it.

## Not taken

- **Keep it, off until an app asks.** It was that
  already. We would go on testing and explaining it.
- **Try it on the largest app first.** It would show
  if there are faults, not if somebody runs it.

## What would bring it back

An app that wants to run it in its own CI. The code
is in the tag `v0.61.0`.
