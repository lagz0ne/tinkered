# 0199 `tinker check` says which packages can be lazy

Date: 2026-12-11. Status: accepted (Duke,
2026-12-11 08:05 UTC, option A). Decision 10:
Duke, 2026-12-11 13:08 UTC.
Changes: rule 7 of ADR 0107 (a unit body names
no outside import).
Adds to: ADR 0183 (the start budget), ADR 0198
(a lazy module names what it takes).

## What the user said

Duke, 2026-12-11 07:57 UTC: "the problem is the
intention, optimization driven. The goal is not
everything to be dynamic import, but rather be
able to tell what should go into the lazy and
what's not".

## Context

ADR 0107 sent every outside library a unit body
uses through a lazy module. A lazy module costs
a request, a file of its own, and an async body
(ADR 0044). That pays for a heavy library one
action needs. It does not pay for a small
helper.

A package should be lazy when three things
hold:

- It is big enough. A split costs a request and
  about 0.5 KB gzip (ADR 0166).
- It can move. Its names are used only in unit
  bodies. A name used at top level runs at
  import, so the package stays. So does a
  package that another package in the start
  code imports.
- The first screen does not need it.

The first two can be read from the code. The
budget stage (ADR 0183) already sizes each
package in the start code. It prints the top 3,
and only over the limit.

The site on main `9d5463d8`: 165.5 KB gzip of
170 KB. By raw bytes: `react-dom` 524.4 KB,
`(app)` 273.6 KB, `@tanstack/router-core`
112.1 KB, `zod` 52.4 KB, 7 more. Nobody can
tell from that list what could move.

The precedent:

- Bundle analyzers give the size of each
  package (`rollup-plugin-visualizer`,
  `size-limit --why`).
- esbuild's `--analyze=verbose` says why a file
  is in the bundle.
- Lighthouse's "Reduce unused JavaScript" lists
  code that did not run on load.

Ours is simpler: the graph knows which code is
a unit body, so the report can say where a
package is used.

## Decision

1. After the budget stage, `tinker check`
   prints one block for each entry it sized.
   These are facts. They give no finding and do
   not change the exit status.
2. The block has this form:

   ```text
   start cmds/index.html 165.5 KB gzip of 170 KB
     react-dom 524.4 KB, top level: stays
     (app) 273.6 KB
     zod 52.4 KB, top level in 14 files: stays
     marked 38.0 KB, in notes.preview: can be lazy
     5 more under 4 KB: 12.1 KB
   lazy cmds/index.html
     esbuild-wasm 4012.0 KB, by play.esbuild
     tiny 0.3 KB, by x.tiny: small
     zod 1.2 KB, by bugs.schemas: also at start
   ```

3. A `start` line is a package in the start
   code, biggest first: its name, its raw bytes
   as ADR 0183 counts them, where the app uses
   it, and a word.
4. Where is read by syntax, from the files the
   rules read. Only an import of a value
   counts.
   - `top level`: a file uses a name of the
     package outside any function, or imports
     it for its effect. Then `in <n> files`,
     when more than one.
   - `in components`: every use is inside a
     function, and one is not in a unit body.
   - `in <labels>`: every use is in a unit
     body. Up to 3 unit labels, then
     `<n> more`.
   - `with another package`: no file of the app
     imports it.
   - `in <labels>, with another package`: every
     use is in a unit body, and another package
     in the start code imports it too. Moving
     the app's import would move no bytes.
5. The word is `can be lazy` for `in <labels>`
   alone, and `stays` for the other four.
   `(app)` has no where and no word.
6. A package under 4 KB raw has no line of its
   own. One line sums them. Under 4 KB a split
   gains about 1 KB gzip or less.
7. A `lazy` line is a package in a chunk that
   only an `import()` reaches: its name, its raw
   bytes, and `by` the label of its lazy module.
   For another `import()` in the app,
   `by <file>:<line>`. For an `import()` inside
   a package, `by <package>`.
   - `small`: under 4 KB raw.
   - `also at start`: the package is in the
     start code too, so the split moves less
     than its line says.
8. Rule 7 of ADR 0107 is no longer a must. A
   unit body may name a static import of an
   outside module. The `can be lazy` line is
   where that use shows. Rules 8 to 10 stay
   (`tinker/module`, ADR 0198).
9. The limit, the `tinker/budget` finding and
   the `ran:` line do not change. No new
   config, no new flag.
10. The check measures no first load in a
    browser. One measure of the site's home
    page showed why. 46% of the start code ran.
    Every package ran in part: 28% to 69%, and
    `@tinkered/react` 8%. No word of the block
    would change.

## Not decided here

- Advice for `(app)`, the app's own code. Its
  split is by route.
- The names of the functions in `tinker.graph`.

## Consequences

- Each check prints about ten more lines for
  an entry.
- The block reads one build, the one the budget
  stage does. It adds no second build.
- A new package in the start code shows in the
  next check, with where it is used.
- `can be lazy` does not say the first screen
  can do without the package. Only a browser
  can say that, and the check has none.
- `can be lazy` is true for the code as it is
  written. One use at top level, added later,
  turns it to `stays`.
- The review of the first build found the
  case of decision 4's last line (2026-12-11):
  the app used a package in a unit body, a
  package in the start code imported it too,
  and the block said `can be lazy`. The sizer
  now says who imports each package.

## Options considered

- **Measure a real first load.** It needs a
  browser and the app's server in the check.
  The measure cannot tell code that runs later
  from code that never runs. A package cannot
  be half lazy. Duke: not now (decision 10).
  The precedent is the Coverage tab of Chrome
  DevTools.
- **Check rule 7 as a gate.** Every small
  helper would need a lazy module: a file, a
  request and an async body for each.
- **A lazy module that loads at start.** It
  keeps small helpers in `depends` at no size
  cost. Nobody asked for small helpers on the
  graph, so it waits.
