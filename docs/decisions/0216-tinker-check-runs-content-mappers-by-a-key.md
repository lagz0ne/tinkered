# 0216 `tinker check` runs content mappers by a key

Accepted by Duke on 2026-12-20.
The goal: Reylo replaces Drizzle in the
template (Duke, 2026-12-20 15:40 UTC,
option B).
The switch: a key in `tinker.json` (Duke,
2026-12-20 16:33 UTC, option 1).
Adds to: ADR 0190 (types through TS 7).

## The need

Reylo types a `.sql` file from the live
database. It is a TypeScript 7.1 content
mapper: a program that `tsc` starts and asks
for the types of a file.

TypeScript runs no mapper unless it is told:

- `tsc` takes `--runExternalCode`.
- The TS 7 API takes `runExternalCode: true`.
- `bun check` (Bun 1.5) takes the same flag.

`tinker check` passed neither. So an app with
a mapper fails the types stage with TS18068.
Hedl left Reylo for this reason on 2026-11-16.

The graph had a second, silent gap: the CLI
read types through TS 7.1.0-beta. That copy
types a mapped import as `any`, with or
without the option. So an op that answers a
`.sql` row had the wrong exits.

## Precedent

- `tsc --runExternalCode`: consent is a flag,
  apart from `tsconfig.json`, on purpose. A
  mapper is a program the app installs.
- `bun check --runExternalCode`: the same.
- VS Code: workspace trust, then a mapper
  permission.
- Next.js `withReylo`: turns it on by itself.
  We do not take this one (no implicit
  behavior).

## Options we weighed

1. A key in `tinker.json`. Picked.
2. On when `tsconfig.json` lists
   `contentMappers`. No new key, but the
   check would guess the app's consent.
3. Always on. Least code. Runs any mapper
   with no consent step.

## Decision

1. `tinker.json` takes `runExternalCode`,
   `true` or `false`. Absent is `false`. Any
   other value stops the run (`BadConfig`).
2. With `true`, the types stage passes
   `--runExternalCode` to the engine. That is
   `tsc`, or `tsrs` (ADR 0190); both take it.
3. With `true`, the graph opens the TS 7 API
   with `runExternalCode: true`.
4. The CLI's TS API copy moves from
   `7.1.0-beta` to `7.1.2`, the first that
   maps a file through the API. `tsrs` moves
   to `7.1.0` with it: the CLI reads `tsrs`
   nodes with its own kinds, so the two move
   together.
   An app's `tsrs` must be a release of the
   CLI's line (`7.1.x`). A beta, an rc or
   another line numbers its kinds otherwise:
   225 of 386 kinds differ from the beta. The
   graph then finds no operation and exits 0.
   So `tinker graph` and `check` stop with
   exit 2 and name the upgrade.
5. Lint does not change. The template's
   type-aware lint passed with `.sql` imports.

## Proof

`packages/cli/tests/content-mapper.test.ts`,
a mapper of 30 lines in a fixture app:

- No key: TS18068 on `tsconfig.json`.
- `true`: the mapped type refuses a wrong use
  (TS2322). Red without decision 2.
- `true`: the graph line is
  `pick exits{gone,moved}`; `false` gives
  `exits{value}`. Red without decision 3.
- `"yes"`: exit 2, the reason.

In a scratch copy of the template (Reylo
0.12.0, Bun 1.5.0, TS 7.1.2), with the key:
`tinker check: OK`, and the graph reads
`notes.vote exits{gone,voted}`.
