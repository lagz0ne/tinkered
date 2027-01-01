# 0241 `tinker check` checks types with `bun check`

Decided by Duke on 2027-01-01 (01:07 UTC, "Default
bun better", to the offer of a setting `"types":
"bun"`).
Changes: ADR 0190 decision 1. The default was `tsc`.

## The need

Duke, 01:02 UTC: "Use bun check for types instead of
tsc, make use we use bun 1.5". An app can do that in
its own scripts. But `tinker check` started `tsc` in
each run, with no way to change that.

## The facts

Bun 1.5 has a type checker, `bun check`:

- It prints the same lines as `tsc --pretty false`.
- On Core, React, the CLI, the site, the welcome
  example and one app of 66 files it gave the same
  answer, in about half the time. Core: 0.28 s, and
  0.54 s with `tsc`.
- It follows `references`. `tsc --noEmit` checks no
  file there.
- It runs content mappers with the same flag.
- With `incremental`, it keeps its own file beside
  the one of `tsc`.

## The decision

1. `types` in `tinker.json` is `"bun"` (the default),
   `"tsc"` or `"tsrs"`.
2. The types stage runs `bun check` with the Bun in
   the app's `node_modules/.bin`, else the one on the
   `PATH`. `ran:` says `bun check`.
3. It needs Bun 1.5. With an older Bun, or none, the
   check stops with exit 2. It says which Bun it
   found, and both ways out: `bun upgrade`, or
   `"types": "tsc"`.
4. It passes `--no-script`. Without it, Bun runs the
   app's own `check` script, and that one often runs
   `tinker check`.
5. The graph still reads types through the TypeScript
   7 API, and the lint through its own tool. `bun
   check` has no API for them.

## Not taken

- **Go back to `tsc` when there is no Bun 1.5.** Then
  the same code is checked by one tool here and by
  another there, and nobody chose it. ADR 0190 said no
  to such a guess (Q1: "Named in tinker.json").
- **Leave `tsc` as the default.** Tinker's apps run on
  Bun, and then each of them needs the setting.
