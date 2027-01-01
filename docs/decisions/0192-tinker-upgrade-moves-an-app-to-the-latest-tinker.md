# 0192 tinker upgrade moves an app to the latest Tinker

Date: 2026-12-02. Status: accepted (Duke:
Q1 option B at 04:43 UTC, Q2 option A at
05:17 UTC).
Builds on: ADR 0156 (the tinker CLI), ADR 0187
(the `event.target` codemod).

## What the user said

Duke, 2026-12-02 04:34 UTC: "the tinker cli
must be version aware, maybe easier to
encourage update to latest".

## Context

- The six `@tinkered/*` packages move to one
  version together. The skills ship inside
  them, so an app on an old version reads old
  rules.
- The CLI does not know its own version. It
  never says that a newer one is out.
- 0.37.0 removes `event.op`, `event.cell` and
  `event.is` (ADR 0187). An app needs a
  codemod to move to `event.target` and
  `isEventFor`.
- The main reader of `tinker check` is an
  agent. Its shell is never a terminal.

## Precedent

- **update-notifier** (npm, pnpm, many CLIs).
  It reads the `latest` dist-tag at most once a
  day, in the background, and caches it. The
  next run shows the notice. It is off in CI
  and with `NO_UPDATE_NOTIFIER`.
- **`nx migrate`, `ng update`.** One command
  moves the versions and runs the migrations
  of each version it skips. The new package
  holds the migrations. `ng update` takes
  `--from` for a move done by hand.
- **`ng update`** refuses a git tree with
  changes, so the diff is only the upgrade.

Where ours differs: update-notifier hides the
notice when the output is not a terminal. Ours
shows it there too, because the agent must see
it.

## Decision

1. **A notice, and `tinker upgrade`** (Q1 B).
   Not a version-skew finding (Q1 C): the
   upgrade sets each package to one version.

2. **The notice.**
   - Each command reads the cache
     `~/.cache/tinker/latest.json`
     (`$XDG_CACHE_HOME` first).
   - A cache older than one day starts a fetch
     of `registry.npmjs.org/@tinkered/cli/latest`.
     The run never waits for it. A fetch done
     before the run ends writes the cache.
   - When the cached version is newer, the
     output gets two lines above the last
     block:

     ```text
     tinker 0.38.0 is out; this is 0.37.0.
     Run: tinker upgrade (notes: <release url>)
     ```

   - Off when `CI` or `NO_UPDATE_NOTIFIER` is
     set, and in `--json` output.
   - A failed fetch prints nothing.

3. **`tinker upgrade`: one command** (Q2 A,
   as `ng update`; not B, two runs as
   `nx migrate`).
   - It refuses a git tree with changes
     (exit 2), as `ng update` does.
   - `from` is the CLI's own version. `to` is
     npm `latest`, fetched now. Offline, it
     exits 2.
   - It writes `to` into each `@tinkered/*`
     key of `package.json`, and keeps the
     range prefix (`^`, `~`, none).
   - It finds the package manager by its
     lockfile (`bun.lock`, `bun.lockb`,
     `pnpm-lock.yaml`, `yarn.lock`,
     `package-lock.json`), as
     package-manager-detector does. None, or
     two: exit 2, and it names them.
   - It runs that tool's install, then starts
     the new CLI as
     `tinker upgrade --from <from>`.

4. **`tinker upgrade --from <version>`** runs
   each codemod past `<version>`, up to the
   CLI's own version, in version order.
   - A codemod changes only TypeScript files of
     the app's `tsconfig.json`.
   - A codemod run twice changes nothing.
   - It prints each codemod and its file count,
     then the next step:
     `tinker check --write`, read the diff.
   - It never commits.

5. **The first codemod: `0.37.0 event-target`.**
   - `event.op`, `event.cell` → `event.target`.
   - `event.is(x)` → `isEventFor(event, x)`,
     and the import from `@tinkered/core`.
   - Only where the checker says the value is a
     run or write event.
   - The graph reads `isEventFor` for `wraps{}`,
     as it reads `event.is` today.
   - 0.37.0 removes the three members. An app
     on 0.36 has no `upgrade` yet, so the
     release note says, once:
     `bun update --latest '@tinkered/*'`, then
     `tinker upgrade --from 0.36.12`.

## Consequences

- The CLI gets one command, `upgrade`, and one
  flag, `--from`.
- Each command may make one fetch a day.
- A codemod is code we keep in the CLI. Each
  has tests: before, after, and run twice.
- The README's CLI part and `docs/upgrade.md`
  name `tinker upgrade`. The site home shows
  the README.

## As built (cli/event-target, cli/upgrade)

- The dirty-tree refusal skips `package.json`
  and the five lockfiles, in any folder under
  the root. A move by hand (`bun update`) and
  the install of `tinker upgrade` both change
  them before `--from` runs.
- `--from` refuses a dirty tree too. A file
  git does not track counts. A root in no repo
  is not refused. The line names each path from
  the repo's top.
- The codemod checks the type of `x` in
  `x.op`, not the member: `x` has Core's
  `target` and a `kind` of `"run"` or
  `"write"`. After 0.37.0 removes the members,
  they have no symbol to check.
- A destructure (`const { op } = event`), an
  `is` not called, and `x?.is(y)` are left to
  the writer. Each prints
  `<file>:<line> event-target: rewrite by hand`,
  and the codemod line counts them.
- With no codemod to run, it prints
  `no codemod is past <version>`, then the next
  step.
- `main` takes what a run knows of its process:
  the CLI's version, the env, the registry and
  now. So a test runs the 0.37.0 codemod on a
  0.36.12 CLI, with a fake registry.
- The graph reads `isEventFor(event, x)` for
  `wraps{}`. A cell or a marker adds nothing. A
  unit the graph cannot name gives `?`, of any
  kind.
- Only `check`, `graph` and `pins` carry the
  notice: their output ends in a summary.
  `skill` prints a document, and `upgrade`
  reads npm itself.
- The last block starts after the last blank
  line. An output with no blank line gets the
  notice at its top.
- The fetch runs on a worker thread. The
  command's work is synchronous, so a fetch on
  the main thread could not finish before the
  end. At the end the worker is let go: a fetch
  not done is dropped.
- `checkedAt` is ms since the epoch. A bad
  cache counts as none, so it starts a fetch.
- `tinker upgrade` reads npm's latest in a
  child `node`, as the command is synchronous.
  It starts the new CLI with the `node` on
  `PATH`.
- A latest version equal to or older than the
  CLI's own is `up to date`.
- `package.json` is written back with its own
  indent, as `JSON.stringify` lays it out. A
  key that pins no plain version
  (`workspace:*`, a tag) stays as it is.
- `bun.lock` and `bun.lockb` together name one
  manager. Two managers are exit `2`.
- The install's own output shows only when it
  fails.
- The notice's age check reads the clock in
  one place, `systemNow` in `main.ts`, tagged
  `@ambientSource`. The CLI has no scope, so no
  `ctx.clock`. `scripts/check-ambient.mjs` names
  it beside Core's `systemClock`.
- `--from` on a root with no `tsconfig.json` is
  exit `2`: a codemod reads the app's files
  through it, so a wrong root must not read as
  done.
- An event that may be undefined or null
  (`e?.op`, `e?.is(o)`) is left to the writer,
  by its place.
- A failed read of npm's latest names its
  cause: no connection (with its code), the
  HTTP status, no answer in 10 s, or no
  version in the answer.
- After the install, it reads the version of
  `node_modules/@tinkered/cli`. Not the new
  one is exit `2`: a key that pins no version
  (`latest`, `>=0.36.0`) kept the old CLI. The
  line names those keys. So an app that did
  not move never reads as done.
- A `package.json` that is no JSON is exit
  `2`. A leading byte-order mark is dropped,
  as npm does.
- The lockfile is the nearest one: at the
  root, or in a folder above it, up to the
  repo's top (the folder with `.git`). A
  workspace of Bun or pnpm keeps it there.
  The install runs in that folder. The new
  CLI is read from `node_modules` as Node
  finds it from the root. A root in no repo
  reads its own folder only: a lockfile above
  it may be another project's. Up to 0.64.0
  the lockfile was read at the root only
  (`cli/upgrade-in-monorepo`).
- The notice's worker is a module, loaded from
  a `data:` URL: its top-level `await` holds
  the one `try`.
- `Main.Result.fetch` is the notice's fetch,
  so `latest` names only a version.
