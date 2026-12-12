# Handoff: ui-v1

Written 2026-12-09 by paseo-b47849a.
Repo: `/home/rocky/dev/tinkered`.
Mission page: `docs/missions/ui-v1.md`.
Leads so far: paseo-b47849a.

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
- `packages/ui` holds the `notes` probe, on
  the branch `ui/v1` only.
  Its two-sided test passes, and `vp check`
  in the package is clean.
- The type build fails on each release
  tried, last 0.43.0: 33 errors TS2883.
  A probe shows that one line of type
  exports in Core gives 0 errors, and Core's
  size stays the same.

## In flight

In the ledger:

```bash
mission ledger tinkered/ui-v1 --verify
mission road tinkered/ui-v1
```

## Next steps

1. The Core card `core/rpc-type-names`
   (Duke's yes, 2026-12-12). It has a writer
   and a reviewer, as any Core card.
2. `packages/ui` lands once Core has the
   names: its build, then the full gate.
3. The stylesheet, then the first component.

## Waiting on the human

See the `ask` legs on the road.

## Traps

- Duke wants no list of options.
  Make the choice, and say why.
- Duke's test for a choice: what is easiest
  to maintain and to grow. One way only.
- vibea has no toolchain for this repo.
  Each gate runs through `offload`.
- The offload copy has no `.git`.
- vibea2 has no browser for Playwright.
  Use `offload --host vibea`.
- The main checkout is shared with other
  leads. Work in the worktree, and push with
  `git push origin HEAD:main`.
- `packages/ui` cannot land before the Core
  card: its build fails the root build.
- A push to main cancels a bump's `ci` run.
  Check `gh run list` first.
- A ui component in `src/` fails
  `tinker check` with `tinker/plain`.
  It passes as a package.
- A package cannot build types for an
  exported `rpc()`: 33 errors TS2883.
  See core-feedback.
- Another lead may take the next ADR number
  first. Main took 0197, 0198 and 0199, so
  ours moved to 0200. Check at each rebase.
- A rebase changes the branch's shas.
  Name a commit by its subject.
- The two scratch proofs are in `~/work/tmp`,
  dated 2026-12-09. `work gc` may remove them.
  The repo's PROOFS.md holds the results.

## How

- A gate, from the worktree:
  `~/work/tmp/2026-12-08-tinkered-issues/gate.sh`.
- A command with the toolchain:
  `with-tools.sh` in that folder.
- Format a file: `fmt.sh` in that folder.
- The package's test and check:
  `~/work/tmp/2026-12-09-tinkered-ui-v1/ui-test.sh`,
  run as `with-tools.sh` is.
  `ui-rebase.sh` there also runs the build.
- Prose: `node scripts/prose-lint.mjs <files>`.

## Start here

1. `mission road tinkered/ui-v1`.
2. `docs/roadmap/ui-v1/RESEARCH.md`, the part
   "Open, with a pick for each".
