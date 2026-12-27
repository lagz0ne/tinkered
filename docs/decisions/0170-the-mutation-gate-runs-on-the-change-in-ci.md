# 0170 The mutation gate runs on the change, in CI

Date: 2026-11-25. Status: accepted; steps 1 and 2 built.
Accepted: Duke, 2026-11-25 04:20 UTC, option A
(mutation on the change, before release;
B: a canary on `next`, then `latest`;
C: release on green CI, mutation after).
Where: Duke, 2026-11-25 04:24 UTC, option A
(CI, on GitHub-hosted runners;
B: the box, by the lead, as before;
C: the box, on its own core).
Amends: ADR 0114 (a new version on main publishes).
Amends: CLAUDE.md, "Helper writers", lead step 3.
Page: Tinker Trunk Pipeline, v6.

## Context

A fix took hours to reach npm.
CI and release took about 20 minutes of that.

Measured on main `721be1a0`, 2026-11-24:

- CI: 17 minutes. Its three jobs run in turn
  on the box's one runner.
- Release: 2 minutes on the box,
  then under a minute on a hosted runner.
- #54: opened 11-23 06:43 UTC, work began
  11-24 15:38, landed 20:44.
  Its Core lane gave 84.17 on kills,
  with 328 timeouts under load. It ran again.
- cli, the whole lane: about 9 hours
  at box load 34.
- Core: 7,061 mutants. 17 to 18 minutes
  on a quiet box in October, with 3,574.

Each fix ran the whole lane again,
on the box that the model runs load.
No config set `incremental`.

## Precedent

- **Stryker incremental mode** (StrykerJS 6.2).
  It keeps the last run's results in a file.
  It tests again only a mutant whose code
  changed, or whose tests changed.
  The report still scores the whole package.
- **Continuous Delivery** (Humble and Farley):
  a fast commit stage, then slower checks
  in their own stage, on every commit.
- **The app Diff gate** (Duke, 2026-10-19):
  changed lines per change,
  the full run on a schedule.

## Proof

Cloud container, 4 cores, Stryker 10.0.0,
main `721be1a0`, cli `src/graph-rules.ts`:

- Run 1, full: 80 mutants, 14 min 21 s.
  3 min of that is the dry run.
- One line changed, same behavior.
- Run 2, `--incremental`: 74 of 82 results
  reused, 8 mutants ran.
  3 min 49 s, score 100 both times.

The dry run (every test, once) runs each time.
It is the floor of a run on the change.

Full lanes on hosted `ubuntu-24.04`,
branch `claude/project-thread-p5j11r`,
2026-11-25, no base (every mutant):

- core: 6,868 mutants, 103 min, 86.77
  (60 timeouts; the box run gave 328).
- react: 507 mutants, 50 min, 90.14.
- flight-trial: 1,775 mutants, 26 min, 88.62.
- bun: 843 mutants, 12.5 min, 86.95.
- bun run: 59 mutants, 8 min, 91.53.
- entry: 457 mutants, 1.7 min, 86.18.
- entry run: 8 mutants, 15 s, 87.50.
- devtools: 153 mutants, 12 s, 98.04.
- cli: 3,638 mutants; one job stopped at
  the 5-hour limit, unfinished.
- blueprint: its dry run finds no test,
  on main too. Out of the matrix until
  card `tools/blueprint-mutation-lane`.

First run on main, `2a2e65b8`,
run 45587569363, all green:

- core: 6,868 of 6,868 results reused,
  1 min, 86.78.
- react: 507 of 507 reused, 1 min, 90.14.
- cli, 7 shards, no base yet:
  69 min to 3 h 38 min a shard.
- cli score job: 3,776 mutants,
  94.44, floor 85.

## Decision

1. Each mutation lane runs on a
   GitHub-hosted runner (`ubuntu-24.04`),
   one job per lane, side by side.
   Workflow: `.github/workflows/mutation.yml`.
2. A lane is one Stryker config.
   `bun` and `entry` have two lanes each:
   the main config and `stryker.run.config.mjs`.
   A lane too long for one hosted job runs
   as shards, by whole files (`--mutate`),
   with no break of their own.
   `scripts/mutation-score.mjs` adds the
   shards up and breaks at 85 for the package.
   cli has 7 shards: its one job ran past
   the 5-hour limit (3,638 mutants).
3. Each lane runs `stryker run --incremental`.
   It restores the newest base from the
   Actions cache and saves its own result.
   A failed lane saves its result too:
   its results are still true.
4. The score is the whole package's,
   so the floor stays 85 per package.
   Each config keeps `break: 85`.
5. Each night, and on demand, every lane
   runs with `--force`: all mutants.
   That run is the new base.
6. Step 1: the workflow runs on each push
   to main and gates nothing,
   until it is green on main.
7. Step 2: the release waits for the
   mutation workflow on the same commit,
   as it waits for `ci`.
8. Then the lead no longer runs a lane
   by hand before landing.
   The card's proof names the CI run.
   A writer may still run
   `--incremental` at home, for speed.
9. A red lane on main is a red trunk:
   fix forward or revert in 10 minutes.

## What incremental does not see

Stryker says so in its own docs:

- a change in a file it does not mutate
  and that is not a test file;
- a new dependency, a config, an env value;
- a test change, for a command-runner lane
  (`bun` run, `entry` run):
  it sees mutant changes only;
- static mutants: no coverage, so no
  test link.

The nightly `--force` run sees all of it.
So a gap lasts a day at most.

## Not chosen

- **Canary on `next`** (Q1 B): a fix
  reaches users in 20 minutes, but npm
  carries two versions per fix, and a
  `next` build has not passed mutation.
- **Mutation after release** (Q1 C):
  npm could ship code with weak tests.
- **The box** (Q2 B and C): load causes
  the timeouts. One kept core is too slow
  and blocks the benchmarks.

## Found while building

`ubuntu-latest` is Ubuntu 26.04 now.
Playwright 1.55 has no Chromium for it.
So the lanes pin `ubuntu-24.04`.

## Amended 2026-12-23: two fixed costs cut

Duke, 2026-12-23 06:18 UTC: make the
mutation run faster; speed is everything.
His standing rule: a speed fix that works
lands without a card.

Measured on runs of 2026-12-23:

- A push waits for the run before it.
  `dd7ee52f` waited 67 minutes.
- 47 lanes share GitHub's 20 job slots.
  On `4679708b`, Core began 18 minutes late.
- On a Core-only push, each cli shard still
  installs, builds and runs its dry run:
  about 5 minutes, to reuse every mutant.
- Core reran 1,423 mutants in 76 minutes:
  3.2 s each, on the Vitest runner.

Proof, cloud container, 4 workers, the
same mutants on both runners:

- `src/memory.ts`, 197 mutants:
  Vitest runner 4 min 00 s,
  Bun runner 1 min 45 s.
- `src/rpc.ts`, 422 mutants:
  Vitest runner 7 min 09 s,
  Bun runner 2 min 24 s.
- No kill lost. 5 more kills on Bun:
  an unhandled error between tests,
  which fails `bun test` in CI too.

Decisions:

10. A lane whose package has no change
    since the commit of its base takes the
    base as its report. It installs, builds
    and runs nothing. Its score is checked
    against its config's `break`, since a
    failed lane saves its base too.
    Incremental would give the same report:
    no mutant and no test of the package
    changed. A change to `mutation.yml`
    runs every lane. A package's
    `package.json` and Markdown files do
    not count: a release bumps them in
    every package, and incremental sees
    neither.
11. Core's lane runs on the Bun runner
    (`@hughescr/stryker-bun-runner`), as
    its tests run on `bun test`. It runs in
    place: in a sandbox copy, the preload
    resolves Core to the source outside it.
    The lane is `core-bun`, so no Vitest
    result is reused in its base.

Not chosen:

- **@mizchi/mutator 0.5.13**: on
  `src/memory.ts` it took 1 min 20 s, but
  ran 85 mutants of its own set (151 more
  failed its type check). Per mutant it
  was slower than Stryker on Bun. A new
  set would also change what the floor
  means.
- **`ignoreStatic`**: 341 static mutants
  take about half of Core's time on a
  change, but leaving them out changes the
  score.

## Amended 2026-12-23: a push tests its changed lines

Duke, 2026-12-23 10:20 UTC, option A
(changed lines on a push, the full run at
night; B: the whole package, as before;
C: PBT and MBT only, no mutation).

Precedent: Google's diff mutation
(Petrovic et al., "Practical Mutation
Testing at Scale", 2021). It mutates only
the lines a change touches, at most one
mutant per line. Median mutants per change:
820 for all of them, 77 for one per line.

Count, 15 Core pushes of December:

- 0 to 287 mutants a push, median 9.
- The setMany push (`4679708b`): 34.
  Its incremental run took 1,423.

Proof, cloud container, 4 workers,
the setMany push: 34 mutants, 1 min 20 s.
Score 76.47: 5 survived, 3 had no test.
The whole package passed at 88.

Decisions:

12. A push runs only the mutants on lines
    it changed, since the lane's last
    checked commit.
    `scripts/mutation-lines.mjs` picks,
    per changed line, the smallest
    one-line node with a mutant.
    Stryker runs every mutant inside that
    node's range: about one per line.
    The config's `break` applies to them.
13. A lane that passes saves its commit as
    the checked one. A failed lane saves
    none, so its lines stay in the next set.
14. A push also checks the package floor on
    the newest base: the last full run.
15. Only a full run saves a base: the
    nightly `--force` run, or a lane with
    no base and no checked commit.
16. An equivalent mutant on a changed line
    gets a `// Stryker disable` line, with
    its reason.

What a push no longer sees, until night:

- a test change alone;
- a mutant off the changed lines that a
  change elsewhere made live.

The nightly run sees both, and a red
nightly base fails every push (d14).

## Amended 2026-12-23: Core mutants run in one warm process

Duke, 2026-12-23 11:14 UTC: "if we read
more carefully to what tinkered is, we'll be
able to do mutation much faster rather than
sticking to the bruteforcing nature without
loosing the quality bar".

What brute force did: 1,824 of 7,286 mutants
were static. Each got the whole suite in a
new process: about 11 s when it survived,
and most of that was real waiting.

Facts of Tinkered that a runner can use:

- Core's state is in its scopes and its
  modules. New modules are a new Core.
- Core reads the clock in one place
  (ADR 0034). The tests use no mocks.
- Units are made at module load, so the
  imports say which tests can see a static
  mutant.

Precedents: a fork server (AFL), a paused
clock that moves on when idle (tokio),
killers first (PIT's history).

Proof, all Core mutants, cloud container,
4 workers, against the Bun runner on CI:

- 4 min 32 s for 7,295 mutants, with
  Stryker's start and the dry run.
- 7,286 mutants in both runs. No real kill
  lost. 3 more real kills.
- 47 mutants that CI called a timeout now
  survive. Plain `bun test` passes with each
  of them: a slow machine had counted them
  as killed.
- Score 87.76, before 88.36. The 47 false
  timeouts are the difference.

Decisions:

17. Core's lane runs on our own Stryker test
    runner, `scripts/warm-mutation`. One Bun
    process per worker gives each mutant a
    new Core, in virtual time. Stryker keeps
    the mutants, the report and the floor.
    This replaces d11.
18. A failure is a kill only when the mutant
    causes it: the test alone fails with the
    mutant and passes without it, or the
    order of `bun test` shows the same.
19. A static mutant runs every test, but for
    a test over 20 ms that neither runs nor
    imports the mutant's code.
20. A mutant is a timeout by its hit count,
    or when one test gives no sign of life
    for 5 s. The machine's speed no longer
    decides it.

Trap: `tsconfig.json` stays in Core's
`ignorePatterns`. Stryker 10 rewrites one in
its sandbox with an API that TypeScript 7
does not have, and stops.

## Amended 2026-12-23: React stops at the first kill

React's lane was the longest after the cli:
63 min for 597 mutants, about 15 s for each
killed one. Two causes, both measured:

- A browser test waits for its page until the
  test's limit, 8 s here. A broken mutant
  fails many tests, one after another.
- Vitest's `bail` stops the other files on
  the first run only. Stryker keeps one
  Vitest for all mutants, so each later
  mutant ran every file after its first
  failure. Vitest also runs the longest file
  first.

Precedent: PIT runs the quickest test first
and stops at the first kill.

Proof, all 549 mutants, cloud container:

- 5 min 55 s with 3 workers. The night's
  lane took 63 min on CI with 2.
- The same 75 mutants survive, compared by
  text with the night's report.

Decision:

21. React's lane runs on
    `scripts/first-kill`, a small wrapper
    around Stryker's Vitest runner. It runs
    one test file at a time, most kills per
    ms first, and stops at the first kill. A
    browser test's limit is 3 s and 3 times
    its own time in the dry run.

## Amended 2026-12-23: the cli keeps its tools' answers

The cli's lanes were 27 of the 31 job hours
of a night. Each test runs `tinker` on a
small app, and `tinker` runs lint, types and
the app's own tests. Of 233 s for a whole
pass, about 190 s were in these tools. No
mutant changes them.

Precedent: Bazel's action cache. An action
is a command, its env and its input files.
The same action has the same answer.

Decisions:

22. The cli's lanes set `TOOL_MEMO`, a
    folder. `packages/cli/tests/tool-memo.ts`
    keeps the answer of `vp lint`, `tsc`,
    `tsrs` and an app's test command there.
    The key is the command, the env, the
    app's files, and each file of the cli
    that the app names or that one imports.
    Such a file counts as it was before
    Stryker's mutants: none is on in a tool's
    run. So the lanes share their answers.
    A run that does not ask for text is not
    kept.
    A tool that `tinker check` starts on a
    thread (ADR 0190) has the memo there too.
    A test whose programs look at each other
    takes `TOOL_MEMO` out of the env for its
    run: a kept answer has no other program.
    The memo leaves out the folder where
    `tinker` keeps its facts (ADR 0224). No
    tool reads it, and the graph renames a
    file there while a tool runs. On a new
    machine the memo then read a file that
    was gone, and the lane was red (#172).
23. CI keeps the folder between runs, by the
    lockfile, our lint rules and the packages
    that a test's app links, less their
    versions. No other key restores it.
    (d34 changes who writes it.)
24. A normal test run has no memo.
25. The cli's and the UI's lanes run on
    `scripts/first-kill` too (d21). The cli's
    mutants get 60 s over the tests' own
    time: a slow machine is no kill.
26. A test file that a mutant keeps from
    loading is a kill. `vitest run` fails on
    it, but Stryker's Vitest runner reads it
    as a pass. The UI's lane used the command
    runner for this, one whole run a mutant.

What the timeouts hid. Last night's score of
the cli was 88.88, and 1,086 of its kills
were timeouts. With no slow tool, 563 of
those mutants live, and the score is 82.54,
under the floor. 12 of the 563, put in the
source by hand:

- 10 pass the plain tests: false kills.
- 2 fail them, both in `src/test.ts`. The
  test that sees them runs in a child
  process, and Stryker does not turn a mutant
  on there.

New tests in this change kill those 2, and
bring the score to 88.76.

Proof on CI, every mutant, with an empty
memo at the start, before the lanes shared
their answers:

- The cli: 439 job minutes, before 1,587.
  Its longest lane took 23.3 min, before 124. The first version lost one kill: a
  test depended on timing. It is fixed.
- React: 8.6 min, before 63. The score is
  the same.
- The UI: 3.4 min, before 30. The score is
  the same.

## Amended 2026-12-24: the last kill goes first

The graph's state lines (ADR 0219) brought
more than 5,700 new mutants and slow tests.
The next night took 1,286 job minutes for
the cli without its longest lane. It took
404 before. Three causes, each read from
that night's reports:

- A mutant that no test kills runs every test
  that covers it. That now takes longer than
  the limit of d25, so it ended as a timeout:
  a false kill, after 4 to 6 minutes. 562
  mutants of the cli ended as a timeout.
- A kill came late. In the slowest lane, 93
  tests ran before the one that fails.
- A mutant that code outside a test reaches
  ran every file. So one test file built the
  same graph for each of its 91 tests, to
  keep the graph's code inside a test.

Precedent: PIT keeps a history file. It runs
the test that killed the mutant last time
first.

Decisions:

27. A lane reads the kills of its base
    report. The tests that killed the
    nearest mutants run first, 4 at most,
    then the files (d21). This is an order
    only: each mutant runs, and each verdict
    is new. Such a kill counts only when the
    test passes alone with no mutant.
28. `scripts/first-kill` keeps the coverage
    of each test file. A file has its own
    modules, so a mutant that it does not
    reach cannot fail it. A mutant that a
    file reaches at its load runs that whole
    file, and not the others.
29. So a test file builds a graph once, in
    `beforeAll`, and not for each test.
30. The time limit is per test file: 30 s and
    5 times its own time in the dry run. A
    file over it does not end: the process
    stops, and the mutant is a timeout. The
    limit of Stryker for a whole mutant is
    now far over what all the tests take, so
    a mutant that no test kills is not a
    kill.
31. The cli's lanes keep what the TypeScript
    engine said. No mutant is in the engine.
    With the same files and the same requests
    so far, it gives the same answer. The run
    with no mutant keeps the answers in the
    sandbox, and a mutant's run gets them,
    with no engine. A mutant that asks
    something new ends that run: it is no
    verdict. The file runs again with real
    engines. The ids in an answer are new in
    each engine, so a real one cannot go on
    where the kept answers end.
    Precedent: a recorded HTTP client (VCR).
32. A real engine runs with no garbage
    collection, up to 2 GiB. It lives for one
    small app. esbuild does the same.
33. Code that only makes the graph faster has
    a test that counts:
    `packages/cli/tests/engine-requests.test.ts`
    asserts how often the graph asks the
    engine. No other test sees such a change,
    so each of its mutants ran every test.
    This one test of 0.1 s kills 64 of them.

Proof on CI, every mutant of the slow lanes,
with an empty memo at the start:

- The 12 lanes that ran the night before too:
  191 job minutes, before 432. With d27 to
  d30 alone: 300.
- The verdicts of these lanes against the
  night's: no kill is lost. 165 false kills
  by a timeout are survivors now.
- So the cli's score goes down with no change
  in its tests: the night said 89.1. The
  honest score is between 85.5 and 86.9.

## Amended 2026-12-25: one job fills the store

The first full night with d27 to d33: the 41
cli jobs that also ran the night before took
718 minutes, before 1,243. The cli's score is
87.1, floor 85.

What was still slow:

- All 52 cli jobs restored the same store of
  the tools' answers (d23), and it was empty.
  Each lane could save it. The first lane to
  end had no answers, and GitHub never writes
  a cache key again.
- So the first test run took 4 to 7 minutes
  in each job: 245 of all 989 cli minutes.
- New code of the day fell into the lane
  `cli-7-rest`. It grew from 478 to 1,245
  mutants, and GitHub stopped its machine.

Decisions:

34. The workflow `cli-answers` fills the
    store after each push that changes a
    package: it runs the cli's tests once.
    The lanes only read the store. Its key is
    the tools (d23), then the cli's code and
    tests. A lane takes the newest store of
    the same tools: each answer has its own
    key (d22), so an older store is only a
    smaller one. The workflow gates nothing.
    Precedent: a remote cache that only CI
    writes (Bazel), and the restore keys of
    GitHub's cache.
35. `src/linked.ts` has a lane, and so has
    `tinker build` with `tinker dev`.
36. The cli's shards have one checked commit.
    Their score job saves it, and only when
    the score is green (2026-12-25).
    Before, each shard saved its own, though
    a shard has no floor. So the lines of a
    red score were not in the next set.

Proof on CI, with the store full, every
mutant of eight cli lanes:

- The first test run takes 1.6 to 2 minutes
  in each lane, before 4 to 7.
- `cli-7-rest` ends in 23 minutes.
- The two new lanes took 10 and 7 minutes
  with no store, 8 and 5 with it.
- No verdict of an old mutant moved: 564
  compared.
- Of 9,654 mutants in two full CI runs, no
  kill became a survivor (d27 to d33).
