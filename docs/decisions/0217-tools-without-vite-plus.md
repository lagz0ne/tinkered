# 0217 Tools without Vite+

Accepted by Duke on 2026-12-21
(15:10 UTC, "Yes, the full move").
Replaces: `vp` as the one CLI (CLAUDE.md,
"Toolchain: Vite+").

## The need

TypeScript 7.1 needs a newer dts plugin.
Vite+ 1.0 ships rolldown-plugin-dts 0.28.6:
it finds TypeScript Go only at "7.0".

Vite+ 1.11 brings the new plugin, and with it
a new Rolldown, oxc minifier, Vitest, oxlint
and oxfmt, all at once.

The new oxc minifier inlines Core's hot
helpers (`openRun`, `freshEntry` and more).
V8 then stops inlining others.
The bench on the box, N=61:

- opres +24%;
- create +6%;
- inline +3%;
- run +2%.

oxc has no setting to stop it.
Core built by `Bun.build` was slower too:
run +6%, op +4%, inline +16%.

## Precedent

- Vite+ is a wrapper: `vp pack` is tsdown on
  Rolldown, `vp test` is Vitest, `vp lint` is
  oxlint, `vp fmt` is oxfmt.
- Each tool ships on its own. A project pins
  each one, as with any npm dependency.
- terser has `compress.inline`; oxc does not.
  So the minifier version is the setting.

## Decision

1. Pack: tsdown 0.23.0 on Rolldown 1.2.11,
   pinned in the catalog and in `overrides`.
   This is the Rolldown inside Vite+ 1.0.
2. Types: rolldown-plugin-dts 0.30.5, the
   newest that takes Rolldown 1.2 and
   TypeScript 7.1. TypeScript is 7.1.2.
3. Each package keeps its pack options in
   `tsdown.config.ts`, as they were.
4. Type check, Node tests, format and lint
   move to Bun 1.5 (`bun check`, `bun test`,
   `bun fmt`, `bun lint`), each in its own
   step.
5. Browser tests stay on Vitest with
   Playwright: `bun test` has no browser.
6. The site page stays on Vite.
7. Rolldown moves past 1.2.11 only when the
   bench on the box says no difference.

## Proof

Step 1 (pack and TypeScript 7.1):

- Every runtime `.mjs` of all 11 packages is
  byte for byte the same as `vp pack` made.
- Core: 38,089 B gzip, same chunk hashes as
  npm 0.50.0. No bench is needed.
- `.d.mts` now come from TypeScript 7.1.2.
- Gates: `vp check`, every package's tests,
  the Core dist lane (1,940), size caps.

Step 2 (tests):

- `bun test`: core (1,696), bun (187), entry
  (59), ui (108), devtools (24), blueprint
  (119), flight-trial (148). Each package has
  a `bunfig.toml`.
- Vitest, no Vite+: cli (436, Node), react
  (179, browser), Core's dist lane (1,940).
- Imports read `vitest`, not `vite-plus/test`.
  `bun test` maps `vitest` to `bun:test`.
- Stryker keeps its runners this step; each
  dry run passes (core, cli, react, ui,
  devtools).
- The site and the examples stay on Vite+:
  they show an app's own setup, which
  `tinker check` reads (its lint stage runs
  `vp lint`).

Step 3 (format, lint, types):

- `pnpm run check` = `bun fmt --check` plus
  `bun lint --type-aware --type-check`.
- Configs move out of `vite.config.ts` into
  `.oxfmtrc.json` and `.oxlintrc.json`. The
  tinker rules still load as a JS plugin.
- Same findings as `vp check`: 96 warnings,
  0 errors. A planted type error and a
  planted blank-line break fail both.
- The repo lints in 2 s (`vp check`: about
  8 s for the format pass alone).
- `bun fmt` indents a list line that starts
  inside a code span. 38 `.md` files change;
  they show the same.
- The site keeps its own config. `vp check`
  there had always read the root config, so
  the site's stricter one never ran. With the
  root config gone it ran, and CI went red:
  4 files in another import order, and the
  one cast that `gaps.md` lists. Now
  `check:style` is the format alone, and
  `tinker check` runs the lint: it knows the
  gaps. The push hook runs both.
- Found on the way: with TypeScript 7.1,
  Intent skipped the skill examples (it reads
  the 7.0 API paths). `@typescript/typescript6`
  beside it, as Intent says, brings the check
  back. A planted type error fails it.

Step 2, finished later: its commit moved the
runners but left 260 test files on
`vite-plus/test`. A later commit moved them to
`vitest`; the gates of step 4 ran on it.

Step 4 (the rest):

- Git hooks: plain `core.hooksPath
  .githooks`, set by `pnpm install`, as
  husky does. No `vp config`.
- `pnpm pack` in place of `vp pm pack`: the
  same tarball, file for file (core).
- No `vite-plus` in the root or in core, bun,
  entry, devtools, react, ui, blueprint,
  flight-trial. The root `vite.config.ts` is
  gone.
- Stryker keeps each package's runner (Vitest
  for core, cli, react, devtools; command for
  ui; bun for bun and entry). Dry runs pass:
  core 1,695, react 178, cli 434, devtools 24.
- Gates: `pnpm run check` (96 warnings, 0
  errors), `pnpm -r run test` (14 packages),
  the Core dist lane (1,940), prose, skills.

## Cost

- One pin to watch: Rolldown 1.2.11.
- The TypeScript 7.1.2 patch is gone: with
  `typescript` and `typescript-api` on one
  version, the second `tsc` bin is harmless.
- `vp run` puts its own `tsdown` first on
  PATH. So build steps run with
  `pnpm -r run build`, not `vp run`.
- Core's `tsconfig.json` allows `.ts` import
  paths: Node loads `tsdown.config.ts` itself.
- `bun lint` lacks two oxlint rules that
  found nothing here:
  `no-meaningless-void-operator`,
  `no-unused-private-class-members`.
- Core's `bun test` preloads a plugin that maps
  `@tinkered/core` to its own source, as the
  Vitest alias did, so the backend kit runs
  one Core.
