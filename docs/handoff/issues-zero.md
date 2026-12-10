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

## In flight

In the ledger:
`mission ledger tinkered/issues-zero --verify`.

- `core/worker-root` (#113, ADR 0196) is in
  Review. The branch is in
  `../tinkered-worker-root`, not pushed.
  The briefs are `brief-113.md` and
  `review-113.md` in the hub folder below.
- Then: the reviewer's verdict, one fix round,
  the lead's gate, a bump. #113 closes with
  the release.
- The lead's pick for the fix round: the link
  also after the hook's span has ended. The
  reviewer and the writer say the same.
  Duke decides.
- #113 waits on Duke: two picks from the
  review are on the road (leg `gh113`).
- #117 waits on Duke: one pick is on the road
  (leg `gh117`). Should a `tinker/effect`
  finding name the tests of each write set?
  Nothing for it is built.

## Next steps

1. #113: after Duke's picks, send the writer
   its one fix round, run `gate-land.sh`, land
   with a bump, close #113 with the release.
2. Remove `../tinkered-spike-113` and its
   branch when `core/worker-root` lands.
3. #117: after Duke's pick, either an ADR that
   adds to ADR 0175 point 8 and a cli card, or
   close the issue with 0.39.2.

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
- vibea2 has no Playwright browser: run the
  gate with `offload --host vibea`.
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
  bash -c "$(cat $D/gate.sh)"
```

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
