# 0190 `tinker check` reads types through TypeScript 7

Date: 2026-12-01. Status: accepted.
Plan accepted (Duke, 2026-12-01 22:13 UTC,
"Agreed": types stage first, then the graph on
the TS 7 API, then `--changed`).
Decision 1: Q1 option B (Duke, 2026-12-01
22:22 UTC, "B. Named in tinker.json").
Decision 7: Q2 option B (Duke, 2026-12-01
23:31 UTC, "B. Apps drop --bun").
Adds to: ADR 0156 (the CLI runs the app's own
tools), ADR 0161 (the graph file).
Page: Speed up tinker check.

## What the user said

- "Are we able to do partial change like vp
  does for testing ... Or write the cli in
  rust to speed up" (21:53).
- "Research further, how about bun toolset or
  oxc family toolset" (22:01).
- "Agreed" (22:13).
- Q1, how the check picks `tsrs`: "B. Named
  in tinker.json" (22:22).
- Q2, the API under Bun: "Check B" (23:25),
  then "B. Apps drop --bun" (23:31).

## Context

Measured on Hedl f966421 (404 app files, 683
ops), on a 4-core box:

- `tsc` 7 (Go): 4.7 s.
- `tsrs` (Rust port of `tsc` 7): 1.1 s.
- `tinker graph`: 13.6 s.
- Of that: 3.4 s to build the TS 5.9
  program, 8.8 s in checker calls, 0.2 s in
  our own code.

The graph calls the checker about 107,000
times. Two places make 80,000 of them:

- `graph.ts` `use` (49,535
  `getSymbolAtLocation`).
- `core-code.ts` `coreName` (30,110).

The TS 7 sync API runs the checker in a native
process. One call is one round trip, about
55 µs. On Hedl's 141,151 names (app files, no
tests), cold:

- One by one: 11.6 s (TS 7), 9.0 s (`tsrs`).
- One batch per file: 4.2 s (TS 7), 2.6 s
  (`tsrs`).
- Open the project: 0.9 s (TS 7), 0.3 s
  (`tsrs`).

So a straight port, call for call, saves
little. The batch saves the round trips; the
rest is the checker's own work.

A Rust rewrite of the CLI gains nothing: our
own code is 0.2 s of the 13.6 s.

## Precedent

- **Vite and Sass.** Vite uses
  `sass-embedded` when the app has it
  installed, else `sass`. We did not take
  this: a choice the app can read beats one
  it must guess from its installs (Q1).
- **VS Code `typescript.tsdk`.** The project
  names the TypeScript it runs. Ours names
  the tool in `tinker.json`.
- **TS 7 API batching.** Each checker method
  takes one node or an array of nodes. The
  array form is one round trip. The same
  rule as a database: one query for N rows,
  not N queries (the N+1 problem).
- **`vitest --changed`.** A fast partial run
  for the writer; CI keeps the full run.

## Decision

1. `tinker.json` key `types` names the types
   tool: `"tsc"` (the default) or `"tsrs"`.
   Since ADR 0241 there is `"bun"` too, and it
   is the default.
   The stage runs that tool from the app's
   `node_modules/.bin`, with the same flags,
   and reads the same line format.

   ```json
   { "types": "tsrs" }
   ```

   A missing tool is `MissingTool`. Any other
   value is a config finding.

2. The CLI reads the app through the TS 7 sync
   API, not the TS 5.9 JS API. Its dependency
   `typescript-api` becomes
   `npm:typescript@7.1.0-beta`, the version
   whose API paths `tsrs` copies.
3. Before the walk, the CLI asks the checker
   for the symbol of each name in each app
   file, one batch per file. The walk reads
   them from a map. Any other call stays one
   by one. Since 2026-12-23 three more batches
   go first: what each import stands for, what
   each `{ name }` stands for, and the type of
   each value in the `run` of an operation.
   Questions that lead to a next question go in
   rounds, one round trip for all operations
   (ADR 0219).
4. `tinker.graph` stays the same, byte for
   byte, on every app and fixture.
5. `"types": "tsrs"` names the engine for all
   three type users, each by its own switch:
   - types stage: the `tsrs` bin;
   - lint: `OXLINT_TSGOLINT_PATH` set to the
     app's `tsrs-lint` (oxlint's own knob for
     its type-aware backend);
   - graph: `tsrs/sync` in place of TS 7,
     from the app's own `node_modules`, as the
     types stage finds its bin (`NODE_PATH` is
     not read).
     It lands only once each app gives the same
     graph and the same findings with it.
     Hedl lint, probe: 8.5 s with tsgolint,
     2.5 s with `tsrs-lint`; 593 findings on
     both, plus 2 warnings, 0 errors on both.
     Proof (cli/tsrs-engine): `tinker.graph` is
     byte-equal on 6 apps (site, welcome, Hedl,
     omarchy-mail, tinker-app, acountee). Hedl's
     full check: 43.9 s to 23.6 s, median
     (`benchctl ab`: b is faster).
6. `tinker check --changed` is parked (Duke,
   2026-12-02 03:52 UTC: "if we are able to do
   that quickly then technically we don't even
   need that ... choose the obvious way,
   similar to other toolings, don't
   reinvent"). It restarts only if the full
   check is still slow after decision 5. Its
   shape then: the tools' own partial modes
   (lint on changed files, as lint-staged).

7. The CLI runs on Node, never on Bun. The TS 7
   sync API reads `stdout._handle.fd`, which
   Bun lacks; `new API()` throws there, for
   TS 7 and `tsrs`. Under Bun the CLI stops at
   once and says to run `tinker check`
   without `--bun`. An app's script is:

   ```json
   "check:plain": "tinker check"
   ```

   The tests stage still runs the app's own
   test command, so tests stay on Bun.
   Proof (CLI 0.36.0): on Hedl, omarchy-mail,
   tinker-app and acountee, Node prints the
   same output as Bun, byte for byte, exit 0.
   The 4 apps moved on 2026-12-01.

8. `tsc`, the lint and the graph run at the same
   time, when they fit in the memory (amended by
   [0233](0233-a-check-takes-only-the-memory-there-is.md))
   (Duke, 2026-12-23: "it can go way faster
   than this. Use more advanced techniques").
   - Each tool has its own thread, which waits
     for it. The main thread reads the graph.
   - The report keeps its order: types, rules,
     graph. A graph is thrown away when a tool
     has a finding.
   - Nothing starts when a tool is missing, or
     when `tinker.json` is not right.
   - The graph now also reads code that does not
     compile. 53 runs with 6 random cuts each,
     on two apps, gave no error.
   - The lint and `vp lint --print-config` stay one
     after another. `vp` writes a file in
     `node_modules/.vite-temp` for a moment. In a
     `node_modules` that is a link, the other one
     read it as a file of the app: 2 of 24 test
     runs failed, and 0 of 54 since.
   - Time before the tests, middle of 3 rounds,
     turn by turn, 4 cores. First the CLI on
     main with graph format 4, then this one with
     format 5 (ADR 0219):
     - acountee: 13.2 s, then 9.4 s;
     - omarchy-mail: 15.0 s, then 10.5 s;
     - Hedl: 22.8 s, then 18.6 s.
   - With `incremental` in the app's tsconfig,
     after an edit of one file: 7.9, 9.9 and
     17.4 s. With no edit: 7.2, 7.6 and 15.4 s.
     The CLI does not set it: it is the app's own
     config.
   - With `"types": "tsrs"`: 5.1, 6.2 and 12.9 s.
     The graph is then the longest part.
   - Since ADR 0224 the graph keeps what it read.
     After an edit the lint is the longest part.
   - Tried, with no gain: one program for `tsc`
     and the graph (TypeScript shares no answer
     between them), and a start of the tools
     before Tinker's own rules.

## Consequences

- Hedl's types stage: 4.7 s to 1.1 s with
  `tsrs`.
- Hedl's graph: 13.6 s to about 6.5 s on TS 7,
  about 4 s on `tsrs` (estimate from the
  probe; the card proves it).
- The CLI starts a native process per run. It
  must close it, also on a failure.
- TS 7's AST is not the TS 5.9 AST. Kind
  numbers differ (`Identifier` is 79). The
  port reads kinds by name, never by number.
- An app on TS 5.9 still works: the CLI owns
  its own TS 7 copy, as it owns 5.9 today.
