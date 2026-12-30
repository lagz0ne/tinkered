# 0241 `tinker build` is gone

Decided on 2026-12-30, in draft #182.
Supersedes: ADR 0236 and ADR 0218.
Changes: ADR 0220 (`tinker dev` stays; the build
and its check go).

## The need

`tinker build` made the page, then one server
binary with the shortcuts the graph proves
(ADR 0220). It kept a second build and a second
call path to maintain. No app showed a measured
gain that pays for them. The standard tools stay:
`vp build` makes the page, and `Bun.build` makes
the server.

Its price, in the CLI alone:

- 542 lines of code in four files: the build, the
  bundler, the linked file and the Bun plugin.
- About 1,250 lines of tests, some of which build
  real binaries.
- Two lanes of planted faults in CI.
- A `kept` stage in each `tinker check` of an app
  with `build` in `tinker.json`.

## Precedent

- **ADR 0239 and ADR 0240**: "if we can't prove the
  value, we'd rather clean our mess up".

## The decision

1. The command `tinker build`, its help and the
   CLI's `bundle` entry are gone.
2. `tinker build` now gets the unknown-command
   answer, with what to run in its place.
3. `tinker check` has no `kept` stage. The type
   `Kept` of `@tinkered/cli/test` is gone.
4. `build.server` and `build.page` stay:
   `tinker dev` and the Vite plugin read them.
5. `build.plugins` and `build.aot` stop each
   command, with the fix. We do not ignore them:
   an app would lose its plugins or its machine
   code with no word.
6. The graph keeps its lines, its kept facts
   (ADR 0224) and its Bun pipes.
7. Core's `@tinkered/core/linked` goes. So do the
   shortcut path of the Bun servers and the empty
   `pages` const of `@tinkered/bun/pages`.
   `pagesOf` and `serve({ pages })` stay.
8. 0.62.0 is the last version with the command.

## How an app builds now

- The page: `vp build`. The Vite plugin
  `tinker()` writes `dist/client`.
- The server: `Bun.build` in a script of the app.
  The old `plugins` and `aot` go there.
- The page in the server: `pagesOf` of the
  page's files, passed to `serve({ pages })`.
- Each call runs its full path. The app drops its
  `shortcuts(...)` capsule.

## Not taken

- **Keep the command, with no shortcuts.** It would
  only call `vp build` and `Bun.build`, and stay
  ours to test.
- **Ignore the old keys, as ADR 0240 did.** That
  key did nothing. These change the binary.

## What would bring it back

An app that ships the binary it makes, with a
measured gain from the shortcuts. The code is in
the tag `v0.62.0`.
