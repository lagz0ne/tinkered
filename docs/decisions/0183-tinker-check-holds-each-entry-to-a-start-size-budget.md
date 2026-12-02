# 0183 `tinker check` holds each entry to a start-size budget

Date: 2026-11-30. Status: accepted (Duke,
2026-11-30 14:54 UTC, option A of Q3).
Decisions 5 and 6, the default, wait on Q4.
Until then they follow its option A.
Adds to: ADR 0156 (the CLI and `tinker.json`),
ADR 0181 (zod/mini), the `core/performance`
skill (a heavy library loads on first use).
Page: Tinker Perf Defaults.

## What the user said

- "We'll need to make the code generated to be
  very performant by default by using tinker
  cli".
- "Especially to the environment like browser
  and cmd. Server on the other hand may
  beneficial from rather loading".
- 14:54: "Then should optimize from a".

## Context

A skill can say "load a heavy library on first
use". A writer can still import it at the top.
Then the page grows, and no stage of the check
sees it.

The probe built each entry with the app's own
Vite config, wrote nothing, and summed the code
a first visit loads. It took about 2 s.

- Template page: 140.3 KB gzip.
- omarchy-mail page: 174.1 KB gzip.
- Hedl page: 253.6 KB gzip.
- Hedl `cmds/import.ts`: 425.1 KB minified.

## Precedent

- **size-limit.** A list of entries, each with
  a limit, such as `"10 kB"`. It builds each
  one and fails over the limit.
- **Lighthouse budgets.** A size per kind of
  file. Over the budget is a failed audit.
- **Vite's chunk size warning.** The same
  number, but only a warning, and per chunk.

Ours is simpler: one number per entry, for the
code that loads at start. A lazy chunk does not
count. So a split moves code out of the budget.

## Decision

1. `tinker.json` has a key `budgets`: an entry
   file from the app root, then its limit and
   its reason.

   ```json
   { "budgets": { "cmds/import.ts": {
     "limit": "430 KB",
     "reason": "loads typescript on use"
   } } }
   ```

2. An `.html` entry is a page. Its size is the
   gzip of the start code (level 9).
3. A `.ts` or `.tsx` entry is a cmd. Its size is
   the minified start code, with each package
   in the bundle. `node:` and `bun:` stay out.
4. Start code is the entry chunk and each chunk
   it imports at the top. A chunk that only an
   `import()` reaches does not count.
5. A default: `cmds/index.html` has a limit of
   170 KB, when the file is there and
   `budgets` does not list it.
6. A cmd counts only when `budgets` lists it.
   A server is never listed: it loads all at
   start, and that is right for a server.
7. The stage runs after the graph, before the
   tests. It builds with the app's Vite config
   and writes no file of its own.
8. Over the limit is a finding:

   ```text
   cmds/index.html:1 tinker/budget
   start 253.6 KB gzip, over 170 KB;
   most (raw): (app) 583.5 KB, react-dom ...
   ```

   It is one line. The `most` list is the 3
   biggest packages, in raw bytes before gzip.
   The app's own files are `(app)`.

9. A listed file that is not there, or a limit
   not in `"<n> KB"`, is a bad config: exit 2.
10. `--no-tests` still runs this stage. `--write`
    runs it the same way.
11. No gap allows a finding of this stage. The
    budget with its reason is the exception.

## Options considered

- **B: nothing until listed.** No app changes.
  A new app has no check until someone adds it.
- **C: every cmd file, servers skipped.** The
  check must guess which file is a server.

## Consequences

- Each check builds the page once: about 2 s.
- The app's own Vite plugins run in this build.
  The template's `clientMeta` writes
  `dist/client-meta.json` again.
- Hedl's page is over 170 KB. Hedl lists its
  page with its own limit and reason, then
  lowers it as it splits.
- The build runs in the runtime that runs the
  check: Node for `tinker check`
  (ADR 0190 decision 7).
