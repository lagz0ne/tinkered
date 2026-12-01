# Brief: core/capsule-govern (ADR 0187 draft)

The fixed part: `docs/roadmap/contributor-brief.md`.
Read it first. This file is the target.

## Goal

A capsule's run and write hooks see only
what the capsule governs. Every event has
`target`. `isEventFor(event, unit)` narrows it.
Labels are required, and a repeat gets an
index. A capsule's start and close are spans.

The design: `adr-draft.md` (this folder). Duke
decided every point in it. Do not change the
design. If the code shows a point is wrong,
stop and report it.

## Start

```bash
cd /home/paseo/next/tinkered
git fetch origin
git worktree add ../tinkered-capsule-govern \
  -b core/capsule-govern origin/main
cd ../tinkered-capsule-govern
vp install
git checkout -- pnpm-workspace.yaml
git apply --3way \
  docs/roadmap/capsule-govern/scratch.patch
vp run -r build
```

- `scratch.patch` is a proven scratch on main
  30fc2df2: Core 1,530 tests green, bun 155.
- It is not to the coding convention (it has
  `SCRATCH` docs, casts). Bring it to the
  convention. Keep its behavior.
- Delete `docs/roadmap/capsule-govern/` before
  the last commit. The ADR goes to
  `docs/decisions/<next free number>-a-capsule-names-what-it-governs.md`
  (fetch main first; 0184 and 0186 are taken
  by drafts on other branches: take the next
  free number after the highest on main and
  on those drafts, today 0187).

## Card (add to TODO.md, Doing, first commit)

- **core/capsule-govern** — ADR 0187.
  Owner: Claude lead (thread "Promote
  performance best practices in Tinker");
  Opus writer.
  Verify: gate EXIT 0; `pnpm validate`;
  queued bench verdict vs main.

## Scope (one ticket, four packages)

- `core`: all of the ADR's decisions 1 to 6.
- `devtools`: `governance: true`. Skip a
  repeated `closed` in its state list (its 1
  red test). Show the innermost failed start
  as the cause.
- `cli`: only `packages/cli/src/test.ts`
  (`tinker.exits` gets `governance: true`) and
  test fixtures a refused hook breaks. Do NOT
  touch `packages/cli/src/graph.ts`: the
  capsule graph line (decision 7) is a later
  ticket, after graph format 4 lands.
- `bun`: `ws.server` gets
  `govern: { serve, serveStream }`.
- Keep `event.op`, `event.cell` and
  `event.is(op)` in this ticket. Their removal
  and the codemod is the next ticket.

## Owed items (do them here)

1. Mark `replaced` from the run's end (today it
   is marked from the hook's return).
2. Build each op's hook list at install, not per
   run, if the bench shows a gain. Else say so.
3. The hook's label: read it once at install,
   not by a root walk on each run and write.
4. Refuse a plain tag (not a marker) in
   `govern`, in the type.
5. A type test for a generic factory, shaped
   like remoteData (`govern: cells`, cells
   generic).
6. On a `governance: true` event, `next()`
   stays `unknown` after `isEventFor`. Fix it
   if you can without a cast. Else document it
   in the skill.

## Docs

- `docs/glossary.md`: govern, governance,
  `isEventFor`, target.
- The Core capsule skill: `govern`,
  `governance: true`, `isEventFor`, labels.
  Then `vp run skills`.
- Core README: the promises your tests name.
- `CHANGELOG.md`: lines under
  `## Unreleased`. Do NOT bump the version.
  One release (0.37.0) will hold this and the
  erosion facts work.

## Proof in the report

- The gate chain, `EXIT 0`, for core, devtools,
  cli, bun, react and the site.
- `pnpm validate`. Core's size cap: give the
  bytes. If it needs more room, stop and give
  the exact number (Duke picks).
- `N=61 bench/queued.sh` vs a main worktree:
  the verdict for each scenario.
- `scripts/ticket.sh` for core.
- Jev labels.

## Not in scope

- The graph capsule line (cli `graph.ts`).
- Removing `event.op`, `event.cell`,
  `event.is`.
- Hedl, tinker-app, acountee, omarchy-mail.
- Any version bump.
