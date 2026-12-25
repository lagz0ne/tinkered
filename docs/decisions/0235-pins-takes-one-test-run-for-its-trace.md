# 0235 Pins takes one test run for its trace

Decided on 2026-12-25, from #165 and #166. Duke
picked both.
Changes: ADR 0173, decision 4 (one run of each test
file) and the red report. Its other decisions stay.

## The need

- **A small change paid for every test file.**
  `--since` made the mutants few, but the trace still
  ran each test file alone, one after the other. In a
  package with 159 test files a run gave no result in
  25 minutes (#165).
- **A run printed nothing before its end.** Stop it,
  and all it found is lost (#165).
- **A test file of another runner stopped the run.**
  `pins` ran it with the `tests` command, which does
  not know it, and took that for a red test (#166).

## Precedent

- **Stryker, `perTest` coverage:** one first run of
  all the tests says which test reaches which mutant.
- **Stryker's timeout:** the time of that first run,
  one and a half times, and 5 s more.
- **Test impact analysis:** a build keeps what each
  test reached, for the next change.

## The decision

1. **One run of all the tests gives the trace.** Each
   line starts with the test file that runs now. The
   `exits` capsule asks the test runner: the state of
   the Vitest worker, or `Bun.main` in `bun test`.
   Else it is the program itself, as for
   `node --test`.
2. **`tinker check` keeps the trace of its own green
   test run**, in `node_modules/.cache/tinker/`. The
   next `tinker pins` of the same code runs no test
   but those with a mutant in.
3. **The same code** means: the path, the size and
   the time of each file of the repo that git tracks,
   or would track, and the CLI's version. The two
   files that the check writes do not count. With
   `CI` set, or outside a repo, nothing is kept.
4. **The file with the fewest facts goes first.** It
   is about the op, so it often kills the mutant, and
   the other files then do not run.
5. **A run says how far it is**, on stderr: at the
   start, then every 10 s. Each live mutant prints
   when it is found.
6. **A file that wrote no line is `not traced`**, and
   it stops nothing. That holds for a file with no
   `exits`, and for one that the `tests` command does
   not run. The files of a folder with its own
   `tinker.json` are not this app's.
7. **A red test stops the run**, with the output of
   the tests. The report no longer names one file:
   the output does.

## Proof

The app of #165: 20 operations, 20 test files, one
changed operation, three mutants, none of them live.

- 0.58.2: 20 test runs for the trace, 14.4 s.
- This: one test run for the trace, 4.4 s.
- This, after a green `tinker check`: 2.4 s.

The trace adds nothing to `tinker check` that we can
see: the 273 tests of the mail app took 35.4 and
35.0 s without it, 35.1 and 35.6 s with it. The trace
is 0.9 MB.

The name of the running file was checked in Vitest
with `forks`, `threads`, `vmThreads`, `vmForks` and no
isolation, and in `bun test` alone, with `--parallel`
and with `--isolate`.

## Limits

- A test that leaves work behind after its file ends
  can write a line in the name of the next file, when
  the runner keeps one process for all files. Then
  one file more runs with the mutant.
- A test that writes a file which git tracks changes
  the code, so its trace is not kept for long.
- A mutant still costs one start of the test runner.
  To put the mutants in with no new start is still a
  later card (ADR 0173).
