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

## In flight

In the ledger:
`mission ledger tinkered/issues-zero --verify`.
No build is in flight. The open issues wait
for Duke's picks.

## Next steps

1. #113: the test build is in
   `../tinkered-spike-113`. Build only after
   Duke picks.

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
