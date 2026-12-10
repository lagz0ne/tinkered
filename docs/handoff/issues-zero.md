# Handoff: issues-zero

Written 2026-12-08 by paseo-bbcd338.
Repo: `/home/rocky/dev/tinkered`.
Mission page: `docs/missions/issues-zero.md`.
Leads so far: paseo-bbcd338. Do not resume it.

## Goal

Keep the open issues of `lagz0ne/tinkered` at 0.

## Done

- #103 closed as exists (`z.lazy`), 2026-12-08.
- 0.38.0 is on npm (bump `e620f130`, 2026-12-09).
- #112 and #114 closed with that release.
- 0.38.1 is on npm (bump `9f3ac137`,
  2026-12-09). #106 closed with it.
- #116 closed with ADR 0195 (a window read
  loads in pages), 2026-12-09. Its build is two
  Ready cards: `core/paged-read`, then
  `skills/paged-read`.
- Duke picked on 2026-12-09 05:42 UTC: #113 B,
  the discussions A, #115 B.
- #24, #25, #85, #91 and #97 closed with a map
  to the board (`e995761f`): five Parked cards
  and four rows in core feedback.
- ADR 0196 is on main (`e995761f`): a worker
  run from a start hook is its own trace.
- #115 closed, 2026-12-09: three of its four
  Core facts are in the Core skills. The loop
  itself is the Parked card `harness/package`.
- 0.39.0 is on npm (another lead's bump,
  `0a9d7e29`).
- 0.39.1 is on npm (bump `f4c2b72c`,
  2026-12-09). It holds the #115 skill lines.
- 0.39.2 is released (bump `3d11124c`,
  2026-12-10). It holds the first half of
  #117: the advice for a write set that comes
  and goes, in `core/testing` and the cli
  README.
- 0.39.3 is on npm (bump `d247513f`,
  2026-12-10). #118 closed with it, as exists:
  a lost link is data in `board.faults`. The
  `core/rpc` skill shows the code.
- 0.40.0 is on npm (bump `95e3210f`, released
  from `518378f6`, 2026-12-10). #113 closed with
  it: a worker run from a start hook is its own
  trace, with a link (ADR 0196). Duke picked
  the wide link: also after the span has ended.
- 0.41.0 is on npm (bump `078f4ed5`,
  2026-12-10). #117 closed with it: a
  `tinker/effect` finding names the tests of
  each write set (ADR 0197, Duke picked A).

## In flight

In the ledger:
`mission ledger tinkered/issues-zero --verify`.

- #120 (2026-12-10): a started scope cannot
  install a capsule, so a feature that loads
  later keeps its capsule in the start code.
- Duke turned down a second root and a late
  install: the graph stays whole.
- His idea: the capsule stays at
  `createScope`, and what it imports loads
  later, by a dynamic import.
- The load is the contract's shapes. The bugs
  contract of create is 1,964 B gzip, and
  608 B with keys only.
- Probe 3 passed on main, in one root: a
  contract of keys, with shapes that load with
  the feature's chunk. No change to Tinker.
- The first answer on the issue shows the
  second root. It is out of date. Write the
  new answer after Duke picks.
- The probe files are in
  `../tinkered-triage-120`, not committed.
  Probe 3 is `probe-120e.test.ts`, with
  `probe-120-late.ts` and
  `probe-120-shapes.ts`.
- Not checked: the probe's types, a real page
  build of create, React, a real socket.
- The ask to Duke is on the road: the app
  cuts, with a skill section (the lead's
  pick), or Core cuts.

## Next steps

1. #120, when Duke picks A: a card, a section
   in the `core/performance` skill, one Core
   test from probe 3, a row in core feedback
   for the Core form, a bump. Then the answer
   on the issue, and close.
2. #120, when Duke picks C: an ADR first. It
   changes the rule that an edge parses with
   no wait, in rpc and in data. Then a spike
   for the bytes: Core has 379 B under its
   cap, and the rpc entry about 300 B (a sum,
   not measured).

## Waiting on the human

See the ask legs: `mission road tinkered/issues-zero`.

## Traps

- No toolchain on vibea. `npx pnpm` fails inside
  the repo (devEngines): start it from `/tmp`.
- The offload copy has no `.git`. Two test
  files need one: the scripts run `git init`.
- No git hook runs here (`core.hooksPath` is not
  set). Run `vp check` through the gate before
  each push.
- The gate needs no `--host`: vibea2 has the
  Playwright browser since 2026-12-10.
- Before a Playwright bump, tell the perf lead:
  `mission send work/perf "<text>"`.
- The gate runs the site app's checks too.
  `ci` runs them, and a gate without them let
  a red bump through (0.40.0).
- A change to a site test changes the line
  count in `apps/site/tinker.graph`. Run
  `tinker graph --write` in `apps/site`.
- `stryker-sandbox.test.ts` in Core can pass
  its 30 s limit on vibea under load. It takes
  under 1 s on vibea2.
- The main checkout can hold another lead's
  uncommitted lines. Work in a worktree, and
  push with `git push origin HEAD:main`.
- `npm view` fails inside the repo. Read
  `registry.npmjs.org` with `curl`.
- `vp check` checks the format of `.md` too.
  In `TODO.md`, a list inside a card with text
  after it fails. Write the card flat.
  `fmt.sh` in the hub folder runs the formatter.
- A push to main while a bump's `ci` run is
  not done cancels that run. Check
  `gh run list --commit <full sha>` first.
- A new test file that reaches many cli files
  makes the `mutation` lane `cli-7` slow: 2
  hours on the 0.41.0 bump, 5 minutes before.
- A skill file may have 500 lines at most.
  `core/rpc` has 496.
- The Core build reads test files too. A new
  test with a string such as `"up"` can fail
  it (`private-fields.json`).

## How

The gate, from inside a worktree:

```bash
D=~/work/tmp/2026-12-08-tinkered-issues
offload --timeout 55min -- \
  bash -c "$(cat $D/gate-land.sh)"
```

`env PART=rest` or `env PART=browser` before
`bash` runs one half of the tests.

One command with the tools on PATH:

```bash
offload --timeout 40min -- \
  bash -c "$(cat $D/with-tools.sh)" _ \
  'vp check'
```

## Start here

1. Read this file and the mission page.
2. Run `mission ledger tinkered/issues-zero --verify`.
   A FAIL or DO line is your first job.
3. Run `git log --oneline -10` and
   `git status --short`.
4. Run `gh issue list --state open`.
