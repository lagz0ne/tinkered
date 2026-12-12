# Handoff: ui-v1

Written 2026-12-09 by paseo-b47849a.
Updated 2026-12-12.
Repo: `/home/lagz0ne/dev/tinkered`.
Mission page: `docs/missions/ui-v1.md`.
Current lead: `mission status tinkered/ui-v1`.

## Goal

Ship `@tinkered/ui` with its first component.

## Done

- Research and two proofs, 2026-12-09:
  `docs/roadmap/ui-v1/`.
- Three rows dated 2026-12-09 at the top of
  `docs/roadmap/core-feedback.md`.
- The mission page has Duke's yes
  (2026-12-12 10:22 UTC).
- ADR 0200 is accepted (Duke, same time),
  with five glossary rows.
- ADR 0200 took Duke's word of 2026-12-12:
  one way for each kind of change, and no
  class from the app on a part.
- The private package has two notes entries.
  Both build against the new Core.
  The eight tests include the guard and
  the trace of a refused call.
- On Core 0.43.0 the notes build gave 33
  errors TS2883.
  The new Core entry names all 12 transport
  types that TypeScript could not name.
  The consumer test in
  `scripts/check-core-entries.mjs` failed
  without the exports and passed with them.

## In flight

- Core passed CI and mutation.
- The private notes package is on main.
  Check its CI and mutation on the road.
- The stylesheet is the current card.
  Use the worktree `../tinkered-ui-v1`.
  Check the 15 cases at the end of Proof 1.
  Check fonts and shadows too.
- An upload in an exported `rpc()` still
  gives TS4023.
  See the first example in
  `docs/roadmap/core-feedback.md`.
  The old ledger check on `core-bytes` can
  pass while the example fails.
  Confirm the answer and run the example.
  The notes and issue form need no upload.

In the ledger:

```bash
mission ledger tinkered/ui-v1 --verify
mission road tinkered/ui-v1
```

## Next steps

1. Finish the open checks in the ledger.
   Keep the UI package private.
2. Build the stylesheet.
   Use Proof 1 and ADR 0200.
   Check all 15 cases in both hosts.
3. Build the issue form and edit dialog.
   Check the cost of each key before picking
   how to store the draft.
4. Use a Core release with the new names
   before the template step.
   Duke approved one for the names.

## Waiting on the human

One ask on the road: `core-bytes`.
Duke said yes to the page, to ADR 0200 and
to the Core names on 2026-12-12 10:22 UTC.

## Traps

- Duke wants no list of options.
  Make the choice, and say why.
- Duke's test for a choice: what is easiest
  to maintain and to grow. One way only.
- The local checkout now has `vp`.
  The old offload scripts do not apply.
- Use the Node version in
  `scripts/fast-code-baseline.json` for
  `pnpm validate`.
- The main checkout is shared with other
  leads. Work in the worktree, and push with
  `git push origin HEAD:main`.
- A push to main cancels a bump's `ci` run.
  Check `gh run list` first.
- A ui component in `src/` fails
  `tinker check` with `tinker/plain`.
  It passes as a package.
- A rebase changes the branch's shas.
  Name a commit by its subject.
- The two scratch proofs are in `~/work/tmp`,
  dated 2026-12-09. `work gc` may remove them.
  The repo's PROOFS.md holds the results.

## How

Run in the worktree.
Use the local tools.

```bash
git fetch origin
git rebase origin/main
vp install
vp run -r build
vp check
vp run -r test
vp run prose
vp run skills
pnpm validate
```

Check the package alone after building Core.

```bash
node scripts/check-graph.mjs ui
cd packages/ui
vp pack
vp test
vp check
```

Check the remote before a push.
If the site browser cannot reach Bun,
use IPv6 first for the push.
The full hooks still run.

```bash
gh run list --branch main
BUN_OPTIONS=--dns-result-order=ipv6first \
git push origin HEAD:main
```

Wait for the mutation run on the push.
Keep the card in Review until the run passes.

## Start here

1. `mission road tinkered/ui-v1`.
2. `docs/roadmap/ui-v1/RESEARCH.md`, the part
   "Open, with a pick for each".
