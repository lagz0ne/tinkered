# UI v1 progress

## Core type names

Duke approved the 12 names on 2026-12-12.
The Opus reviewer cleared `b6239e9e`.
Core exports the types from its main entry.
The names under `transport` still work.

With the names removed, the consumer in
`scripts/check-core-entries.mjs` failed
with 33 errors TS2883.
It passed with the names back.
The notes package on Core 0.43.0 showed the
same 33 errors.

The size check measured 24305 B gzip
without rpc and 35236 B with rpc.
Both matched main at `7aae8a50`.
The strict style check found the same
old issues in both trees.
Jev had no key.
The ticket check passed.
All 22 checks in `pnpm validate` passed
on Node 26.13.1.
[Mutation 48969450225](https://github.com/lagz0ne/tinkered/actions/runs/48969450225) passed.

An exported `rpc()` with an upload still
fails with TS4023.
See [Core feedback](../core-feedback.md).

## UI package

The notes example uses the two public entries.
The server requires the app's guard.
Making it optional broke the type test.
The trace test follows a call to the server.
A refused call stops at the guard.
The graph check failed before the trace test
and passed with it.

The Opus reviewer cleared the UI fix round.
All eight tests passed.
The strict style check passed.
A separate app used the built Core and UI.
Node loaded both UI entries.
TypeScript checked both install lines
with `skipLibCheck` off.
The package stays private until Duke approves
the first publish.

Both entries built again on main's Core.
All eight UI tests, the workspace tests,
`vp check`, prose, skills and all 22 checks
in `pnpm validate` passed.
The mutation job runs in CI.

## Notes mutation

[The first UI run](https://github.com/lagz0ne/tinkered/actions/runs/48970373243/job/150619730702)
caught 33 of 43 changes.
Even an empty RPC contract survived.
A broken import can stop test collection.
The Vitest runner reads individual test results.
The command runner checks the exit code
of the whole test command.
A new job name gives this run a fresh cache.
The score must still reach 85.

At `9b335984`, [the UI job](https://github.com/lagz0ne/tinkered/actions/runs/48971167754/job/150622194925)
caught 41 of the same 43 changes.
The score was 95.35.
The two survivors set the list label and mode
to empty strings.

## Stylesheet

The package copies one plain CSS file.
The app imports `@tinkered/ui/style.css` once.
The token list is in
[the package](../../../packages/ui/README.md).

All six browser tests failed before the export.
All six passed with it.
Vite built a plain host and a Tailwind 4 host
with current shadcn tokens.
Each passed all 15 checks of Proof 1
in both load orders with no layer.
Changing the theme after a build changed
colour, radius, font and both shadows.
A class from the app on a part stays out
under ADR 0200 decision 9.

The workspace tests run the CSS checks
against the built package.
The mutation job changes TypeScript only.
Its sandbox has no built stylesheet.
It runs all eight notes tests.
