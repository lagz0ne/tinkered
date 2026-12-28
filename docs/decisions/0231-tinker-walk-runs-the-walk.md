# 0231 `tinker walk` runs the walk of an app

> Superseded by [ADR 0240](0240-tinker-walk-is-gone.md)
> (2026-12-28): the walk is gone.

Accepted by Duke on 2026-12-25 (00:25 UTC, "Try
B", on the card "Choose who runs the app walk").
Adds to: ADR 0229 (the walk).
Changed by: ADR 0232. The lanes share the walk too.

## What the user said

- "Try B" (2026-12-25 00:25 UTC). B was a command
  `tinker walk`. A was a test file in the app.

## The need

With ADR 0229 an app calls `walk` in a test file.
A trial on two apps showed three costs:

- The test tool loads the app in its own way. In
  the trial each app got a second Vite config.
- Two calls at once is long, and a test file is
  one process. To share it out, the app writes
  jobs, and puts their findings together by hand.
- The findings come as a failed `toEqual`, with no
  word on how to fix them.

## Precedent

- **drizzle-kit, k6**: a command reads a file of the
  app. Its default export says what to run on.
- **Playwright workers**: each worker is a process
  with an app of its own. The next free worker
  takes the next test.
- **Bun** reads the `paths` of `tsconfig.json`, so
  it loads the app's code as its server does.

## Decision

1. `"walk"` in `tinker.json` names a file. It has no
   default, so nothing runs by surprise.
2. The default export of that file is a function. It
   gets `{ lane }`, and gives back what `walk`
   takes. It may add `atOnce` (how two calls run)
   and `close` (how the app stops).
3. `tinker walk` runs the file on Bun, in a process
   of its own. The findings go to stdout, each with
   its fix. All that the app prints goes to
   stderr.
4. `--at-once` also runs each two calls at the same
   time.
5. `--lanes <n>` shares those pairs out over `n`
   processes. Each one opens the app on a database
   of its own, by its `lane`. The next free process
   takes the next pair.
6. Exit 0 is no finding, 1 is a finding, and 2 is a
   file or an app that did not start.
7. `tinker check` does not run it. A walk takes
   seconds to minutes, and it needs a database.
8. The function `walk` stays, for a test that needs
   more than the command gives.

## Proof

- On two apps the command gives the same findings
  as the test file of ADR 0229.
- Two calls at once on one app, 34 pairs: 217 s with
  one process, 125 s with four, on 4 cores. The
  findings are the same nine.
- A killed process, a killed command and Ctrl-C
  leave no process.

## Limits

- The app must run on Bun.
- Each process walks before it takes a pair. So
  more processes help only when there are many
  pairs.
- Ctrl-C does not call `close`. The file drops the
  database of the last run before it makes one.
