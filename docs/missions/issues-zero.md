# m: issues-zero

Lead: `mission status tinkered/issues-zero`.
Agreed by Duke, 2026-12-08: "continuously tackle
github issues for the repo, goal, keep those 0".
State: standing. It has no end.

## Goal

The open issue list of `lagz0ne/tinkered` is empty.
Each issue closes with proof, or with a reason
that Duke gave.

## Kept true

- **D1.** `gh issue list --state open` shows 0.
  A new issue joins the road at the next sweep.
- **D2.** Each closed issue has a plain comment:
  the release that holds the fix and the test
  that proves it, or the reason.
- **D3.** A fix follows the repo's rules: a card
  on `TODO.md`, a red test first, the gate, the
  writer and the reviewer for Core.
- **D4.** A fix counts as out when npm shows a
  version that holds its commit.

## Order and triage

[docs/issue-triage.md](../issue-triage.md) rules.

1. Run the repro on main.
2. Class: exists, misuse, bug, or gap.
3. Least change first.

## What the lead does with no ask

- Close an issue of class exists or misuse, with
  the code that answers it.
- Fix a bug that has one plain fix.
- Build what an accepted ADR already decided.
- Land a version bump when a fix on main waits
  for a release (ADR 0114).

## What waits for Duke

- A gap: each option with code, bytes and who
  else it touches. One question for each issue.
- A change to an accepted ADR.
- A new public name, a new package.
- To close a discussion or a parked decision.

## Sweep

A Paseo heartbeat wakes the lead.

1. `gh issue list --state open`: a new issue
   gets a leg and goes through triage.
2. `mission ledger tinkered/issues-zero --verify`:
   a stream whose check now passes is closed.
3. A fix on main with no release: bump.
4. A comment on an open issue since the last
   sweep: answer it or act on it.

## This box

- vibea has no `vp`, `pnpm` or `node_modules`
  for this repo. Run each build, check and test
  through `offload`. The scripts are named in
  the handoff file.
- `ci` on main cancels its older run. Do not
  push to main while a bump waits for its
  release.
