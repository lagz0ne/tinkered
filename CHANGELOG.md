# Changelog

Each section is one release of
`@tinkered/core`, `@tinkered/react`,
`@tinkered/bun`, `@tinkered/cli` and
`@tinkered/entry` (from 0.29.1), and
`@tinkered/devtools` (after 0.31.1).
Up to 0.25.1 the last was `@tinkered/analyze`.
Up to 0.17.10 they were `@tinker/*`.
They move to one version together.

## 0.69.0

`tinker.graph` names two look-alike functions, with
an input where their answers differ. Run
`tinker check --write` once.

### Added

- **Near lines** (ADR 0248). Two functions whose
  code is the same but for one text, number, key,
  operator or name are a look-alike pair. The check
  runs both on each small input, with tla-ts. When
  their answers differ, the graph has a line:
  `near src/cart/ops.ts#under src/order/ops.ts#upTo
  differ{list=[-1] limit=-1}`.
- The input is a ready test case for both
  functions.
- A near line is a fact. It gives no finding and no
  warning.

### Changed

- `tinker.graph` is format 8. A file of format 7 is
  one finding: run `tinker check --write` once, read
  the diff, and commit it.
- `@tinkered/cli` depends on `tla` 0.0.37 (tla-ts).
  The install grows by about 80 MB.
- `tinker graph` ends with exit 2 when tla-ts
  fails, as `tinker check` does.

### Limits

- tla-ts can run few pairs: a function that reads
  only its inputs, each with small values. On six
  code bases it read 0 to 8 pairs each.
- A pair that it cannot run has no line. A pair
  that no small input tells apart has no line.
- The line says that two functions differ. It does
  not say that one is wrong.

## 0.68.0

A new copy fails `tinker check` only from 50 tokens
and 5 lines. No step is needed to upgrade.

### Changed

- **The least size of a copy that fails** (ADR
  0247). It is the default of jscpd, a common copy
  finder: 50 tokens and 5 lines. 0.67.0 failed from
  15 nodes, about 20 tokens. That number came from
  two apps, and on three libraries it marked
  one-line glue.
- A smaller new copy is a fact. `--write` takes its
  line. From its third place it is the warning
  `tinker/same`, as before.
- A token is a name, a number, a text, an operator
  or one mark. A comment is no token. The size of a
  copy is the size of its smallest place.

## 0.67.0

A new copy of a function fails `tinker check`. The
copies that `tinker.graph` has stay as they are. No
step is needed to upgrade from 0.66.0.

### Changed

- **A new copy is a finding** (ADR 0246). The `same`
  lines of the committed `tinker.graph` are the
  copies that the app has. A function whose code
  goes into one more place fails the graph stage:
  `tinker/same a new copy: src/order/ops.ts#idOf has
  the code of src/cart/key.ts#keyOf`.
  The fix: keep one of them, and use it in each
  place.
- `tinker check --write` and `tinker graph --write`
  do not write the line of a new copy.
  `tinker graph --write` says how many it left out.
- A new name of a holder, a file that moves, and one
  edit of every copy are no new copy.
- A `tinker.graph` from before 0.66.0 takes each
  same line at its first write.

## 0.66.0

`tinker.graph` names each function whose code is in
two places or more. Run `tinker check --write` once.

### To upgrade

- Run `tinker check --write`, read the diff, and
  commit it. `tinker.graph` goes from format 6 to 7.

### Added

- **Same lines** in `tinker.graph` (ADR 0245): one
  line per function whose code is in two places or
  more.
  `same PnR32M8m src/cart/key.ts#keyOf
  src/order/ops.ts#idOf`.
  Two functions match when only the names of their
  own variables differ. A text, a key, an operator
  and an import must be the same. A function of less
  than 15 nodes has no line.
- **`tinker/same`**, a warning: a function in more
  places than `limits.copies.max` (default 2). It
  does not fail the check.
- The new lines take time. A full read of an app of
  1,100 operations goes from 11.6 to 12.2 s (six
  rounds, in a cloud container).

## 0.65.0

`tinker check` no longer adds a start timer to the
scope of a test. No step is needed to upgrade.

### Added

- A `run` hook can read `event.starting`. It is true
  while the root's start hooks run. A call from
  outside waits for `ready`, so its run reads false
  (ADR 0244).

### Fixed

- Under `tinker check`, the capsule `exits` had a
  `start` hook of its own. So Core armed its start
  timeout: one `sleep` of 10 s on the scope's clock.
  A test that counts the sleeps of its clock, or the
  calls of `clearTimeout`, saw one more, and failed
  in the check only. `exits` now reads
  `event.starting` and has no `start` hook. This came
  in with 0.51.0. A test that set
  `startTimeout: 0` for this can take it out.

## 0.64.2

The operation skill no longer asks for operations
that are too small. No step is needed to upgrade.

### Changed

- The skill `core/operation`, "a long run body": a
  step gets its own operation when two or more units
  use it, when it is a step of its own (a query, a
  write, a call to another system, one case of a
  set), or when its caller goes over 15 without it.
  Else its lines stay in the caller. The old example,
  `user.grown`, was one comparison with one user
  (ADR 0243).

## 0.64.1

`tinker upgrade` works in an app of a workspace.
No step is needed to upgrade.

### Fixed

- `tinker upgrade` in the app folder of a Bun or
  pnpm workspace stopped with `no lockfile at <the
  app>`: the lockfile of a workspace is at its top.
  It now takes the nearest lockfile, at the root or
  in a folder above it, up to the top of the git
  repo. The install runs in that folder, and the
  `ran:` line names it. A root in no repo reads its
  own folder only (ADR 0192).
- The line for two lockfiles names their folder.

## 0.64.0

A bundle leaves out keyed data, tracing and the
remoteData server when the app does not use them.
`tinker build` is gone (ADR 0242).

### To upgrade

- First, if `tinker.json` has `build.plugins` or
  `build.aot`: move them into a `Bun.build` script
  of your own, take them out, and commit. Keep
  `build.server` and `build.page`. 0.64.0 stops on
  the old keys, and so does `tinker upgrade`.
  Steps: `docs/upgrade.md`.
- Run `tinker upgrade --from 0.63.0` with the new CLI.
- Wrap each inline run or settle object in
  `operation({ label, ... })`. The codemod prints these places.
- Wrap each `observe` the codemod prints in `withTrace(...)`.
  A root takes `observe` only from `withTrace`.
- If you ran `tinker build`: make the page with
  `vp build`, and the server with `Bun.build` in a
  script of your own. Steps: `docs/upgrade.md`.
- Delete each import of `@tinkered/core/linked` and
  its `shortcuts(...)` capsule. Swap `pages` of
  `@tinkered/bun/pages` for `pagesOf({ ... })` of your
  page's files. Steps: `docs/upgrade.md`.

### Changed

- **Keyed cells**: `data({ mode: "keyed", ... })` is now
  `keyedData({ ... })`.
- **Keyed resources**: `resource({ config, ... })` is now
  `keyedResource({ config, ... })`.
- **Tracing**: wrap the `observe` object of `createScope`
  in `withTrace(...)`.
- **remoteData server**: `serve: true` is now
  `serve: withRemoteDataServer()`.
- **Inline runs**: `scope.run` and `scope.settle` take
  a declared operation only.
- `createScope({ capsules: [...] })` takes the list as before.

### Removed

- **`tinker build`** and the CLI's `bundle` entry.
  `tinker build` now prints what to run in its
  place. `tinker dev` stays.
- **The `kept` stage** of `tinker check`, and the
  type `Kept` of `@tinkered/cli/test`.
- **`build.plugins` and `build.aot`** in
  `tinker.json`. Each command stops while they are
  there, and says what to do.
- **`@tinkered/core/linked`**: `shortcuts`,
  `comparing`, `linkedRoutes`, `isReadOnly` and the
  types `Linked` and `Named`. Each call runs its
  full path.
- **The shortcut path of `@tinkered/bun`**: the
  HTTP and WS servers no longer look up
  `linkedRoutes`.
- **`pages` of `@tinkered/bun/pages`**. `pagesOf`
  stays.

## 0.63.0

`tinker check` checks the types with `bun check`. It
gives the same findings as `tsc`, in about half the
time.

### To upgrade

- Use Bun 1.5 or newer, also in your CI. With an older
  Bun, or none, `tinker check` stops with exit 2 and
  says what it found.
- To stay on `tsc`, set `"types": "tsc"` in
  `tinker.json`.

### Changed

- **The types stage runs `bun check` by default**
  (ADR 0241). The line `ran:` says `bun check` in place
  of `tsc`. `"types"` in `tinker.json` takes `"bun"`,
  `"tsc"` and `"tsrs"`.
- **A `tsconfig.json` with `references` works.** `bun
  check` follows them. With `tsc` the check still stops
  there, as `tsc --noEmit` checks no file.

## 0.62.0

Two parts of the command `tinker` are gone, because
no app uses them: the state and lock lines of
`tinker.graph`, and `tinker walk`. In a large app
the graph takes about half the time.

### To upgrade

- Run `tinker graph --write` once and commit the
  file. It is format 6 now: only the `state` and
  `lock` lines go away.
- If your `tinker.json` has `"graph": { "states":
  false }` or `"walk"`, take it out. It does nothing
  now.
- If you run `tinker walk`, delete the file that
  `walk` names, and take the command out of your
  scripts. Or stay on 0.61.0.

### Removed

- **The `state` and `lock` lines** of `tinker.graph`,
  and their switch `graph.states` (ADR 0239). In the
  largest app that uses Tinker they took about half
  the time of the graph, and nobody read them. All
  other lines, rules and warnings stay as they are.
- **`tinker walk`**, with `@tinkered/cli/walk`, the
  key `walk` of `tinker.json` and the skill `walk`
  (ADR 0240). It found real faults, but no app runs
  it.

0.61.0 is the last version with these parts.

## 0.61.0

An app can turn the state and lock lines of
`tinker.graph` off. No step is needed to upgrade: they
stay on.

### Added

- `"graph": { "states": false }` in `tinker.json`. The
  graph then has no `state` and no `lock` line, and
  does not read the code for them. On an app of
  212,000 lines the graph takes 43 s in place of
  69 s with `tsc`, and 32 s in place of 63 s with
  `tsrs`. After you change it, run
  `tinker graph --write` (ADR 0238).

### Changed

- The graph of an app where no operation runs a
  database statement is faster, with no setting: it
  has no such line, and the code is not read for them
  any more.

## 0.60.2

The graph of a large app takes less time: 11 to 19 %
less on an app of 212,000 lines. `tinker.graph` stays
the same. No step is needed to upgrade.

### Fixed

- `tinker check` and `tinker graph` read each name of
  the app again for each change that came to it. A
  long chain of names made that grow with its square:
  9,000 names took 54 s, now 2.3 s. This came in with
  the state lines in 0.53.0 (ADR 0233).
- They also wrote out each change of a status as text,
  to find two that are the same. Now only those that
  can be the same.

## 0.60.1

A page that takes only `ws` from
`@tinkered/bun/client` is 0.7 KB smaller (gzip).
No step is needed to upgrade.

### Fixed

- The page also got the whole HTTP client, which it
  never used: a bundler could not tell that making the
  default `http` has no effect. Both default clients
  now say so (`@__PURE__`), so a bundler drops the one
  that a page does not take. This came in with
  `http` in 0.50.0.

## 0.60.0

`tinker check` can name code that only tests use.
No step is needed to upgrade: it says nothing of this
until your `tinker.json` has `entries`.

### Added

- **`tinker/unused`** (#168), a warning for an
  operation, a resource, a cell, a tag or a capsule
  that no entry of the app reaches, and for a cell
  that is written and never read. List the files that
  start the app in `tinker.json`:

  ```json
  { "entries": ["cmds/*.{ts,tsx}"] }
  ```

  ```text
  src/doors.ts:17 tinker/unused
    door.count: only tests/doors.test.ts uses it
  ```

  The check follows each name from those files, as
  Go's `deadcode` does. So two operations that only
  call each other are found too. The check stays
  green.

## 0.59.0

`tinker build` can make the server as machine code,
and `tinker pins` takes a time that fits the change.
No step is needed to upgrade.

### Added

- **`"aot": true` in the `build` of `tinker.json`**
  (#169) makes the server with Bun's AOT, with the
  same shortcuts and the same page inside:

  ```json
  {
    "build": {
      "server": ["cmds/host.ts"],
      "aot": true
    }
  }
  ```

  The server of our template gives its first answer
  after 32 ms and not 68, takes about 54 µs of CPU
  for a call and not 91, and is 88 MB and not 168. It
  needs Bun 1.5. Bun calls AOT experimental, so it is
  off unless you ask.

### Fixed

- **A plain `createScope()` in the file that serves
  the rpc stopped the server that `tinker build`
  made**, with a `TypeError`. It is Core's own again:
  ready at once, as in dev.
- **On a Mac or on Windows, `tinker check` could keep
  an old fact of the graph.** File names there ignore
  upper and lower case, and the types engine gives
  them in lower case. So a fact did not know the other
  files that it came from. With a capital letter in
  the path of the app, an edit in one file left the
  lines of an operation in another file as they were.
  A run with `CI` set was always right.

### Changed

- **One run of all the tests in place of one for each
  test file** (#165). After a green `tinker check`
  there is no such run at all, as the check keeps
  what its own run reached:

  ```bash
  tinker check
  tinker pins --since origin/main
  ```

  In the small app of the issue, 20 test files and
  one changed operation, `pins` goes from 14.4 s to
  4.4 s, and to 2.4 s after a check.

- **A run says how far it is, and prints each live
  mutant when it finds it** (#165). A run that you
  stop still told you what it found.
- **A test file that the `tests` command does not run
  stops nothing** (#166), as a file of Playwright.
  The `not traced:` line names it. The test files of
  a folder with its own `tinker.json` are left out.
- A red test with no mutant in: `--json` has no
  `file` any more. The `output` names the test.

## 0.58.3

A `tinker check` that fails now says what it did and
what it did not do. No step is needed to upgrade.

### Changed

- **A failed check has a `ran:` and a `skipped:`
  line** (#164). `ran:` names each stage that ran,
  with the count of its findings and the file that
  `--write` wrote. `skipped:` names each stage that
  did not run. When the exits fail, you now see that
  the effects differ too:

  ```text
  ran: tsc, lint, rules (66 files), graph (…),
  tests, exits (1 finding),
  effects (212 lines, 108 findings)
  tinker check: exits failed.
  ```

  `--json` has the same as `ran` and `skipped`.

- **One test run shows every finding of the stages
  after it** (#167), and not 5 at a time: exits,
  effects, kept answers, and stages from outside. The
  types, the rules, the graph and the budget still
  show at most 5.
- **The text of `tinker/exit` names the other cause**
  (#167): the declared return type has an answer that
  the code never gives. Make the type smaller.
- `--no-tests` names `effects` too, as skipped.

## 0.58.2

`tinker check`, `tinker graph` and `tinker build` work
again on a large app. No step is needed to upgrade.

Since 0.53.0 the check of an app of 212,000 lines
stopped: it ran three programs at the same time, that
need 23 GB there, and its graph did not end in 4
minutes. The apps that we try each release on are
smaller, so we did not see it.

### Fixed

- **`tinker check` takes only the memory there is.**
  The types, the lint and the graph run at the same
  time when they fit. If not, the graph runs beside
  the other two, or each runs alone (ADR 0233). The
  report is the same.
- **The graph of a large app is read in a minute.**
  It was not done after four. The part that finds who
  changes an object grew with the square of the app.
  The graph is the same.
- **The type program ends before the tests start**
  (#149). It held up to 5 GB through all the tests.
- **A red test run names a file with all that the
  tests said** (#150), under the last 40 lines. With
  `--json` it is `log`.
- **`tinker.effects` sees a `kind` with a space in
  it** (#163). A changed write set of `"let go"` gave
  no finding.

### Changed

- **With `"types": "tsrs"` in `tinker.json`** the
  check counts half the memory: that engine needs no
  more. That large app, on 14 GB: 65 s and 4.7 GB. With
  `tsc` it is 152 s and 10.4 GB.
- **`tinker build` does not read the state and lock
  lines**, which it never used. The file it makes is
  the same.
- The facts that the graph keeps for the next run take
  about 40% less space.

## 0.58.1

Core and React do the same work in less time. No API
changes, and no step is needed to upgrade.

The numbers are from a shared cloud machine, so read
the ratio. One call saves about a microsecond or
less, and one rpc call about 7. You see it when a
server runs many calls, or when a page mounts many
rows at one time.

### Changed

- **An async operation costs about 40% less** in Core
  (Node: 0.21 to 0.13 us). Under a `run` hook of a
  capsule it costs about 70% less (0.90 to 0.26 us).
- **A call with a `signal` costs 15 to 55% less**, and
  it takes its listener off the signal at its end.
- **An rpc call costs about 30% less** in Core on
  Node, and 17% less on Bun (memory transport).
- **An async call in a session costs about 40% less.**
- **`useData` mounts faster.** 500 components in a new
  scope: 1.6 to 1.25 ms. 500 rows of a keyed cell:
  1.85 to 1.55 ms. A second draw takes the same time
  as before.
- **A call with a `signal` whose body ends at once
  gives its value at once**, not a promise (ADR 0072).
  The types said so already. `await` works for both.
  When you call `.then` on it with a cast, use
  `await`.
- **In one close, a parent's `closing` listeners run
  before its child's signal aborts** (ADR 0104).
  Before, the child's signal was already aborted.

## 0.58.0

`tinker walk` is faster, and lanes make it faster
again. The findings are the same.

### Changed

- **`tinker walk --lanes 4`** shares the walk itself
  over four processes, and not only the pairs of
  `--at-once` (ADR 0232). It works with no
  `--at-once` too. On 4 cores,
  the walk of one app went from 105 to 32 s, and the
  walk of another one from 24 to 12 s.
- **The same call is made once in a state.** The
  rows are put back before each call, so a second
  one showed nothing. That is 22 to 30% of the calls.
- **`pgWorld` reads the rows with a function** that
  it makes in your test database, in a schema named
  `tinker_walk`. Postgres then plans the read once.

### To upgrade

- With `--lanes`, each lane must have the same
  people and the same first rows. When your walk
  file makes a random name for a person, give it a
  fixed one. If you do not, the walk stops and says
  what differs.

## 0.57.1

One fix in the walk. No step is needed to upgrade.

### Fixed

- **`walk` sends no input that the schema refuses.**
  A `refine` over a whole input, as "no two steps
  have one number", was not kept: the walk sent
  such an input and told a raw error of your app.
  When a schema takes none of 100 values, the walk
  stops and asks for some in `values`.

## 0.57.0

`tinker walk` runs the walk of your app from the
command line. Nothing changes until you name a file
for it, and no step is needed to upgrade.

### Added

- **`tinker walk`** (ADR 0231). `"walk"` in
  `tinker.json` names a file. Its default export
  opens the app and gives back what `walk` takes.
  Each finding prints with the shortest way to it
  and its fix. Exit 1 is a finding.
- **`tinker walk --at-once`** also runs each two
  calls at the same time, on Postgres.
  `--lanes 4` shares them out over four processes.
  In one app, 34 pairs took 125 s in place of 217.

```json
{ "walk": "tests/walk.ts" }
```

```bash
bunx tinker walk
bunx tinker walk --at-once --lanes 4
```

A test file that calls `walk` works as before.

### Fixed

- **`pgWorld` puts back a table that has the name of
  a Postgres type**, such as `box` or `path`. The
  walk stopped with a raw error.
- **`pgWorld` puts back a table with a generated
  column.** The walk stopped there too.

## 0.56.0

A page on a phone comes back soon after its network
does. You choose this with one new option. Nothing
changes until you use it, and no step is needed to
upgrade.

### Added

- **`keepAlive` in `ws.client`** (ADR 0230). A network
  that goes away closes no socket, so a page could stay
  on old data for almost as long again as the silence.
  With `keepAlive: { every: 5000, wait: 1000 }` the
  page asks a silent server, and drops the link when
  no answer comes. Its calls fail as `link`, and
  remote data opens again by itself. After 10 s with
  no network, a test page had fresh data 0.4 to 2.5 s
  after the network was back. It took 8.2 s before.
- The shared sea of the playground uses it.

## 0.55.0

A new test tool finds what no one wrote a test for:
it walks your real app. Nothing changes until you
use it, and no step is needed to upgrade.

### Added

- **`walk` in `@tinkered/cli/walk`** (ADR 0229). It
  calls every operation with inputs from its own
  schema, state by state, on a test database. These
  rules hold with no line from you: no raw error, a
  "no" writes nothing, and a call leaves the rows
  of others alone. You get the shortest way to each
  broken rule.
- **`found.atOnce()`** runs each two calls at the
  same time on Postgres, and cuts the first one
  after each statement. The end must be the end of
  one after the other. The app does not change.
- **`pgWorld` and `sqliteWorld`** save and put back
  the rows between calls.
- **The skill `walk`** says how to write the test
  and how to read each finding.

To start:

```bash
bun add -d fast-check
bunx --package @tanstack/intent \
  intent load @tinkered/cli#walk
```

It is a large sample, not a proof, and it adds to
your tests. It writes over all rows of its
database, so give it one of its own.

## 0.54.3

`tinker.graph` knows more of what your command
connects. Run `bunx tinker check --write` once and
read the diff: only `serve` lines can change.

### Fixed

- **A `serve` line names the operation of a capsule
  whose config is filled** (ADR 0218). After
  `const store = ledgers({ dir })`, the entry
  `"board.read": store.read` was `runs{?}`.
- **A `serve` line names the hooks of a list in a
  `const`**: `const onStart = [guard]`, then
  `board.api({ implement, onStart })`. It was
  `onStart{?}`. The list must be in the same file,
  and only hook lists may use it.

- **A graceful close ends while a board is open.**
  `scope.close({ graceful: true })`, and the root's
  stop `signal`, waited forever when the scope read
  a `remoteData` board. Its streams now end when
  closing begins (ADR 0104).
- **An answer that lands as its reader closes is
  dropped.** It was an unhandled `Disposed` in rare
  cases, which can stop a Bun or Node process.

In the mission app all 47 addresses now say their
operation and the guard that runs before it.

## 0.54.2

A change of one row in a long keyed cell is much
faster. No step is needed to upgrade.

### Changed

- **A `set` or `delete` on a keyed cell does not
  copy the map of members when it writes over its
  own value** (ADR 0227). One `set` in
  1,000 rows took about 90 us on Node and takes 5.
  In 10,000 rows it took 1,350 us and takes 35.
  On Bun: 15 to 5 us, and 170 to 35. A shared
  cloud machine, so read the ratio.
- **A `where` reader that you read after each
  `set` or `delete` does not look at every row.** It
  changes that one row in its last list. When the
  change was outside its part, it gives the same
  list as before. After two or more writes, it looks
  at every row once, as before.
- You see it when many changes come one by one, or
  in a very long list. Rows that arrive together
  still go in one `setMany`.
- **The first write in a session or a namespace is
  as before**: it copies the map once, because the
  list outside lives on.
- **Two kinds of `write` hook make a write slower**:
  with 1,000 rows, 0.5 to 1 ms in place of 0.1. One
  refuses the write. The other reads the cell by key
  or part before `next()`. In that hook, read after
  `next()`, or read the list with `get()`.
- **`key` can run again for a member.** It must give
  the same key for the same member at any time.

## 0.54.1

### Fixed

- **`tinker build`: the binary starts in a folder
  that has a `bunfig.toml`.** It read that file as
  its own config, so a `preload` there stopped the
  server at start. Now it does not read it.

## 0.54.0

`tinker build` makes the page and the server in
one command. It puts in the shortcuts that the
app's graph proves.

Upgrade:

- Run `tinker check --write` once, read the diff
  and commit it. The line of each rpc capsule
  names one more export: `plainRuns`.
- No other step is needed. To use the two new
  commands, add `build` to `tinker.json`:

```json
{ "build": {
  "page": "cmds/index.html",
  "server": ["cmds/server.ts"]
} }
```

Changes:

- `tinker build` makes one server binary with the
  page inside (ADR 0220). It puts in two kinds of
  shortcut (ADR 0218):
  - a call with no hook around it takes one run,
    not three;
  - an operation that only reads keeps its answer
    until a table it reads is written.
  - In our mail app, a mail with a file opens in
    5.9 ms in place of 14.5. A write gains
    nothing. In our largest app the shortcuts
    gave nothing you can see.
  - Use it only when one process writes the
    database.
- `tinker dev` runs the page and the server, with
  each operation in full.
- `tinker()` of `@tinkered/cli/vite` gives the
  page's shared Vite settings, with the page
  guard. `@tinkered/bun/pages` holds the page's
  files in the binary.
- `tinker check` has one more stage in an app
  with a `build`: `kept`. It compares each answer
  the build would keep with a new run in your
  tests.
- An answer that ran a package is kept only when
  `graph.pure` in `tinker.json` names the package
  with a reason.
- `tinker check` warns of a third kind:
  `tinker/repeat`, work that more than 2
  operations of one call ask for. `"repeats"` in
  `limits` sets the number (ADR 0223).
- `serve` hands a handler Bun's own request when
  the body is up to 64 KiB and its
  `Content-Length` is within each handler's
  `maxBody`: a small POST costs a third less
  server CPU. Larger and chunked bodies are
  counted as before.
- Core starts in an engine that has no
  `TextEncoder`, as the one Lynx draws its first
  screen with. It stopped there as it loaded.
- The CLI runs on Bun too, so a build machine
  needs no Node. On Windows it still needs Node.

## 0.53.0

`tinker.graph` shows how a status changes, which
tables a call locks, and what each served address
runs. `tinker check` is faster.
`@tinkered/react` runs on Preact.

Upgrade:

- Run `bunx tinker check --write` once. Read the
  diff of `tinker.graph`, and commit it: the
  format goes from 4 to 5.
- Read each `state` line with `any` in it. It is a
  change of a status that no check guards.

Changes:

- `tinker.graph` is format 5. It has one new
  line per address an rpc capsule runs
  (ADR 0218):
  `serve cmds/server.ts#issue.move
  runs{issue.move.do} onStart{…} onSuccess{…}
  onError{…} onFinish{…} retry{…}`.
  The new lines take time: a full read of an app
  of 383 operations goes from 3.0 to 3.7 s.
- `tinker check` runs the types, the lint and the
  graph at the same time (ADR 0190). In CI, before
  the tests, an app of 383 operations takes 7.1 s,
  and took 10.2 s. After an edit of one file it
  takes 6.7 s, and took 9.1 s. With `"types":
  "tsrs"` in `tinker.json` that is 3.3 s, and was
  5.5 s. `"incremental": true` in the app's
  tsconfig saves about 1 s more with `tsc`.
- `tinker graph` and `tinker check` keep what they
  read of each file in `node_modules/.cache/tinker/`
  (ADR 0224). After an edit of one file they read
  only the files that it can change, and print the
  same graph. In an app of 383 operations
  `tinker graph` takes 2.0 s after an edit, and
  took 3.2 s; with no edit it takes 0.6 s. The
  first run writes the facts and takes 4.6 s,
  once. With `CI` set a run reads everything and
  keeps nothing.
- `tinker.graph` names five uses that were `?`
  or had no mark: a member of a bare `rpc` const
  and a board's `invalidate` by their place
  (`src/contract.ts#api/todo.add`), an operation
  a package ships (`@tinkered/bun#ws.client.reset`),
  each operation of `(a ? x : y).run()`, and a
  whole capsule as a dep in `uses{}`. In our two
  largest apps 41 operations each had a `?`; now
  they have none and two.
- Each operation's line in `tinker.graph` has two
  new parts. `needs{await,clock,postal-mime}` is
  what its `run` takes from outside.
  `tables{read:messages,set:messages.unread}` is
  what its SQL or drizzle calls touch. A new line
  names work one served call may do twice:
  `twice mail.open render.readMime
  by{invite.of,render.brief}` (ADR 0218).
- `tinker.graph` prints the state chart of each
  status column, read from your drizzle calls
  (ADR 0219). One line per change, with the
  operation that holds its guard:
  `state pr.status#draft>requested
  where{approvals.request}`. `any` in place of
  the word before means that the graph sees no
  check of it. A check counts only for a row that
  the code read from that table, and only while
  the code leaves that field as it was.
  A guard you remove by mistake is now a finding.
- `tinker.graph` prints each order in which a
  call locks rows of two tables or more:
  `lock teams>users by{admin.updateTeam}`. Two
  lines in opposite order can deadlock.
- `tables{}` names a table taken out of the
  schema by a pattern (`const { pr } = schema`).
  It was `?`.
- `@tinkered/react` runs on Preact 11 (ADR 0225).
  To move a page, add `preact` and alias `react`
  and `react-dom` to `preact/compat` in the
  bundler. Read the differences in the
  [React README](packages/react/README.md#preact)
  first. In our three apps the start code goes
  from 164 to 107 KB, and from 176 to 119 KB
  twice (gzip).
- A `SessionProvider`, or a `ScopeProvider` with
  `create`, keeps its session open on Preact while
  a view in it waits for data. Before, it closed
  and opened again without end. With React
  nothing changes.

## 0.52.0

`tinker check` warns of an operation that is too
complex, and of code that operations repeat.

Upgrade:

- No step is needed. A warning never fails the
  check.

Changes:

- `tinker/complexity`: an operation with
  complexity over 15 (`own{n}` in
  `tinker.graph`).
- `tinker/copy`: the same part in more than 2
  operations (a `copy` line).
- The text shows the 5 biggest of each, with a
  fix. `--json` holds all of them.
- `limits` in `tinker.json` sets the numbers:

```json
{ "limits": {
  "complexity": { "max": 20 },
  "copies": { "max": 3 }
} }
```

## 0.51.3

An rpc call with a large answer is faster.

Upgrade:

- No step is needed.

Changes:

- Each side checks an answer against its
  contract once. It checked it twice: after the
  work, and again at the end, also when no hook
  could have changed it.
  - An answer from an `onSuccess` or `onError`
    hook is still checked after the hook.
  - A small answer gains nothing you can see. In
    our largest app, an answer of 113 KB takes
    12 ms in place of 14.

## 0.51.2

`tinker upgrade` writes good code for one more
case.

Upgrade:

- No step is needed.

Changes:

- `tinker upgrade` from before 0.37.0: an
  `event.op` inside the arguments of an
  `event.is(...)` became `event.targetrget`.
  Now it becomes `event.target`.
- The same for an `event.op` in the event
  itself, as in `near(event.op).is(op)`. It
  was left as it was.

## 0.51.1

A view in a renderer with no `document`, such
as a native window, draws again on a write.

Upgrade:

- No step is needed.
- An app that set a fake `document` for this
  can remove it.

Changes:

- The `@tinkered/react` hooks need no
  `document`. In a renderer without one, such
  as a native window, a view drew once and then
  kept its first value. Now it draws again on a
  write (ADR 0221).

  A server render still reads each value once.
  A keyed resource that only pages read can end
  after them, and not with the scope.

## 0.51.0

`setMany` writes many members of a keyed cell
in one copy. `close()`, releases, late watchers
and served writes keep their rules in more
cases.

Upgrade:

- No step is needed for Core, React and Bun.
- Where a loop of `set` fills a keyed cell,
  use `setMany`. Then run
  `bunx tinker check --write`: the graph line
  changes.
- An app on `"types": "tsrs"` moves to `tsrs`
  7.1.0.
- An app whose `tsconfig.json` lists
  `contentMappers` adds
  `"runExternalCode": true` to `tinker.json`.
- Check a cleanup that counted on two
  resources that end at the same time: they
  end one at a time now, latest first.

Changes:

- A keyed cell has `setMany(members)`: many
  members in one write, with one copy of the
  cell (ADR 0211). Use it where a loop of
  `set` in a `batch` writes rows that arrive
  together:

  ```ts
  items.setMany(page);
  ```

  4,000 rows on Node: about 1,300 ms with the
  loop, about 3 ms with `setMany`. 100 rows:
  about 1 ms and 0.06 ms.
  `set` stays the way to write one member.
  `tinker.graph` shows it as
  `writes{<cell>.setMany}`: run
  `bunx tinker check --write` after the change.

- A server sends a served write before it tells
  its own watchers. Two bugs are gone:
  - a server watcher that threw stopped the
    send, so no client heard of the write;
  - a server watcher that wrote a plain cell
    again, as one that trims a title, left each
    client on the first value.

  The throw still goes to the writer.

- `close()` resolves after a resource cycle
  when you resolve two of its members.
  A reads B and B reads A: each resolve throws
  `CircularResource`, as before. The failed
  build kept its holds, a later build closed
  a loop with them, and `close()` never
  resolved. The same came from a named
  resource that failed in a cycle and then
  built with another namespace fallback.
  Now a build that fails before its factory
  runs gives back the holds it took.
  One order can differ: after such a failed
  build, the dependencies it reached no
  longer wait for a run that borrowed the
  failed resource (ADR 0063, as built).
  Nothing to change in an app.
- `close()` resolves when a dependency
  releases a resource during that resource's
  own build. The resource has a factory with
  no `ctx` and a second dependency that has
  an end. Before, the release of that second
  dependency and `close()` never resolved.
- `close()` waits for every end of a release.
  Before, `release(pool)` and then `close()`
  could resolve while the last async cleanup
  still ran.
- A release and a close end resources one at
  a time, latest first, also when a run held
  one of them. Before, two dependencies of one
  resource could end at the same time, and a
  dependency could end before a later
  `onClose`. Check a cleanup that counted on
  the old order.
- A resource behind a slot tag stays open for
  the run or the resource that reads it, also
  in an `optional` or an `all` slot.
- After a forced close began, a cell write in
  a call with a `signal`, or in a session,
  throws `Disposed`, as a plain call's does.
- A keyed resource tells its watchers the last
  value when a watcher puts an input back in a
  batch.
- A watcher that joins in a batch or in
  another watcher starts from the value at its
  join. One that an earlier watcher stops
  hears nothing more, also in a namespace.
- A stream that its caller's `signal` stops
  ends clean and at once, also on the memory
  link and where the key is implemented.
- `tinker check` runs TypeScript 7.1 content
  mappers, such as Reylo's for `.sql`, when
  `tinker.json` says `"runExternalCode": true`.
  The types stage passes `--runExternalCode`;
  the graph reads the mapped types (ADR 0216).
  To upgrade: add the key if your
  `tsconfig.json` lists `contentMappers`.
- The CLI reads types through TypeScript 7.1.2
  (was 7.1.0-beta). An app on `"types": "tsrs"`
  moves to `tsrs` 7.1.0. An older `tsrs` now
  stops the check with exit 2 and names the
  upgrade; before, its graph came out empty.
- `tinker check` names no test for a run a
  start hook makes while the scope starts,
  even when the hook is in a test file.
- `tinker check` names the test line of a call
  made before `ready` when Node shows that
  test only as an `at async` frame (Vitest 5.1
  does so).
- The packages are built by tsdown on
  Rolldown 1.2.11, not by Vite+ (ADR 0217).
  The JavaScript you install is the same,
  byte for byte. The `.d.mts` files now come
  from TypeScript 7.1.2. Nothing to change.
- Contributors: the repo no longer runs on
  `vp` (ADR 0217); the site and the examples
  keep Vite+. After a pull:
  1. `pnpm install` (it also moves the git
     hooks to `.githooks/`);
  2. `pnpm -r run build`;
  3. `pnpm run check`, then
     `pnpm -r run test`.

## 0.50.0

rpc over HTTP, beside the socket (ADR 0215).
A page with no live data needs no socket now.
CI and the playground run on Bun 1.5.

Upgrade:

- No step is needed. `ws.server({ path,
  services })` works as before.
- To add HTTP, give the path and services
  to `http.server`, and attach the socket:

```ts
const rpc = http.server({ path: "/rpc", services });
serve({
  websocket: ws.server({ server: rpc }),
  handlers: [rpc],
});
```

- List `rpc` in the scope's `capsules` too.
- A `ws.server` with no `path` or `services`
  now fails at start, not at `createScope`.
  The fault is still `MissingConfig`.

Changes:

- `@tinkered/bun`: `http.server` answers a
  call as `POST <path>/<address>` and a watch
  as one SSE stream (ADR 0215). It owns the
  path and the route table.
- `@tinkered/bun`: `ws.server({ server })`
  attaches the socket to an `http.server`:
  one path, one services list. A missing
  `http.server` fails the start with
  `CapsuleMissing`, in any order.
- `@tinkered/bun/client`: `http.client`, with
  the same config as `ws.client`. Pick the
  wire per feature at install.
- Skill `core/performance`: "Read over HTTP
  when no socket is needed".
- Playground: the guide is read over HTTP, so
  a guide page opens no socket. The sea stays
  on the socket.
- CI: every Bun job installs Bun 1.5.x. The
  stop-during-start test fixture holds a
  timer: Bun 1.5, as Node, ends a process at
  a stuck top-level `await` with exit 13.

## 0.49.0

- React can read a fixed list of cells or keyed reads in one call.
  For example, `const [price, unit] = useData([priceCell, unitCell])`.
  The result is read-only.
  You can select a value from the list and compare it with the last one.
  Single reads keep their setter option.
- The CLI graph follows each source you name in a list inside `useData`.
  It prints `?` for a list held in a variable or for a spread.
- The playground now uses the grouped call for its two reads per row.

## 0.48.2

Two fixes in `@tinkered/core`.

- After you stop watching a plain cell,
  keeping the stop function no longer keeps
  the listener or the cell alive.
  If the last watcher stops inside `eq`,
  the cell also releases the old value.
- An observer's `export`
  may write a cell when a keyed resource's
  build ends. Before, the build's own span
  ended while the build still counted as a
  read, so the write raised `WriteInRead`,
  and the hose dropped it.
  If an outer build is still running, queue
  the write with `queueMicrotask`.

## 0.48.1

`@tinkered/react` frees a closed provider's
handle at once, and one provider alone is a
smaller import. From the core-react review.
The public types stay the same. The checks:
`docs/roadmap/idle/PROGRESS.md` and
`docs/roadmap/split/PROGRESS.md`.

- Before, a `ScopeProvider` or a
  `SessionProvider` that unmounted kept its
  handle until the next render. 512 closed
  siblings kept 512 handles.
- Now the handle is cleared before it is
  closed. Both 512-handle tests keep none, on
  React 19.0 to 19.3.
- The full React build fell from 8,213 to
  7,623 gzip bytes.
- `ScopeProvider` alone is 701 bytes.
  `SessionProvider` alone is 638.

Also fixes in `@tinkered/core` and
`@tinkered/react` from the same review. The
checks: `docs/roadmap/sweep/PROGRESS.md`.

- `@tinkered/core`: a keyed window that
  moves keeps only the rows it shows. After
  500 moves it kept 502 rows; now two.
- A late answer for a stopped reader leaves
  no row.
- A watcher that leaves and joins again hears
  a write once, not once for each join.
- A load keeps no reader of a session that
  closed.
- A read of shared inputs 12 levels deep
  makes 49 visits, not 16,381.
- A stream's worker stops when the finish
  hook throws before the caller has a reader.
- `@tinkered/react`: a view that leaves
  before it subscribes frees its value.
- 512 keys of one load share one promise.
- A view on screen keeps its updates while
  the next view waits.

## 0.48.0

The site's tab sends its telemetry by
timer, full batch and page hide (#136, ADR
0206). App code only: no package changes.

- Before, a tab sent each second while a
  record waited. After a full batch it sent
  the few records left at once.
- On close it waited for each answer. A page
  that unloads gets none, so only the first
  batch left.
- Now the tab's timer waits 5 s. The server
  sides keep 1 s.
- A full batch, 64 records or 32,000 bytes,
  still leaves at once. The next one leaves
  at once only while a full batch waits.
- When the page is hidden, the tab sends all
  it holds: two requests at once, with no
  wait for the first answer.
- `telemetry.browser` takes `hide`: the tag
  `telemetry.pageHide`. Its default listens
  for `visibilitychange` and `pagehide`. A
  test binds a fake.
- A tab's span makes one record: the span.
  Its `core.span` line shows only in the
  tab's console.

`@tinkered/core` gains `batch(work)` (#137,
ADR 0207): the readers of the writes made
in `work` hear once, when it ends.

- 10 sets of one part in a batch build its
  keyed resource once, not 10 times.
- A watcher hears each cell once: the value
  from before the batch, and the last one.
- Size, gzip: Core with rpc 35,501 to
  35,531 B; its cap goes from 35,513 to
  35,531 B. Core alone 24,644 to 24,673 B,
  under its cap of 24,684 B.

Also fixes in `@tinkered/core` and
`@tinkered/react` from the core-react review.
The public types stay the same. The checks:
`docs/roadmap/five-fixes/PROGRESS.md`.

- `@tinkered/core`: a stopped keyed build is
  released, and empty `where` results share
  one list.
- Later reads are bounded, and wide keys
  match in update order.
- A member field is checked before it is
  read. Filter fields are compared with no
  list made for each row.
- A held `where` reader skips repeated empty
  scans. Covered row reads are released.
- `@tinkered/react`: raw snapshots are
  released when the first render suspends.
- The selected slice is released when
  `useData` switches to raw reads.
  Subscriptions are shared.

## 0.47.2

Nine lifetime fixes in `@tinkered/core` and
`@tinkered/react` (Duke asked for them on
2026-12-14). The public types and the size
caps stay the same.

- `@tinkered/core`: the old value is dropped
  when the last watch stops. It stays while
  another watch still needs it.
- Every empty filter and window uses one
  empty list.
- A session has one leave for each active
  remote part. Stop or close takes it once.
- A late build is skipped when its key no
  longer owns the entry. A reader can watch
  again after it leaves.
- One listener is kept for the current
  stream or wait. A stream that opens after
  its reader left is stopped.
- One overdue poll is kept, on the latest
  load. A new load can take its place. A
  reader can poll while its stream opens.
- A poll delay is a whole number from 1 to
  2147483647 ms. Zero or no delay turns
  polling off.
- `@tinkered/react`: a pending promise has
  one pair of callbacks. Each owner is
  dropped when its view leaves.
- The raw store is detached when its last
  view leaves. A mounted view keeps its last
  value across a close.

The nine cases, and how to run them:
`docs/roadmap/lifetime-fixes/PROGRESS.md`.

## 0.47.1

In `@tinkered/cli`, `tinker/plain` tells a
closure's own names from outer ones (#134,
ADR 0205).

- A type, an interface, a type parameter, a
  class or an enum that a function declares
  is no read of an outer name.

## 0.47.0

In `@tinkered/cli`, a closure that holds state
passes `tinker/plain` (#134, ADR 0205).

- A named function inside a passing function
  passes when it uses state of a function
  around it. It may be called by name.
- State is a parameter (a dep, `ctx`, the
  input), a local that is not a `const`, a
  `const` of a list, an object, a `new`, a
  call or an `await`, what is made from
  those, or the `this` of a function around
  it.
- A `let` or `var` that nothing assigns again
  is read as a `const` of its value.
- A `const` of a constant is no state. A name
  alone as a statement, under `void`, in a
  type, as a key or in a default parameter is
  no read.
- Stricter: the guard for a call by name
  (ADR 0149) reads a closure the same way. A
  function handed to a call and then called
  by name that reads only a constant, or a
  `let` that nothing assigns again, is now
  "a helper, called by name":

  ```ts
  const K = 2;
  const twice = (n: number) => n * K;
  [1].map(twice);
  return twice(3);
  ```

- Stricter too: only an arrow reads `this` as
  state, the `this` of a function around it.
  A method that reads only its own `this`,
  called by name, is now "a helper, called by
  name".
- Each `tinker/plain` finding prints the fix
  of its own skill section. Before, "a plain
  function" and "a helper, called by name"
  printed the adapter's fix.

The site's telemetry retries as OTLP/HTTP
says (#124). App code only: no package
changes.

- Before, once 64 records waited, each new
  record started a send, and the 1 s timer
  sent at a fixed rate. A collector that was
  down got over 3,000 POSTs in 10 s.
- A batch refused with 400 stayed at the
  head of the queue and was sent again and
  again. No span after it arrived.
- Now traces and logs each get their own
  answer to a send.
- Any 2xx is accepted.
- 408, 429, 502, 503, 504, or no answer, is
  retried.
- Any other answered status is refused. The
  batch is dropped, counted in `dropped`,
  and never sent twice.
- A redirect is not followed: it counts as no
  answer, so it is retried.
- After a retry answer, no send starts until
  the wait ends: not at 64 records, and not
  from the timer.
- The step is 1 s, then twice as long each
  time, up to 60 s. Each wait is a random
  time from half the step to all of it.
- With a `Retry-After`, the wait is the
  greater of it and the step's wait, up to
  60 s. So `Retry-After: 0` still waits.
- A send with no retry answer puts the step
  back to 1 s.
- Close does not wait: it makes one last try
  within its 1.5 s, and counts the rest in
  `dropped`.

The site's telemetry can send a share of
its traces (#124, ADR 0204). App code only:
no package changes.

- `telemetry.server`, `telemetry.thread` and
  `telemetry.browser` take `sampleRatio`: a
  number from 0 to 1.
- The default is 1: every span is sent, as
  before.
- A value outside 0 to 1 fails the root's
  start with `DataValidationFailed`.
- The choice comes from the trace id, as in
  OpenTelemetry's `ProbabilitySampler`.
- R is the 56 rightmost bits of the id. A
  span is kept when R is at least
  `(1 - sampleRatio) * 2 ** 56`.
- With the same ratio in the tab and on the
  server, each span of a trace gets the same
  choice on both.
- A trace kept at a low ratio is kept at a
  higher one too.
- A span that failed is always kept.
- A span not kept makes no record: no span,
  no `core.span` line, no console line.
- It does not count in `dropped`.
- Each log line the app writes is kept.
- The server does not sample a tab's batch:
  the tab chose already.
- The remote `sampled` hint is not read.

## 0.46.0

On a file, `db` of `@tinkered/bun/sqlite` is
a read-only reader (#131, ADR 0203).

- Breaking: on a file, `bunSqlite.connection`
  opens a writer and a read-only reader.
  `db` is the reader. `migrate` and `begin`
  use the writer.
- A read on `db` sees committed rows only.
  It waits for no write turn.
- A write on `db` now throws. Its cause is
  SQLite's "attempt to write a readonly
  database". Before, it ran: beside another
  session's open transaction it joined it,
  and that session's rollback lost it.
- Write through the `tx` of `begin`. Read
  your own write through `tx` too: `db`
  sees it only after the commit.
- `:memory:` keeps one connection, so a
  test on `:memory:` does not show the
  error. Test a write path on a file.

## 0.45.0

A key field holds a boolean or `null`, each
as its own value (#129, ADR 0202).

- `where({ done: false })` and
  `where({ owner: null })` work with no cast,
  in a keyed cell and over the wire.
- A keyed resource with a `tag<boolean>`
  config builds one entry for each value.
- `null` in a keyed resource's config is a
  value now. Before, it took the tag's
  default, or raised `MissingConfig` when
  the tag had none. Only `undefined` means
  "not given".
- Louder: `where({ project: undefined })`
  was quiet. Now it raises `InvalidKey` with
  `field: "project"`, and so does
  `board.status` of that part.
- Louder: a key that is a bare boolean read
  as `{}`. Now it raises `InvalidKey` with
  `field: ""`.
- A server on an older Core refuses an ask
  with a boolean or `null`: the part shows a
  fault.

## 0.44.1

The site's telemetry writes its health once
a task (#123). App code only: no package
changes.

- Before, the queue wrote its health cell
  for each span and log line, in the sink.
- A span can close in a keyed resource's
  build that a reader started. A cell write
  there is refused (`WriteInRead`), and Core
  drops what a sink throws.
- So the write was lost: the cell stayed
  stale, and the send at 64 records did not
  start.
- Now each span marks the write as due, and
  one write runs after the task, with what
  the queue holds then.

`useResource` on a built resource renders at
once (#126, ADR 0201). Core marks a settled
build's promise with the fields React reads:
`status`, `value` and `reason`.

- Before, React's `use()` suspended once on
  each promise it had not seen, even a settled
  one. A sync render then showed the Suspense
  fallback, and React held the content 300 ms.
- So a page that awaited its resource in the
  route loader was still blank for 300 ms.
- Now, when an async build settles, Core sets
  `status: "fulfilled"` and `value`, or
  `status: "rejected"` and `reason`, on its
  promise. It stays the same promise.
- `use()` then reads it with no suspend. A
  rejected build reaches the error boundary
  with no fallback first.
- A build that has not settled suspends, as
  before.

## 0.44.0

`@tinkered/core` names 12 `transport` types
in the entry. TypeScript can now write those
names in declarations for an exported
`rpc()` or `remoteData()`.

- The 12 names: `RpcAnswer`, `RpcBytesLimit`,
  `RpcCall`, `RpcEntry`, `RpcFaultKind`,
  `RpcHooks`, `RpcOnError`, `RpcOnFinish`,
  `RpcOnStart`, `RpcOnSuccess`, `RpcStream`
  and `RpcWatch`.
- Before, they were only in `transport`, and
  that build failed with TS2883.
- `transport.Answer` and the rest stay.
- `bytes()` now returns the type of the
  field it was given. An exported `rpc()`
  with a `bytes()` field failed with TS4023.
  Now it builds.
- The field keeps its limits at run time, as
  before.
- Types only: both entries keep their size.

The skills and READMEs answer six issues from
one port of a large app. Words only.

- React skill: a timer lives in a resource as
  a loop on `ctx.closing`, with code (#127).
- Data skill: where the write of a keyed
  resource goes (#128), and no boolean in a
  key (#129).
- Performance skill: when TanStack's
  `pendingMinMs` hold applies (#125).
- Testing skill and cli README: name the
  packages of the browser tests in
  `optimizeDeps.include` (#130).
- Core README: a sink's cell write during a
  keyed build is lost (#123).

## 0.43.0

`tinker check` says which packages can be lazy
(ADR 0199).

- `@tinkered/cli`: after the budget stage, the
  check prints a block per entry. Each package
  in the start code: its size, where the app
  uses it, and `stays` or `can be lazy`. Then
  each package only an `import()` loads, and
  the lazy module or line that loads it.
- These are facts: no finding, and the exit
  status does not change. `--json` gives them
  as `facts`.

## 0.42.0

A lazy module names what it takes (ADR 0198).

- `@tinkered/cli`: `tinker check` gets the rule
  `tinker/module`. A lazy module of an outside
  module takes names from its `import()` and
  returns them, with no `depends`.
- The whole module handed on keeps the whole
  library in the build: `zod/mini` is 81 KB
  gzip whole, 4 KB by two names.
- The rule also finds `import()`, `require` or
  `createRequire` elsewhere in a unit body, and
  a second lazy module for one path.
- On upgrade, an app with a lazy module in the
  old shape, `() => import("lib")`, gets a
  finding. Two ways out: take names in the new
  shape, or a gap row, as for a library the app
  uses whole.
- `tinker/plain` reads a library through the new
  shape as through the old one.
- `@tinkered/core` skill `core/performance`: the
  `marked` example takes the shape, and a section
  teaches `tinker/module`.

## 0.41.1

A feature's contract can load its schemas with
the feature (#120).

- `@tinkered/core` skill `core/performance`:
  a new section, "A contract's schemas load
  with its feature". The contract holds keys
  and one stand-in per schema. A resource
  whose factory imports the schemas file fills
  them, so the graph and the trace show the
  load. Core does not change.
- A Core test pins what the pattern leans on:
  a call before the load fails with
  `DataValidationFailed` and sends nothing.

## 0.41.0

An effect finding names the tests of each write
set (#117, ADR 0197).

- `@tinkered/cli`: under a `tinker/effect`
  finding, each write set the runs gave has one
  line. It names the test lines that gave it:
  sorted, the first 3, then `N more`.
- A set that no test's call gave says
  `no test's call`: a start hook, or a timer
  that no test's call set.
- A set that only `tinker.effects` has gets no
  line. `tinker.effects` keeps its bytes, and
  `--write` prints no such line.

## 0.40.0

A worker run from a start hook is its own trace
(#113, ADR 0196).

- `@tinkered/core`: a hook's `run` with
  `role: "worker"` from a start or close hook is
  the root of a new trace. Its span has one
  `link` event that names the hook's span.
- A `setup`, `handler` or `state` run stays a
  child of the start span. A worker run from a
  `run` hook stays a child of its run.
- remoteData's stream runs are workers. Each
  round of a key's stream, and of a keyed part's
  stream, is its own trace. Each links the
  start span, also after that span has ended.
- A known limit: in a root made with
  `createScope({ trace })`, a worker run stays
  in the given trace.
- Upgrade: a worker run in a start hook leaves
  the start trace. A short run in start says
  `role: "setup"` to stay a child.

## 0.39.3

A lost link is data, and the skills say how a
page reads it (#118). No code change.

- `core/rpc`: a key's fault in `board.faults` is
  `link` until its stream is open again and the
  fresh value is in. The skill shows the code
  for "Reconnecting".
- `@tinkered/bun` README: the client has no cell
  for its link state, and where to read it.

## 0.39.2

A write set that comes and goes gets its own
advice (#117). No code change.

- `core/testing`, under `[tinker/effect]`: a
  set that changes with no change to the code
  is a write that depends on time or order.
  `tinker check` prints the line with each
  such finding.
- `@tinkered/cli` README: the same line, under
  "The write sets".

## 0.39.1

Three facts from #115 are in the Core skills.
No code change.

- `core/slots`: an op slot in `depends` is a
  subflow with `run` and `settle`. It has no
  `label`, `tags` or `input`.
- `core/testing`: an operation that returns
  another operation's answer takes each of
  its kinds as exits. Give it a kind of its
  own.
- `core/operation`: a new pattern, "Put a
  call's facts on its span".

## 0.39.0

A wrong call gets a short answer, and help is
the first page (ADR 0194).

- `@tinkered/cli`: `tinker --help`, `-h` and
  `tinker help` print the first page to
  stdout, with exit 0: when to run which
  command, then the command list.
- `tinker <command> --help` prints the usage
  of that command and what it does.
- A wrong call prints what is wrong, the
  usage of that command, and
  `More: tinker <command> --help`, with exit 2.
  It was the whole usage text, 45 lines.
- An unknown command prints the command list.
  `dev`, `serve`, `start`, `test`, `lint`,
  `fix`, `init` and `skills` also get what to
  run in their place.
- A help text or a wrong call has no notice,
  and starts no fetch.
- No API change. The exit codes stay.

## 0.38.1

A reading board starts with given values (#106,
ADR 0184).

- `@tinkered/core`: `board({ read, initial })`
  takes the first data of a page, by key, as
  TanStack Query's `hydrate`. The page puts it
  in its HTML.
- A plain key has its value at `ready`. The
  start does not wait for its first push. The
  push then sets the server's value.
- A keyed key takes a list of parts:
  `{ read, part, window?, members }`. A given
  part is `ready` at its first reader, with
  no network. Its stream then opens and asks.
- A part is typed by the cell's key: `of`
  takes a whole key, `where` a part of it.
- A given part is ready once. After its last
  reader leaves, a new reader waits for an
  answer.
- A value or part that fails the cell's parse
  is left out, with a warn log line. That key
  or part then works as with no value given.
- A serving board does not take `initial`.
- No API change for a board without it.
- `@tinkered/cli`: a board's capsule line in
  `tinker.graph` lists `initial` in its
  `config`.
- Upgrade: an app with a board runs
  `tinker check --write` once, reads the
  diff, and commits it.

## 0.38.0

Tinker 0.38.0. A list slot gives its items in
the cmd's order. A keyed cell shows its member
on its type. The rest is smaller Core code,
with no API change.

### Upgrade from 0.37

Run `tinker upgrade`. No codemod runs. The
same step: [docs/upgrade.md](docs/upgrade.md).

1. **Stop reversing a list slot.** A capsule
   that called `toReversed()` on a list slot
   (`tag.all`) must stop. For
   `items: [a, b, c]` the slot now gives
   `a, b, c`. It gave `c, b, a` (#114,
   ADR 0193).

### What is new

- Core: `cell.keyed` is on the type of a
  keyed cell: `key`, `parse` and `eq` of one
  member (#112).
- Core: a `data` cell with its own `eq` no
  longer throws on its first `watch()`.
- Skills: a call that never left (#64).

### Core: `isStarting` tests the class of the face

- Core kept each starting face in a set, for
  `isStarting`.
- A starting face already has its own class.
- `isStarting` tests the class now. The set
  is gone.
- No API change.
- Core is 26 B smaller (gzip).

### Core: rpc drops two branches that cannot run

- Core calls a capsule's `run` hook only for
  a unit that the capsule governs. For rpc,
  these are its keys, `answer` and `stream`.
- The rpc hook had a branch for any other
  target. It is gone.
- A stream on the server closes on the
  caller's `left` signal, or on the hook's
  signal. A hook always has a signal. The
  spare signal after these two is gone.
- No API change.
- Core is 36 B smaller (gzip).

### Core: `remoteData` and keyed data say two facts once

- `remoteData` makes a copy of each plain
  cell. The copy takes the cell's `eq` as it
  is. A function around `eq` gave the same
  answer; it is gone.
- A keyed cell had two loops that parse each
  member and find its key: one for a list
  write, one for an answer from the wire.
- An answer goes through the list loop now.
  The second loop is gone.
- An answer with a member whose key is not
  valid still gives the `invalid` fault.
- No API change.
- Core is 35 B smaller (gzip).

### Core: a list slot keeps the cmd's order (#114, ADR 0193)

Upgrade: a capsule that reversed a list slot
by hand (`toReversed()`) must stop.

- `host({ items: [a, b, c] })` now gives
  `a, b, c` to `config` and to `depends`. It
  gave `c, b, a`.
- `tag.all` reads the nearest layer first: the
  call, the session, the namespace, then the
  scope. Each layer keeps the order its
  bindings were made in.
- A single read is unchanged: the nearest
  layer wins, and in a layer the last binding
  wins. A later binding still overrides.

### Core: the capsule check reads the routes

- A root kept a map from its routes to the
  set of its capsule handles, for the check
  that a capsule is installed.
- The routes already hold each installed
  handle, in their records.
- The check reads the records now. The map
  is gone.
- No API change.
- Core is 25 B smaller (gzip).

### Core: a first `watch` no longer calls `eq` with nothing

- A bug fix. A `data` cell with its own `eq`
  threw on its first `watch()` when `eq`
  read a field of its first value.
- The first watcher compared an unset value
  (`undefined`) with the cell's value.
- Now the first watcher takes the value at
  subscribe time as `prev`, as the README
  says. No `eq` runs at subscribe.
- Core is 7 B smaller (gzip).

### Core: the start and the session end say each fact once

- The start's last step had a `halted` test.
  `end` already tests the same two facts:
  the stop signal, and the close's claim.
  The test is gone.
- A session's end went through a helper with
  a failure flag and a copy of the teardown
  errors. The `Result` holds both. One
  function reads it now.
- A named write checked the layer was open
  twice. The second check is gone.
- No API change.
- Core is 36 B smaller (gzip).

### Core: a start reads its stop signal

- A root with capsules kept a record of
  "the stop signal fired" while it started.
- The signal already holds that fact:
  `signal.aborted` and `signal.reason`.
- The start reads the signal now. The record
  and its setter are gone.
- One edge moves to what ADR 0134 says.
  An abort listener that you add before
  `createScope`, and that closes the scope
  gracefully in the same abort, now gets a
  forced close. A stop signal came first.
- No API change.
- Core is 37 B smaller (gzip).

### Core: `originOf` walks the chain once

- `originOf` had its own walk of the cause
  chain, with a set against loops.
- `causesOf` in the same file does the same
  walk. `originOf` reads its links now.
- No API change.
- Core is 17 B smaller (gzip).

### Core: two small dead tests are gone

- `remoteData` tested `"serve" in job`
  before `job.serve`. The first test never
  changed the branch.
- A call with only a signal is a cancel
  scope. It runs no `session` hook
  (ADR 0182). The session wrapper tested
  this again; the call site decides it now.
- No API change.
- Core is 10 B smaller (gzip).

### Core: a session's body state is held one time

- A layer had the field `body`. It was set
  while the session's body ran.
- Two other fields held the same fact: the
  promise of the body's end, and the end
  when it was known.
- The check before a run now reads those two.
  The field `body` is gone.
- No API change.
- A session costs 0.24% fewer instructions.
  `run` costs 0.07% more, and `settle` costs
  0.10% more: the check reads two fields.
- Core is 22 B smaller (gzip).

### Core: one watcher for a session's body

- Two session paths each had a copy of the
  code that records how a body ended: one for
  a root with `session` hooks, one without.
- One helper records the end now. Both paths
  call it.
- No API change.
- Core is 11 B smaller (gzip).

### Core: an rpc call's end is one record

- The lifecycle kept the end of a call in two
  shapes: one for its own code, and one for
  `onFinish`.
- They differed only for a refusal.
- The end is now the record that `onFinish`
  reads. `onFinish` gets a copy of it.
- No API change. For a refusal, `runHooks`
  answers a new `Refused` value with the same
  payload. Before, it was the value that the
  hook made.
- Core is 17 B smaller (gzip).

### Core: a keyed answer tests an `of` part one time

- An answer for an `of` part finds the member
  by its key text.
- It then made that member's key text again
  and compared the two. They are always equal.
- The second test is gone.
- No API change.
- Core is 25 B smaller (gzip).

### Core: one keyed member change skips the part

- A set on the server makes a reader ask for
  one member. Its answer walked every member
  of the part and made each one's key text.
- The answer now finds the member by its key.
- One row of a 1000-row part reaches a reader
  in about half the time: Node 1,404 to
  675 µs, Bun 1,179 to 530 µs (worker scratch).
- No API change.

### Core: a keyed cell shows its member (#112)

- `cell.keyed` is now on the type of a keyed
  cell: `key`, `parse` and `eq` of one member.
  It was there at run time, but private.
- A fixture or a schema tool reads the member
  schema from it. `cell.parse` still reads the
  whole list.
- remoteData reads it with no cast.
- 0 B: only the type is new.

### Core: three hook events lose their class

- The `write`, `resolve` and `session` hook
  events each had a class. The class only
  set the event's fields.
- One builder sets them now, as it does for
  a `start` event.
- No API change. Each event has the same
  fields and the same tools.
- Core is 39 B smaller (gzip).

### Core: rpc reads its job one time

- An rpc root has one job: `remote` or
  `implement`. The start checks it.
- Each call then checked it again, in four
  places. Those checks could not fail.
- The run hook now reads the job and gives
  it to the step.
- No API change. A root with no job, or
  with both, still fails its start with
  `MissingConfig`.
- Core is 38 B smaller (gzip).

### Core: a start reports one outcome

- A start settled `ready` and `settled` by
  hand, one after the other.
- It now settles only `settled`. `ready`
  follows it: it resolves on `success`, and
  rejects with the error or the reason.
- `ready` now settles one microtask after
  `settled`. Before, it settled first.
- No API change. `ready` rejects with the
  same value that `settled` names.
- Core is 22 B smaller (gzip).

### Core: one record of the placed installs

- A root kept two facts for one. A flag said
  that an install named a namespace. A map
  kept each such namespace's bindings.
- The map is now the only record.
- A tag read in a namespace is faster:
  `resolve` takes 2.2% fewer instructions,
  and `close` 1.8% fewer.
- No API change. An install in a namespace
  reads its own config, as before.
- Core is 16 B smaller (gzip).

### Core: one close promise for a root

- A root with capsules made its close
  promise in two places: at the start when
  it had a `signal`, else at the first close.
- It makes the promise one time now. A root
  with a `signal` shows it as `closed`.
- No API change. `close()` and `closed` give
  the same `Result`.
- Core is 15 B smaller (gzip).

### Core: one way to open a session

- A handle under `session` hooks had its own
  class. The class kept a copy of the hook
  list. The copy is gone: `createSession`
  reads the list from the scope.
- No API change. A session made under a
  session still runs the `session` hooks.
- Core is 69 B smaller (gzip).

### Core: one copy of the last close step

- The async close had a copy of the last step
  of the sync close. `idle()` had a copy of
  the wait for owned work. Both copies are
  gone.
- No API change. `close` gives the same
  `Result` in the same order.
- Core is 29 B smaller (gzip).

### Core: one handle class

- A root with capsules or a `signal`, and a
  session under `session` hooks, each had a
  class of its own. Both now use the plain
  handle class.
- A root with capsules made two handles. It
  now makes one.
- No API change. `ready`, `settled`, `closed`
  and `close` work as before.
- Core is 47 B smaller (gzip).

### Core: the capsule records are in one place

- Core kept each root's capsule records two
  times. One copy is gone.
- `scope.resolve(capsule)` in a session no
  longer walks up to the root.
- No API change. A capsule that is not
  installed, or not started, still fails with
  `NotResolved`.
- Core is 19 B smaller (gzip).

### Core: `scope.capsules` reads with no walk

- A session walked up to its root to read
  `scope.capsules`. The lines now sit where
  every scope under one root can read them.
- No API change. The list is the same array
  on each read.
- Core is 15 B smaller (gzip).

### Core: a dead guard out of `remoteData`

- A reading board checked `read` two times at
  start. The second check could not fail.
  It is gone.
- No API change. A board with no `serve` and
  no `read` still fails at start with
  `MissingConfig`, key `serve | read`.
- Core with rpc is 25 B smaller (gzip).

### Core: one defer drain at close

- Core had two copies of the code that runs
  `onClose` hooks and `defer`s at close.
  The async copy is gone.
- No API change. The hooks run in the same
  order, one at a time. `teardownErrors` is
  the same.
- Sync hooks now run in one job. Before, each
  one took a microtask turn.
- Core is 78 B smaller (gzip).

### Skills core/rpc, core/resilience: a call that never left (#64)

- A `link` fault with `sent: false` never ran
  on the server. Tinker does not send it again
  by itself; the retry capsule does it when the
  app asks. No code change.

## 0.37.0

Tinker 0.37.0. A capsule now says what its
hooks see. One capsule can install twice. And
`tinker.graph` shows the facts that tell you
when code starts to erode.

### Upgrade from 0.36

Do these in order. Then `tinker check` says
what is left. The same steps:
[docs/upgrade.md](docs/upgrade.md).

1. **Move the versions, then the code.** Run
   `bun update --latest '@tinkered/*'`, then
   `tinker upgrade --from 0.36.12`. Its codemod
   `0.37.0 event-target` moves `event.op`,
   `event.cell` and `event.is`, which 0.37.0
   removes, to `event.target` and `isEventFor`.
   A destructure it leaves to you, by its place.
2. **A hook names what it sees.** A capsule
   with a `run` or `write` hook needs a
   `govern` record, or `governance: true`.
   Else its start raises `GovernsNothing`.
3. **Write the graph once.** Run
   `tinker check --write`, read the diff of
   `tinker.graph`, and commit it. It is format
   4: erosion facts and capsule lines. An app
   with no op needs a `tinker.graph` now too.
4. **Run `tinker check` on Node.** Drop
   `--bun`: `bun --bun tinker check` becomes
   `tinker check`. Under Bun it stops with
   exit `2`. The budget build runs on Node
   too, so a Vite plugin must not call
   `Bun.*`. Use `node:fs`.

### What is new

- Core: a capsule's `govern` record,
  `isEventFor(event, unit)`, and `target` on
  every run and write event (ADR 0187).
- Core: two installs of one capsule, each in
  its own namespace: `{ ns }` (ADR 0191).
- Core: a private unit's span names its
  capsule (ADR 0189).
- CLI: each op line in `tinker.graph` has
  `tree`, `own`, `depth`, `reach` and
  `weight`, plus `copy` and `outside` lines
  (ADR 0186).
- CLI: each capsule has a line in
  `tinker.graph` (ADR 0187).
- Skills: the first screen (#107), a read
  that cannot write (#110), a run-time value
  is a key (#108), a pool of one (#111).
- The README and the site home cover three
  things: capsule patterns, the CLI and
  performance.
- CLI: `tinker check` reads types through the
  TypeScript 7 API, so Hedl's graph runs in
  half the time. `"types": "tsrs"` picks
  `tsrs` (ADR 0190).
- CLI: `"types": "tsrs"` also runs lint on
  `tsrs-lint` and reads the graph through
  `tsrs`. Hedl's full check: 43.9 s to
  23.6 s (ADR 0190).
- CLI: `tinker upgrade` moves an app to npm's
  latest Tinker in one command; `--from`
  runs the codemods. `check` says when a newer
  CLI is out (ADR 0192).

### `tinker upgrade` and the notice (ADR 0192)

- `tinker upgrade` reads npm's latest version,
  writes it into each `@tinkered/*` key of
  `package.json` (prefix kept), runs the
  install of the package manager the lockfile
  names, then starts the new CLI with
  `--from` this version.
- An install that leaves the old CLI in
  `node_modules` is exit `2`. The line names
  each key that pins no version, such as
  `latest`. A failed read of npm's latest says
  why: no connection, an HTTP status, or no
  answer in 10 s.
- `check`, `graph` and `pins` print two lines
  above their last block when npm has a newer
  CLI: `tinker 0.38.0 is out; this is 0.37.0.`
  They read a cache a fetch writes at most
  once a day. `CI`, `NO_UPDATE_NOTIFIER` and
  `--json` turn it off.
- `tinker upgrade --from <version>` runs each
  codemod past that version, up to the CLI's
  own, in version order. A codemod rewrites
  the app's code for one version's API change.
- It refuses a git tree with changes under the
  root (exit `2`), so the diff is only the
  upgrade. `package.json` and the lockfiles do
  not count.
- It never commits. Next: run
  `tinker check --write`, then read the diff.
- The first codemod, `0.37.0 event-target`:
  `event.op` and `event.cell` become
  `event.target`; `event.is(x)` becomes
  `isEventFor(event, x)`. Only where the
  checker says the value is a run or write
  event.
- A destructure, such as
  `const { op } = event`, prints
  `<file>:<line> event-target: rewrite by hand`.
- The graph reads `isEventFor(event, op)` for
  `wraps{}`.

### tinker check speed (ADR 0190)

- `@tinkered/cli` reads the app through the
  sync API of TypeScript 7 (the Go port), not
  TypeScript 5.9.
- Hedl's `tinker graph`: 25.3 s to 12.4 s,
  median (`benchctl ab`: b is faster).
- `tinker.graph` is byte-equal on site,
  welcome, Hedl, omarchy-mail and tinker-app.
- `"types"` in `tinker.json` picks the tool of
  the types stage: `"tsc"` (the default) or
  `"tsrs"`. Same flags, same lines.
- Under Bun the CLI stops with `NeedsNode`,
  exit `2`: "tinker check needs Node: the
  TypeScript 7 API cannot run under Bun."
  Run it without `--bun`.
- The budget build runs on Node too. A Vite
  plugin there must not call `Bun.*`.
- `"types": "tsrs"` runs `tsrs` for the three
  steps that read types. Each comes from the
  app's own `tsrs` package:
  - types stage: the `tsrs` bin;
  - lint: `vp lint` with
    `OXLINT_TSGOLINT_PATH` set to `tsrs-lint`;
  - graph: `tsrs/sync` in place of TS 7.
- Hedl's full `tinker check`: 43.9 s with
  `tsc` to 23.6 s with `tsrs`, median
  (`benchctl ab`: b is faster).
- With `tsrs`, `tinker.graph` and every lint
  and types error stay the same on site,
  welcome, Hedl, omarchy-mail, tinker-app and
  acountee.
- `tsrs-lint` adds `no-meaningless-void-operator`
  warnings (2 on Hedl). Warnings do not fail
  the check. At `error`, they do.
- `types: "tsrs"` with no `tsrs` installed:
  exit `2`, "no tsrs". `tinker graph` and
  `tinker pins` say so too, with no stack.
- `tinker graph` now reads `tinker.json`. A
  bad file stops it with exit `2`, as
  `tinker check` does.

### A capsule names what it governs (ADR 0187)

- core: a capsule's `run` and `write` hooks see
  only its `exports` and its new `govern`
  record. `governance: true` sees every op and
  every write.
- core: every run and write event has `target`.
  `isEventFor(event, unit)` matches it by
  identity and types the event.
- core: a hook that can see nothing raises
  `GovernsNothing`; an empty label raises
  `EmptyLabel`. A label taken again gets an
  index: `pool[2]`.
- core: `scope.capsules[n].governs` lists the
  `govern` keys (`["*"]` for all).
- core: run and write events no longer have
  `op`, `cell` or `is`. Read `target`, or call
  `isEventFor(event, unit)`.
- core: a capsule's `start` and `close` are
  spans. An op span names the capsules that saw
  it, and marks a body a hook `replaced`.
- devtools: `governance: true`. A failed start
  names its innermost start span in
  `scope.cause`.
- cli: `tinker.exits` has `governance: true`.
- bun: `ws.server` governs `serve` and
  `serveStream`.
- Upgrade: give each capsule with a `run` or
  `write` hook a `govern` record, or
  `governance: true` when it must see all.

### Two installs of one capsule (#73, ADR 0191)

- `@tinkered/core`: an install takes a
  namespace as a second argument:
  `throttler({ gapMs }, { ns: slack })`.
- Its config, its exported cells and its
  hooks live in that namespace. A call in that
  namespace uses it, and reaches its run and
  write hooks.
- One install may skip it: the default.
- Two installs in one place raise
  `DuplicateCapsule`.
- A `target: "scope"` resource stays one for
  all installs.
- No-rpc size cap +358 B, with-rpc +343 B.

### A private unit's span names its capsule (#79, ADR 0189)

- `@tinkered/core`: a span of a unit that no
  capsule exports takes its parent span's
  `capsule`. With no parent, it takes the
  capsule whose hook runs it. An exported unit
  keeps its own.
- A start hook's pump and its steps now show
  their capsule in a trace.
- No-rpc size cap +43 B.

### `tinker.graph` prints erosion facts (ADR 0186)

`@tinkered/cli`: `tinker.graph` goes to format 4
(ADR 0186). Each op line ends with its tree, its
own weight, its depth, its reach and its
weight:

```text
order.place … tree{if(order.capture
  if(stock.reorder)) else(cart.hold)}
  own{4} depth{3} reach{3} weight{11}
```

- `tree`: the branches, callbacks and op calls
  of `run`, in code order.
- `weight`: SonarSource Cognitive Complexity.
  Each op the calls reach counts once: the
  depth of its first call, and its own tree at
  that depth.
- `own`: SonarSource Cognitive Complexity of
  the op's own tree alone. A call adds nothing,
  so `own` is never more than `weight`.
- `depth`: the deepest nesting, through calls.
- `reach`: how many other ops the calls reach,
  each once.
- A `copy` line names a subtree with an op call
  that is in two places or more.
- An `outside` line names each top-level folder
  with code outside `src/`, `cmds/` and
  `tinker/`: its files and lines of code. It
  shows with no op too: an app with code only
  in `lib/` now needs a `tinker.graph`.
- No graph rule reads these facts.
- Upgrade: a format 3 file is one finding. Run
  `tinker check --write` once, read the diff,
  and commit it.
- Upgrade: an app with no op now needs a
  `tinker.graph` too. Its root config files
  (`vite.config.ts`) give an `outside .` line.
  Run `tinker graph --write` and commit it.

`tinker/plain`: `Object.freeze(v)` reads as `v`,
as parens do. So
`const f = Object.freeze((x) => x + 1)` in a
`run` names `f`, and `f(2)` is a call by name
(ADR 0149).

`@tinkered/core`: the operation skill gets the
entry "a long run body": move each check to its
own operation, and name it in `depends`.

### tinker.graph: capsule lines (ADR 0187)

`@tinkered/cli`: `tinker.graph` has one line
per capsule. It joins format 4, which is not
released yet, so the format number stays 4.

```text
capsule mail.warm exports{held=mail.held}
  governs{} config{waitAtMost} hooks{start}
```

- `exports`: each key and the label of its
  unit.
- `governs`: the keys of `govern`. It is `*`
  for `governance: true`.
- `config` and `hooks`: their keys.
- An rpc or a remoteData that a capsule exports
  gets its own line, named by its path:
  `sea.api`.
- A remoteData gets two: `sea.board` and its
  wire, `sea.board.wire`.
- No graph rule reads them.
- Upgrade: run `tinker check --write` once,
  read the diff, and commit it.

### Skill core/performance: the first screen (#107)

easel's speed lessons, with its numbers. No
code changed.

- Measure one page load as one trace.
- Put the first data in the HTML: the server
  answers through `protocol.answer` and the
  same guards; a link wraps `ws.client`.
- Open the socket early (`connect: "eager"`,
  `socket`).
- Render while the scope starts;
  `pendingMs: 0` on a route with its own view.
- A heavy page loads as its own document.
- A new mistake: the first screen waits for
  the socket.

### Skill core/data: a read that cannot write (#110)

- To let other code read a root cell but never
  write it, export the cell from a capsule. No
  Core change.

### Skill core/testing: a pool of one (#111)

- Test with a db pool of one connection. A held
  transaction that waits on a second one hangs,
  and the test timeout finds it. No code change.

### Skill core/data: a run-time value is a key (#108)

- A value that changes at run time is a key of
  a read (`where({ room })`), not a capsule
  config. No Core change.

### Docs

- The root README covers three things: capsule
  patterns, the tinker CLI and performance.
  Start, upgrade, the packages and contributing
  move to `docs/`. The site home shows the same
  three parts, read from the README.

## 0.36.12

`ws.client` takes its socket from the app (#96).

- `socket`: makes each socket, in place of
  `new WebSocket(url)`. A page can open the
  socket before its app code loads, and hand
  it over.
- A socket that still opens waits for `open`.
  An open socket serves at once. A closed one
  is spent: the client asks once more.
- `connect: "eager"` opens the socket at the
  scope's start. `"lazy"` (the default) opens
  it at the first call.
- A socket that still opens now closes with
  the scope.

## 0.36.11

The page starts its scope and React at the same
time.

- `@tinkered/react`: the skill names the mistake
  "waiting for start before the first render".
  Pass the scope as `createScope` gives it. The
  provider waits for `ready` with React's `use`.
  A router's context takes it as
  `Scope.Starting`; a loader's `run` waits.
- Site, `/live` and the `/play` starter render
  at once. The guide's React page shows the new
  root.
- No code changed.

## 0.36.10

`tinker check` holds the page to a start-size
budget (ADR 0183).

- `@tinkered/cli`: a new stage, `budget`, after
  the graph. It builds each entry with the app's
  Vite config, writes no file, and sums the
  code that loads at start. A chunk that only an
  `import()` reaches does not count.
- `cmds/index.html` has 170 KB gzip by default.
  A cmd counts only when `tinker.json`
  `budgets` lists it, in minified bytes.
- Over the limit is `tinker/budget`. It names
  the size and the 3 biggest packages. Its fix
  is in the skill `core/performance`.
- Upgrade: an app whose page is over 170 KB
  lists it in `budgets`, with its limit and the
  reason. Today: template 140.3 KB, omarchy-mail
  174.1 KB, Hedl 253.6 KB.

## 0.36.9

A call's signal only stops its work (#86,
ADR 0182), and fixes and recipes from older
issues.

- `@tinkered/core`: a call with a `signal` and
  no `tags` writes its cells where its caller
  writes them, as `fetch` and Go's `context` do.
  Before, the writes stayed in the call's child
  session and were lost at its end.
  The child still owns the action, its session
  resources and its cleanup. An abort still
  seals its writes.
- `@tinkered/core`: such a call is a cancel
  scope, not a session. No `session` hook runs
  for it. A call with `tags` opens a session of
  its own, as before.
- Upgrade note: code that read a signal call's
  writes only inside that call sees them at the
  caller now. A workaround that wrote the root
  through `cell.atScope.controller` still works.
- Skills: the capsule and messaging skills drop
  the "signal run loses its writes" warning.
- `@tinkered/cli`: a new rule,
  `tinker/module-state` (#88). Code of an
  operation, a resource or a capsule that writes
  a module-level `let` or `var` is a finding.
  Every scope in the process shares that name.
  Upgrade note: an app with such code fails its
  graph stage once. The capsule skill has the fix.
- `@tinkered/cli`: a dep's `run` or `settle`
  handed on by name, `startViewTransition(flip.run)`,
  is a call of its op in the graph, not `?` (#80).
- `@tinkered/core`: an operation controller's
  `run` and `settle` are properties, not methods,
  so `typescript(unbound-method)` passes when one
  is handed on (#80). Types only.
- Skills: a resource read in a page needs
  `config: {}` (#84); the server runs
  `board.invalidate` after a change to what a read
  guard reads (#87); `z.lazy` builds a contract's
  schema at the first call (#103).

## 0.36.8

A new skill: `core/performance`.

- `@tinkered/core`: the skill shows how a page
  or a cmd loads a heavy library on first use:
  a resource whose factory calls `import()`.
  A server imports it at the top, so the cost
  lands at start, not in a request.
- Proof: the page fetches the library's file at
  the first run, once (Playwright). Hedl's
  start page JS is 253.1 KB this way, 298.1 KB
  with top imports. A cmd's `--help` with
  `typescript` behind a resource: 2 CPU
  samples, 61 with a top import.
- No code changed.

## 0.36.7

Skills and README examples write schemas with
`zod/mini` (ADR 0181).

- `@tinkered/core`: each skill example imports
  `zod/mini`. The rpc skill says why: a contract
  ships in the page, and Mini keeps only the
  checks it calls (template page JS -10.8%).
  It shows the chain-to-call mapping.
- It is advice, not a rule. No check refuses
  `zod`, and any Standard Schema still works.
  No code changed.

## 0.36.6

Three fixes from issues.

- `@tinkered/core`: in a capsule hook, `load` of a
  keyed cell now has the keyed controller's type:
  `set(member)`, `of`, `where`, `delete`, as
  `depends` gives in an operation (#100). It ran
  that way already; only the type said a list.
- `@tinkered/core`: an rpc call with a bad input
  rejects with `DataValidationFailed`. It threw
  at the call before (#102). A function that
  answers with a promise rejects, as Web IDL
  says. It is still no fault: `fault.is` is
  false, and nothing is sent.
- `@tinkered/cli`: `tinker check --no-tests`
  stops after the graph (#104). It skips the
  tests, their exits and each stage from
  outside. Clean, it exits 0, but it never
  prints OK. Use it before each commit when the
  tests are slow.
- `@tinkered/cli`: the graph names a remote
  board's member by the cell it holds, bare or
  through a capsule: `todoBoard.todos.where({})`
  reads `todo.list.where`, not `?` (#101). An rpc
  member is still named only through a capsule's
  export, as before.

## 0.36.5

`@tinkered/core`: on a board with a `load`, a write
in a request reaches the tabs only once the request
commits (#98, ADR 0180).

- A keyed write told the readers at once. They
  asked the store before its commit, and saw 0 of
  4 rows. A rollback still told them.
- Now a session holds each write to a key with a
  `load`. A `success` end puts them at the root,
  in order, as Rails' `after_commit` does. Any
  other end drops them.
- A write is held as its member, so two requests
  at once keep both rows.
- A cell with no `load` is the truth. Its write
  still reaches the root at once.

## 0.36.4

`@tinkered/bun`: a server's close no longer waits
on an open tab, and a call that did not run says so
(#64).

- `serve`'s close waited for ever while a tab held
  a socket: Bun's graceful `stop` waits on it.
  A blue/green swap then killed the process, and
  the tab's calls failed as `link`, `sent: true`.
- Now the close drains, as Go's `Shutdown` does.
  It stops the port, and runs each handler's new
  `close`: the socket handler ends its watches.
  The calls in flight answer, a new call gets 503,
  and then each socket closes with 1001.
- The tab reads a status of the socket other than
  404 (400, 429, 503) as `link`, `sent: false`:
  the server refused it before the run.
- A message posted while its socket closes no
  longer goes on it (WHATWG `send()` drops it
  with no error). Its call ends as `link`,
  `sent: false`.
- A bytes POST keeps its rule: a status other than
  404 is `sent: true`, as a 500 may come after
  the run.

## 0.36.3

`@tinkered/cli`: a mark line says a value inside
a value (#97, ADR 0178 point 3).

- A marker's value with an object in an object,
  or an object in a list, gave `from{?} set{?}`.
- Now each literal is one part, named by its
  path: `set.status{open}`,
  `from.0.live{false}`.
- An empty object gives `set{}`.
- `as const` or `satisfies` beside a value does
  not hide the value.
- A value from a name, such as `from: holder`,
  still gives `?`.
- An app with such a marker runs
  `tinker graph --write` once.

## 0.36.2

`@tinkered/cli`: `tinker check` starts a stage
from outside, by name (#97, ADR 0179).

- `tinker.json` lists the commands:
  `{ "stages": ["easel-world"] }`.
- A name is a command in `node_modules/.bin`.
- The check starts each one once its own stages
  are clean. A clean stage is on the `ran:` line.
- A stage reads `tinker.graph`. It exits 1 and
  prints one line per finding:
  `<path>:<line> <rule id> <what>`.
- The first stage with a finding fails the check
  by its name: `tinker check: easel-world failed.`
- A finding prints its fix from a skill section
  with its rule id, such as `[world/step]`.
- An app with no `stages` key gets no change.

## 0.36.1

`@tinkered/cli`: `tinker.graph` shows a marker as
a mark line (#97, ADR 0178).

- Each fact of a marker in the `tags` of an
  operation, a resource or a cell is one line:
  `mark queue.extend @easel/world#move to{kept}`.
- The name is where the marker is declared: a
  package's name, or a file of the app.
- The parts are the value: one part per key of
  an object. A value that is not a literal gives
  `?`.
- `tinker check` compares these lines to
  `tinker.graph`, as it does each line.
- An app with no marker gets no change in its
  file. The format stays 3.

## 0.36.0

`@tinkered/cli`: `tinker check` fails when a
test calls an operation, the call reaches an
exit, and no test reads the answer (ADR 0176).

- The finding is `tinker/exit`. It names the
  test line that called the operation:

  ```text
  src/issues/ops.server.ts:204 tinker/exit
  `issue.rename.do` answers `stale`, and no
  test reads the answer
  (tests/issues-feature.test.ts:240)
  ```

- A read is a get of one field of the answer,
  by code in a test file.
- `await op()` alone is no read.
  `toBeDefined()` alone is no read.
- One finding per operation and exit. One read
  in any test clears it.
- Upgrade: run `tinker check`. For each read
  finding, read the answer in the test line it
  names: `expect(await op()).toEqual(...)`.
- Under the check, a test's answer is a
  `Proxy`. `structuredClone` and
  `postMessage` throw on it.
- Minor bump: an app's check that passed on
  0.35 can fail on 0.36.

Not judged:

- an answer that is a plain value: a void, a
  boolean, a number or a string;
- a run inside another operation of the graph
  (its caller's answer is judged);
- a lifecycle hook, such as `onSuccess`;
- an exit that only page tests call.

`@tinkered/core`: the testing skill says it: a
test reads the answer of each call.

## 0.35.6

`@tinkered/core`: a marker is a tag made with
`on` (#97, ADR 0177).

- `tag({ label, on: ["operation"] })` makes a
  marker. Its fact fits the `tags` of the unit
  kinds that `on` names: `operation`, `resource`,
  `data`.
- Any other unit kind refuses it by type. So does
  the `tags` of a scope, a session, a call, a
  namespace and a capsule.
- A marker has no `required`, `optional`, `all`
  or `controller`: no `depends` and no `config`
  takes it.
- A hook reads it by identity:
  `each.tag === marker`.
- New types: `Tag.On`, `Tag.Marker`, `Tag.Mark`,
  `Tag.Facts`. `Tag.Bindings` now refuses a
  marker's fact.
- Types only. Core's size does not change.
- The CLI does not print a marker yet.

Releases 0.35.3, 0.35.4 and 0.35.5 did not reach
npm: the mutation lane of `@tinkered/bun` was at
84.93, under its floor of 85 (#93). This release
has their changes, and two tests that the lane
lacked.

## 0.35.5

`@tinkered/cli`: a unit made from a spread of
another unit is a finding (#91).

- `tinker/unit-spread`: `tinker check` prints each
  operation, resource or capsule made from a
  spread of a unit, or of one of its fields, such
  as `...route.depends`. It names the unit it
  copies.
- The copy is a second unit with the first one's
  code. No graph line says the two share it.

`@tinkered/core`: a new skill, `core/slots`.

- "Strategy and Decorator": the cmd picks a
  backend by env and fills a slot. A keyed
  resource wraps the backend, keyed by it.
- It is the fix that `tinker/unit-spread` prints.

## 0.35.4

`@tinkered/core`: a keyed resource's read in a
tag slot is typed as its reader (#91).

- At run time, a keyed read in a tag slot reaches
  the operation as its reader. The types called it
  `Data.Built<T>`, so `.get()` failed `tsc`.
- `Scope.Held` now lists `Data.Built`. A tag typed
  `tag<Data.Built<T>>` gives the reader in `run`.
- Types only: no byte of run-time code changes.

## 0.35.3

`@tinkered/bun`: a reply no longer hangs when its
handler answers after an `await` and leaves the
body unread (#92).

- `serve` reads the rest of an unread body before
  the reply goes out. It stopped the copy's pipe
  with an abort, and the pipe then waited for a
  chunk that no one would read.
- Now it errors the copy, so the pipe gives the
  body back at once.
- A body over `maxBody` that the handler answers
  with its own 413 gets that 413 again, as on
  0.34.7.

## 0.35.2

`@tinkered/cli`: a new check rule,
`tinker/loose-watch` (#83, Duke 2026-11-28:
"Rule + recipes").

- The graph stage prints each `watch` of a Core
  reader outside an operation, a resource or a
  capsule. No unit owns it, so no scope ends it.
- A watch of a `remoteData` part names the part.
  Its fix points to the data skill's prefetch
  recipe.
- Any other watch points to the capsule skill's
  "A foreign callback lives in a capsule".
- Hedl, tinker-app and acountee: 0 findings.

## 0.35.1

`@tinkered/core` skills: a recipe to show a
remote part with no empty frame first (#83, Duke
2026-11-28: "not primitive problem but rather the
receipe"). No code change.

- The data skill, "Hold a remote part before the
  page reads it": a keyed resource gives the page
  a `kind` (`loading`, `ready`, `fault`), and a
  capsule holds the part ahead of time.
- A build alone does not keep a part in use: the
  holder watches each read and `defer`s the stop.
- The rpc skill points to it.

## 0.35.0

`@tinkered/cli`: `tinker check` compares the
writes of each exit with a committed file,
`tinker.effects` (ADR 0175).

- Upgrade: run `tinker check --write` once and
  commit `tinker.effects`.
- Until then, an app whose tests reach exits
  gets one finding: it has no `tinker.effects`.
- A write set is the cells one run of an exit
  wrote, with the writes of each op it ran.
- The file has one line per operation, exit and
  write set: `issue.rename.do stale writes{}`.
- A new stage runs after the exits stage. Each
  operation and exit whose write sets differ
  from the file is one `tinker/effect` finding.
- So a change to what an exit writes is a
  finding, even when no test checks that write.
- New flag: `tinker check --write` writes
  `tinker.graph` and `tinker.effects`, once the
  tests pass. A plain check never writes.

`@tinkered/cli`: a new command, `tinker pins`,
names each graph fact that no test pins
(ADR 0173).

- The command:
  `tinker pins [root] [--since <ref>] [--json]`.
- It puts in one mutant at a time: a fault put
  in on purpose, at a fact the graph states. It runs only the test files
  that reached that fact.
- A green run leaves the mutant live.
- It prints facts. It never fails a check: it
  exits 0 when it ran, with live mutants or none.
- It exits 1 only when it cannot run.
- It sees only a test whose scope lists the
  `exits` capsule. Another scope gets no trace
  and no fault.
- `--since <ref>` keeps the ops whose lines
  changed since `<ref>`.
- `--json` prints the same facts as one object.

`@tinkered/core`: the testing skill teaches the
`tinker/effect` rule. Do not delete an assert and
write the file again to make a finding go away.

## 0.34.22

`@tinkered/core`: a graceful close hook can run
ops before `next()` (#78, Duke picked A).

- Before, a close hook's `run` raised `Disposed`,
  and the close still said `success`.
- Now the run enters as the hook's own work, as a
  Go `Shutdown` hook or a Spring `@PreDestroy` does.
- After `next()` it raises `Disposed`, as before.
- On a forced close it raises `Disposed`: a forced
  close stops work now (ADR 0028).
- A call from outside the hook stays refused.

`@tinkered/core`: in a graceful close, a live
run's `settle` is running work, as its `run` is
(#81).

- Before, such a `settle` was refused with
  `Disposed`, unless some capsule had a `run` hook.
  A run hook must not change what a call may do.
- The pass is bound to the run's own scope. A call
  into another closing scope stays refused.

## 0.34.21

`@tinkered/cli`: a capsule hook gets a line in
`tinker.graph` (#72, Duke picked A). The file
format goes to 3.

- The line shape:
  `hook <capsule>#<hook> reads{} writes{}
  runs{} wraps{} uses{}`, after the view lines.
- It names what the hook touches through Core:
  a `load` or `controller` call, a `run` or
  `settle`, each `event.is(op)`, and each
  resource a `load` builds (`uses`).
- `?` marks an op or a unit the graph cannot
  name, or a `run` handed on as a value.
- A hook that touches no unit gives no line.
- An app with a format 2 file gets one finding:
  run `tinker graph --write` once, read the
  diff, and commit it.

`@tinkered/core`: the rpc skill has a recipe,
"A guard that needs a backend" (#65). A guard
op has `depends` on a store, and the auth
service is a backend capsule in an op slot.

## 0.34.20

`@tinkered/cli`: a `kind: string` data field
reaches the plain return (#74).

- The `exits` capsule writes the `kind` of a
  run's answer. When an op answers data with a
  `kind: string` field, that kind is not an exit
  the op declares. The gate now counts such a
  line as the op's `value` exit.
- A kind the op declares still needs its own
  test: an undeclared kind never reaches it.

## 0.34.19

`@tinkered/core`: three skills of known
patterns as capsules (Duke, pattern recipes).

- `core/resilience`: a `throttler` capsule fills
  the backend's `throttle` op slot
  (`smtpMail({ throttle: throttler.runner })`);
  retry with backoff, circuit breaker, bulkhead.
- `core/messaging`: a queue with a start-hook
  pump and a dead letter, listeners in a list
  slot, a wire tap in a `run` hook.
- `core/server`: `serve`, a `routes` capsule with
  feature tables and guards in list slots.
- `tinker skill load @tinkered/core#core/<name>`
  serves each one.

## 0.34.18

`@tinkered/cli`: a loop over a list slot names
the slot (#71).

- A use of an op slot dep that the graph cannot
  follow, such as `for (const each of on)` over
  `listener.all`, gives `calls{slot:signup.on}`,
  not `calls{?}`. The dep can run only the
  slot's ops. `faults` keeps `?`.
- `@tinkered/core` capsule skill: a run with a
  `signal` writes its own session; use
  `cell.atScope.controller` to write the root.

## 0.34.17

A foreign callback lives in a capsule (#70,
Duke's comment).

- `@tinkered/core` capsule skill: the pattern
  "A foreign callback lives in a capsule". A
  `MessagePort` listener is written in place in
  the `start` hook and enters a run with the
  hook's `run`; `closing` takes it off.
- `@tinkered/cli`: `tinker/plain` passes a
  function in a list written in place in a
  library call's options:
  `Bun.build({ plugins: [{ setup() {} }] })`.
  Before, only objects counted. A named plugin
  in the list still fails.

## 0.34.16

An adapter is a backend capsule in an op slot
(#67, Duke's pick).

- `@tinkered/core` capsule skill: the pattern
  "An adapter is a backend capsule in an op
  slot", with a mail example. A backend
  capsule's operation fills the app capsule's
  slot: `mail({ backend: queuedMail.deliver })`.
- New common mistake: an adapter as
  `{ key: fn }` in a tag.
- `@tinkered/cli`: `tinker/plain` says
  "a plain function in an object, `{ key: fn }`"
  for a function in an object value (not in a
  call's options). Its fix is that section.
- `tinker/plain` stays as strict as before.

## 0.34.15

`@tinkered/cli`: the graph names a call through
a capsule export or an op slot (#69).

- An op or a cell a capsule exports is named
  as its import is: `depends: { send: mail.send }`
  gives `calls{mail.send}`, not `calls{?}`.
- A call of the op a tag holds (an op slot,
  ADR 0151) gives `calls{slot:<tag label>}` and
  `faults{?}`. Before, it gave `calls{?}`.
- A graph rule cannot prove a `slot:` call, as
  with `?`: the finding names the slot.
- An app with such an op gets a `tinker/graph`
  finding on its line: run `tinker graph --write`.

## 0.34.14

`@tinkered/cli`: the graph check compares
parts by name (#68).

- A line that lacks a part, or has one more,
  is one difference for that part. Before, a
  missing part shifted each later part, so the
  check named each of them.
- A part only the file has reads
  `no <name>, tinker.graph says <part>`.

## 0.34.13

`@tinkered/cli`: `tinker.graph` names its format;
an old file is one finding (#68).

- `tinker graph --write` writes
  `# tinker.graph 2` as the first line.
  `tinker graph` prints no format line.
- A file of another format, or with no format
  line (format 1, up to 0.34.12), is one
  finding: run `tinker graph --write`, read the
  diff, and commit it. Before, each line was a
  finding (1374 in one app).
- A change to the line shape raises the format,
  with a line here that names the shape.
- An app that reads `tinker.graph` skips the
  lines that start with `#`.

## 0.34.12

`@tinkered/bun`: `serve` takes a `hostname`
(#63).

- `serve({ port, hostname: "127.0.0.1" })`
  listens only on that address (Node's
  `listen(port, host)`, Bun's `hostname`).
- Unset, it listens on every interface, as
  before.
- The `url` cell and the
  `tinker: listening on <url>` line name the
  address.

## 0.34.11

`@tinkered/bun`: a 413 behind a proxy
reaches the client as 413, not 502 (#61).

- Before, `serve` closed the connection
  with the body still unread. The socket
  then reset, and a proxy that was still
  sending the body answered 502.
- Bun's own 413 (past `maxRequestBodySize`)
  did the same. Now each cap is `serve`'s:
  Bun's limit is out of the way.
- Now a reply that leaves the body unread
  waits: `serve` reads the rest and drops
  it, then sends the reply (nginx's
  lingering close, RFC 9112 9.6).
- The connection then stays open.
- `serve` reads for up to 30 s. Past that,
  the reply closes the connection, as
  before.

`@tinkered/bun`: the socket compresses
large frames (#62).

- A client that offers permessage-deflate
  gets it: one shared compressor, no
  context kept between frames.
- A frame of 1 KiB or more goes compressed.
  A smaller one goes as is.

## 0.34.10

`@tinkered/cli`: a view line for each React
view (#58).

- `tinker graph` adds a line for each top-level
  declaration that calls `useData` or `useRun`
  from `@tinkered/react`:
  `view src/home/home.tsx#SignIn reads{…} runs{…}`.
- `reads` and `runs` use the op line's words.
  A first argument the graph cannot name is `?`.
- Only a named import counts. A custom hook gets
  its own line; a component that calls it gets
  none.

`@tinkered/cli`: each op line lists the faults
its rpc calls can end with (#60).

- `faults{…}` follows `exits{…}`: each fault of
  Core's `Fault` set, for a call of a named
  contract member. The set is read from Core's
  own type.
- A `?` in `calls{}` gives `faults{?}`.

Each op line gets a new part, so a committed
`tinker.graph` needs `tinker graph --write`
once after the upgrade.

## 0.34.9

`@tinkered/core`: `api.contracts` is the
object given to `rpc()` (#54).

- Before, the type said `contracts`, but the
  value was `undefined`.
- Now each address's `input` and `output`
  schemas are on `api.contracts[address]`.
- `rpc()` refuses an address named `contracts`,
  `receive`, `addresses` or `uploads`: the
  handle's own members. `remoteData` refuses
  them as cell names, with its own message.

`@tinkered/core`: `DataValidationFailed`'s type
names both payloads (#55).

- A parse gives `{ label, cause }`. An rpc
  call's input check gives `{ address, issues }`.
- Narrow with `"label" in error.payload`.
- Types only: no byte changed.

`@tinkered/core`: a keyed resource watch on a
closed scope raises `Disposed`, also while
another reader watches the entry (bug 18).

`@tinkered/cli`: the graph names more, and a
rule can select by resource (#56, #59).

- Each graph line ends in `uses{…}`: the
  resources an op's `depends` names.
- A graph rule selects ops by `writes` or by
  `uses` (ADR 0167, amended).
- The graph names a capsule's rpc contract
  member and an `atScope` controller, in place
  of `?`.

## 0.34.8

`@tinkered/bun`: a reply that leaves the
request body unread closes the connection.

- Before, a handler that answered before it read
  the body kept the connection open. The client
  went on sending, and a graceful `stop()` could
  wait on it.
- Now `serve` adds `connection: close` to a
  handler's reply, and to its own 404 and 413,
  when the body was not read to its end.
- `ws.server`'s bytes POST does the same, also
  on a bare `Bun.serve` host.
- A body read to its end keeps the connection
  open.

`@tinkered/react`: `useData` stays quiet when
its scope closes.

- Before, a scope that closed between React's
  commit and its subscribe threw `Disposed`
  from the subscribe.
- After a close, a written cell reads its
  initial value again (ADR 0069). React saw
  that as a change and rendered again, and the
  render threw `Disposed`.
- Now a subscribe on a closed scope takes no
  subscription, and `useData` keeps the last
  value it read while the scope was open.
- A render after the close still throws
  `Disposed` (ADR 0144 d3).

`@tinkered/core`: a keyed watch on a closed
scope throws `Disposed` and leaves no part.

- Before, a refused watch left its part, and
  the next `where` gave back the same reader.
- Before, a new part's watch on a closed scope
  threw nothing when another part was watched.
  On a `remoteData` board it asked the server.
- The no-rpc size cap is 23,457 B, up 10 B for
  this check (Duke 2026-11-24).
- The core/rpc skill says a read guard also
  gets one member by its whole key
  (ADR 0138 d11).

## 0.34.7

`@tinkered/bun`: each handler reads a body
up to its own `maxBody`, 1 MiB when unset
(#57).

- Before, `serve` set one limit for the server:
  the largest `maxBody`. So one 16 MiB
  `bytes()` key let every route read 16 MiB.
- Now a read past the handler's own `maxBody`
  fails, by Content-Length or by count.
  `serve` answers 413 and closes the connection.
- A `bytes()` key still takes its own max.
- The largest `maxBody` is still Bun's
  `maxRequestBodySize`, the server backstop.
- A handler with a body gets a copy of the
  request. Its `server.requestIP`, `timeout`
  and `upgrade` still take that copy.

`@tinkered/core`: no API change.

- A member ask's fault now puts its part in
  fault (bug 17, ADR 0139 d4).
- Before, one member refused showed the fault
  in `board.faults`, but the part stayed
  `ready`.

## 0.34.6

`@tinkered/core`: no API change. A stream
call keeps its `signal` and `tags` for its
stream (ADR 0169), as `fetch` does.

- A stream call with a `signal` or `tags`
  answers at once. Before, a stream run here
  never answered.
- A remote stream with a `signal` or `tags`
  reads every value. Before, it was cut when
  the call answered.
- The caller's signal ends the stream clean,
  as a break does.
- The call's tags bind the stream's own run
  and its lifecycle hooks.
- A signal that already aborted starts
  nothing.

## 0.34.5

`@tinkered/cli`: `tinker.json` takes
`graph.rules`, and `tinker check` tests them
(ADR 0167).

- A graph rule says: each op that writes these
  cells must call this op.
- The graph stage reports each op that breaks
  a rule as `tinker/graph-rule`.
- A `?` in `calls{}` on the way is a finding:
  the rule cannot be proved.
- `except` names an op, with its reason.

`@tinkered/core`: no API change.

- The core/operation skill has a section
  "one check written in two operations".
- It says: read `tinker.graph` before you write
  a check, and call the op that already makes it.

## 0.34.4

`@tinkered/core`: no API change.

- Core's hot run path is back under its
  bytecode budget.
- A plain op and a plain run are 2-5% faster
  in the bench.
- A capsule check now also guards an `ns` call
  made after its run closed.

## 0.34.3

`@tinkered/bun`: a ws stop in the same frame
as its watch now ends the watch.

- Before, the server kept a watch's stop only
  after its session opened.
  A stop sent in the same frame found nothing.
  The server stream ran until the socket closed.
- Now the stop is kept at once.
  A watch stopped before it starts runs nothing.
- A watch now counts toward `maxWatches`
  from the moment it arrives.

## 0.34.2

`@tinkered/entry`: `http.request` puts its
attributes on its own span (ADR 0058).

- Before, it opened a second span by hand,
  `http GET /path`, only to hold the method, the
  path and the status.
- Now `http.request`'s own span holds
  `http.request.method`, `url.path` and
  `http.response.status_code`. A trace has one
  span less per request.

## 0.34.1

`closed` now follows a start's first cause, as
`settled` does (ADR 0165 d2).

- Before, a `close()` during start, then a start
  error, gave `settled` cancelled but `closed`
  failed, with the error in `teardownErrors`.
- Now both report cancelled, and the late error
  is dropped.
- A start error that comes after a start timeout
  is also left out of `teardownErrors`.

## 0.34.0

A start's first cause now wins, and `settled` is
the twin of `ready` (ADR 0165).

- New: `scope.settled`, a promise that never
  rejects. It resolves to
  `{ status: "success", handle }`,
  `{ status: "cancelled", reason }` or
  `{ status: "failed", error }`.
- The first event that ends a start wins: a stop
  signal, a start hook's throw, a start timeout,
  or a `close()`. `ready` rejects with it, and
  `settled` names it. A later error is dropped.
  Before, the last event won (bug 3).
- Breaking: the handle's `settled()` is now
  `idle()`. Same behavior: it waits until the
  scope's in-flight work ends. Rename each call.

## 0.33.0

`remoteData` drops its old keyed board (ADR 0135;
Duke 2026-11-20 14:13: "During that journey,
we'll clean outdate, old deadcode").

- Breaking: `remoteData(cells, { config })` is
  gone. A board takes its cells only. A board
  read by part uses keyed cells (ADR 0136 to
  0138).
- Breaking: `board({ serve: true, fill })` is
  gone.
- Breaking: `transport.lifecycle` drops `isOwn`
  and `parts`. It gives `refuse`, `isRefused`,
  `runOf`, `hooksOf` and `runHooks` only.

## 0.32.5

A remote part whose last reader leaves while its
stream opens now ends that stream.

- Before, the stop signal fired during the open,
  before the stream listened for it. So the
  server stream stayed open until the root
  scope closed.
- Now the stream checks the signal once it
  opens, and ends at once if it already fired.

## 0.32.4

The bun client no longer opens a stray socket
after a drop.

- Before, a drop (a close or a `reset`) emptied
  the unsent messages, but the tick already
  scheduled still ran. With nothing to send, it
  opened a new socket that stayed open until the
  scope closed.
- Now a tick with nothing to send opens no socket.

## 0.32.3

Tests only: no code changes (ADR 0032 d2).

- A new React test pins that `useRun` does not
  render a hidden view when its run ends. The
  show then renders the latest state.

## 0.32.2

A `close()` after a failed build's dependency
is released now resolves (ADR 0063, ADR 0027).

- Before, the failed instance still held its
  dependency but had lost its edges. So the
  dependency's release waited for it forever,
  and the close that joins that release hung.
- Now a failed instance keeps its edges: the
  release ends it first, then the dependency.

## 0.32.1

A keyed resource whose source settles after the
scope closed no longer throws an unhandled
`Disposed` (ADR 0157).

- Before, the parked read woke after the close,
  read its source, and got `Disposed`, which
  nobody caught.
- Now a source that settles after the close
  wakes nothing.

## 0.32.0

A watch of `board.status(read)` now holds the
read's part, as a reader of the part does
(ADR 0164).

- Before, only a value read asked the server. A
  page that showed "loading" from the status
  alone, and read the value after `ready`,
  waited forever.
- Now the first holder asks, status or value.
  They share one ask. The part leaves with its
  last holder.
- The first holder hears `pending`, then
  `ready` or `fault`. A part that rides a ready
  part is `ready` at once.
- `get()` of a status is still a peek: it holds
  nothing.

## 0.31.17

A `ScopeProvider create` inside a `<Suspense>`
keeps its root under StrictMode (ADR 0031
amended).

- Before, each time the Suspense showed its
  content again, StrictMode replayed the effect:
  the root closed and a new one started, so a
  `SessionProvider` below it lost its data and
  the child suspended again, forever.
- Now a replay after the children rendered takes
  the same root back.
- A change you may see: on unmount, a rendered
  owned root closes one microtask later.

## 0.31.16

`await invalidate` on a refused keyed part waits
for its new answer (bug 12, ADR 0147; Duke
2026-11-19, option A).

- Before, it returned before any ask, while the
  part still showed its old fault.
- Now it ends with the reopened stream's first
  value or fault, or when the part leaves.

## 0.31.15

A session handle that leaked out of its body
refuses calls once the body ended (bug 9,
ADR 0071).

- Before, in a graceful root close, a session's
  body could end while its owned work still ran.
  A handle that leaked out of the body still took
  `onClose`, `resolve` and `controller` then.
- Now those calls throw `Disposed` once the body
  ended, with or without `session` hooks.
- Work the session still owns keeps running, as
  a graceful close says (ADR 0028).
- Core's size caps rose (Duke, 2026-11-20): no-rpc
  to 23,256 B, with rpc to 35,136 B.

## 0.31.14

A key the server refuses stops asking until you
`invalidate` it, and `invalidate` takes plain
keys (bug 13, ADR 0140 and ADR 0137 amended;
Duke 2026-11-19, option B).

- Any fault but `link` ends asking, for every
  key: `refused`, `invalid`, `failed`,
  `missing`, `encode`, `decode`.
- A change you may see: a plain key that got
  `failed` or `missing` used to open its stream
  again with back-off. Now it waits.
- A `link` fault still opens again with
  back-off.
- `invalidate` takes plain keys:
  `board.invalidate({ notes: {} })` wakes a
  refused plain key. It resolves on the new
  value or fault.
- An `invalidate` sent while the stream opens is
  kept: if that open ends on a fault, the stream
  opens once more.
- On a definition keyed by parameter, it wakes
  every parameter's refused entry.

## 0.31.13

React's tests now catch more mistakes, and
three dead checks are gone. No behavior change.

- Since ADR 0144, each provider remounts its
  subtree when its scope changes. So the scope
  checks in `SessionProvider`, `useResource` and
  `useRun` could never fire; they are removed.
- New tests cover `<Activity>` hide and show,
  late builds dropped by a refetch, a reset's
  new key, server renders, cell swaps, and
  `NoProvider` for every hook.
- React's mutation lane runs with a 60 s Stryker
  timeout and an 8 s per-test timeout; it scores
  88.5% on kills alone.

## 0.31.12

A `SessionProvider` inside a `<Suspense>` no
longer builds and closes its session in a loop
under StrictMode (ADR 0031).

- Before, each time the Suspense showed its
  content again, StrictMode replayed the
  provider's effect. It closed the session and
  opened a new one with no data, so the child
  suspended again, forever.
- Now a replay after the children rendered
  takes the same session back. The children keep
  their data.
- A change you may see: on unmount, the session
  closes one microtask later (it used to close
  in the effect's cleanup).

## 0.31.11

A keyed resource's readers share one entry
after its last watcher leaves and comes back
(bug 1, ADR 0150, ADR 0157).

- The entry still leaves its map when its last
  watcher leaves.
- Before, a reader that still held that entry
  could watch it again, and the next reader of
  the key built a second entry, with no change.
  Under StrictMode, or when a page swap kept a
  reader of the key, each source change then
  built the key twice.
- Now a watch of a dropped entry joins the key's
  live entry, or puts the dropped one back when
  the key has none. A read of it goes to the
  live entry too.
- So readers share one entry, a read with no
  change builds nothing, and an end runs before
  the next build of its key.

## 0.31.10

`useRun` keeps its latest state across a
Suspense hide and show, and fires its callbacks
once per run (bugs 15 and 16, ADR 0032).

- Before, a Suspense hide and show cleared a
  running run to `idle`.
- Before, `onSuccess` and `onError` never fired
  when the run ended while hidden or after the
  component unmounted.
- Now a show keeps the latest state, and each
  run fires its callbacks once. React state is
  still not written after an unmount.
- A change you may see (Duke agreed, 2026-11-19):
  under StrictMode, a replay keeps the run's
  state (was `idle`).
- A change you may see (Duke agreed, 2026-11-19):
  switching the provider
  remounts the subtree (ADR 0144), so the old
  run's callbacks now fire, as after an unmount.
  Changing the operation still drops the old
  run's callbacks.

## 0.31.9

Your own signal ends a remote stream clean, not
`failed` (bug 14, ADR 0133).

- Before, a caller's own `signal` that stopped a
  remote stream made it end `failed`, with a bug
  log on the server.
- Now a stream ends clean when its own session
  stopped it (memory and ws).
- An `AbortError` the caller did not cause (for
  example from a `meta` op) still ends `failed`.

## 0.31.8

A late answer no longer wakes a waiting keyed
part (bug 11, ADR 0139).

- A part the server refused waits for a trigger
  (`invalidate`, `refetchInterval`).
- Before, a late answer for it turned it
  `ready` with no stream, so later changes
  never reached it.
- Before, a broken link on a waiting part never
  healed.
- Now a late answer leaves a waiting part, and
  the parts that ride it, in their fault. So
  does an answer for a live part that holds it.
- Of late answers, only a broken link wakes it:
  it shows `link` and opens again with back-off.

## 0.31.7

A call stopped by its own signal fires its
`ctx.closing` too (bug 10, ADR 0104, ADR 0090).

- Before, a call signal aborted `ctx.signal`
  but not `ctx.closing`.
- So a session resource that ends its waits
  from `ctx.closing` kept the call pending
  until the root closed.
- Now the stop fires the closing signal first,
  then aborts `ctx.signal`. The call ends.

## 0.31.6

A root close called from a session's defer runs
the capsule close hook, and the first close's
mode wins (bug 8, ADR 0104, ADR 0029).

- Before, the root saw that close as re-entrant.
  It skipped the capsule close hook and closed
  forced.
- So a hook never ran (sync never ended its
  streams), and an app's graceful close turned
  forced: resources ended `cancelled`.
- Now the first root close always runs the close
  hook, once. A later close joins it, so its
  mode wins.
- A close called from inside a defer still gets
  an answer at once.

## 0.31.5

`close()` resolves after two resources read
each other (bug 7, ADR 0027).

- A reads B and B reads A: the resolve raises
  `CircularResource`, as before.
- Before, each failed instance held the other,
  so `close()` never resolved.
- Now a read of a resource still in its own
  build makes no hold. The close resolves.

## 0.31.4

A good build after a failed one ends as the
release or the close says (bug 6, ADR 0063).

- A resource whose sync build throws, then
  builds well on the next resolve, used to end
  that good build `failed` at its release or
  close.
- Now each build's ends run with that build's
  end: the failed build's with `failed`, the
  good build's with `released` or the close's
  status.
- Two failed builds each keep their own error.
- The sync and the async close share one path.
  An async close now runs sync ends in one job,
  in the same order.

## 0.31.3

A keyed resource read held past its scope's
close no longer builds (bug 2, ADR 0157).

- A held reader that reads or subscribes after
  the scope closed throws `Disposed` first.
- Before, it built once more, and that build's
  end never ran.
- A held resource read after the close already
  threw `Disposed`; a keyed one now does too.

## 0.31.2

A cell's `eq` that throws no longer stops
every watcher in the process (bug 5, ADR 0152).

- Before, an `eq` that threw while a write told
  its watchers left the round on. After that,
  no watcher in the process heard a write.
- Now that throw ends the round, as a watcher's
  throw does. The write throws the error.
  Later writes are heard again.
- A throw from the `eq` of a write you make
  inside a watcher still only fails that write.
  A watcher may catch it; its round goes on.
- A cell with no `eq` of its own runs the same
  write code as before.

## 0.31.1

A ws call failed as not sent is not sent later
(bug 4, ADR 0141).

- In `@tinkered/bun/client`, a link that closes
  before the next tick fails each waiting call
  as `link`, `sent: false`.
- Before, the call's frame stayed in the buffer.
  The tick then sent it on a new socket,
  and the server ran it.
- Now the close drops the frames not yet sent.
  So `sent: false` means the server never got it.
  A call sent again on `sent: false` runs once.

## 0.31.0

`tinker graph` prints facts, and `tinker check`
flags a plain in-app link (ADR 0161).

- `tinker graph [root]` prints one line per
  operation: its exits, and what its `run`
  reads, writes and calls, each by label.
  `--write` writes `tinker.graph`.
- `tinker check` has a new stage, `graph`. Each
  line that differs from `tinker.graph` is a
  `tinker/graph` finding.
- The graph is facts only, one line per op. A
  `?` in a set means the graph could not see.
- `tinker check` has a new rule, `tinker/link`.
  A plain `<a href>` to an app page is a
  finding. A server path takes
  `rel="external"`.
- `apps/site` commits its `tinker.graph`.

## 0.30.1

A page build refuses server code, and app code
has no barrel (ADR 0160).

- `pageGuard()` from `@tinkered/cli/vite`: a
  Vite plugin for the page build. It refuses an
  import of a `.server.` file, a `bun:` or
  `node:` name, `@tinkered/entry`, or
  `@tinkered/bun` other than `/client`. The
  error names the import and its file.
- `tinker check` has a new rule,
  `tinker/barrel`. A file in `src/` or `cmds/`
  exports only what it declares.
- The skills no longer teach a feature door.
- `apps/site` has no barrel.
- `vite-plus` is an optional peer of
  `@tinkered/cli`.

## 0.30.0

A span says its session and its exit (ADR 0162).
A devtools capsule needs only the hooks and a tap.

- With a tap on, each span opened in a session
  carries `attributes["session.id"]`: a number
  per root, the innermost session's. Root spans
  carry none. An exporter writes it as a string
  and adds a name for the root.
- `Scope.Handle.id` reads that id. A `session`
  hook reads `handle.id` at open and at close.
- An operation span that ends `ok` carries
  `attributes["tinker.exit"]`: the answer's
  `kind`, or `"refused"` for a refusal. A plain
  value carries none.
- No tap, no work. With a tap on, a run is 1.2%
  to 2.0% slower (Duke accepted it).
- The Core size cap rose by 64 B, to 23232 B.

## 0.29.3

A page cannot import `@tinkered/entry/cmd` or
`@tinkered/entry/server` by mistake.

- Both entries get a `browser` export condition.
  It points to an empty file.
- A page build that imports a value from them
  fails at that name.
- A page that loads one anyway stops with
  `BackendInPage`.
- `import type` still works.
- Bun and Node get the same code as before.

## 0.29.2

`@tinkered/entry` gets its code, moved from the
template's `tinker/` base. An app gets it by
version, not by copy. The names and behavior are
the template's, with one change in `routes`.

- `@tinkered/entry/cmd`: `defineMain`, `runMain`,
  `createMainHost`, `observeServerPanics`.
- A main that answers with no `closed` exits 1
  with `MainClosedMissing`.
- `runMain` and `createMainHost` take
  `defineMain(...)` as it is.
- `@tinkered/entry/server`: `routes`,
  `requestBody`, `backendStop`, `requestStop`,
  `http`, `httpRequest`, `httpBackend`, `health`,
  `baseVersion`, `abortReasons`, `Errors`,
  `isError`.
- `baseVersion` is the package's own version.
- The change: every reply after the first has
  its body cancelled. The `routes` capsule owns
  each cancel; the root's close waits for them.
- A cancel that fails is a warning in the root's
  log.

## 0.29.1

A new package, `@tinkered/entry`: the backend of
a Tinker app. This release sets it up. Its
entries are empty.

- `@tinkered/entry/cmd`: a command, a program
  with no port.
- `@tinkered/entry/server`: a server, a program
  that listens on a port.
- The code moves in from the template next. Then
  `@tinkered/bun` moves in as `@tinkered/entry/bun`.

## 0.29.0

`tinker check` can run the tests, and a test must
reach each exit of an operation (ADR 0159). An
app with no `tests` in `tinker.json` runs as
before.

- An exit is one way out of an operation: each
  `kind` of its answer, a refusal, or a plain
  return.
- `tinker.json` names the test command:
  `{ "tests": "bun run test" }`. The check then
  runs two more stages: tests, then exits.
- A declared exit that no test reached is a
  `tinker/exit` finding.
- New entry `@tinkered/cli/test`: the capsule
  `exits`. A server test scope lists
  `exits({ file: process.env.TINKER_EXITS })`.
- A page scope lists
  `exits({ store: localStorage })`. The exits go
  to the key `tinker.exits`, as counts. A setup
  file of the browser tests leaves them in
  `.tinker/exits/`.
- The gate reads `src` and `cmds`.

## 0.28.0

A keyed cell has one way to change a member
(ADR 0158). This release breaks code that says
`list.update(key, fn)`.

- A keyed controller has no `update`. Read the
  member, then `set` it:
  `list.set({ ...member, state })`.
- `set(member)` replaces the member with that key.
- The errors `MissingMember` and `KeyChanged` are
  gone.
- A plain cell keeps `update(fn)`.

## 0.27.2

No change to the packages. This release is the
first one that CI publishes `@tinkered/cli` to npm
with no token.

- `scripts/npm-setup.sh` works with npm 12. It
  runs outside the repo, and it sets trust only
  at a first publish.

## 0.27.1

Skill text only.

- The `core/rpc` skill has a new part, "Guard a
  call or a read": a start hook, `input.meta`,
  `input.refuse`, the tags it binds, and
  `board.part(input)` for the part of a read.

## 0.27.0

`derived` is now a `resource` with a `config`
(ADR 0157). This release breaks code that says
`derived`.

- `resource({ config, depends, factory })` is
  keyed by its config values. It builds again
  when a source changes.
- Move each `derived({ ... })` to it. The
  factory's second argument is `{ config }`:
  `(deps, c)` becomes `(deps, { config: c })`.
  A `derived` with no config takes `config: {}`.
- Each build is a span of kind `resource`.
- The factory also gets `defer`. An end runs
  before the next build, when the last reader
  leaves, and when the scope closes.
- An operation may name the read in `depends`.
- `WriteInDerived` is `WriteInRead`. Its payload
  names `resource`. A build that a source's
  change set off may now write a cell.
- The analyze rule `tinker/keyed-prop` is
  removed (ADR 0155 is withdrawn). A list reads
  once and passes each member to its item.
- `Data.Derived` is `Data.Built`. The namespace
  `Derived` is gone: see `Resource.Keyed` and
  `Resource.KeyedCtx`.

## 0.26.0

One command, and its check corrects the writer
(ADR 0156).

- `@tinkered/analyze` is now `@tinkered/cli`.
  Its bin is `tinker`.
- `tinker check` runs two stages: types (the
  app's `tsc`, the kind gate, the cast gate),
  then rules (Tinker's rules and the app's other
  lint). Only the first stage that fails prints.
- Each finding prints its fix: the `Right:` part
  of the skill section with its rule id.
- `tinker check: OK` and exit 0 is the only sign
  that the work is done. `--json` prints the same.
- `tinker skill list` and `tinker skill load`
  replace the two `intent` commands.
- `@tinkered/cli/config` exports `gates`.
  `@tinkered/cli/tsconfig.json` is the base
  config.
- New rule ids: `tinker/kind` and `tinker/cast`.
- An exception to a gate is a gap row: a
  `// tinker-gap: G<n>` marker now allows a gate
  finding and counts it. A `lint-disable`
  comment that turns a gate off is a finding.
  A marker never allows a `tsc` error.

To move an app:

- `bun add -d @tinkered/cli`, and remove
  `@tinkered/analyze`.
- Rename `tinker-analyze.json` to `tinker.json`.
- The lint plugin is `@tinkered/cli/lint`.
- Run `bun --bun tinker check`.

## 0.25.1

A list item reads its own member (ADR 0155).

- `@tinkered/analyze` has a new page rule,
  `tinker/keyed-prop`. A keyed part's list, or
  one member of it, passed as a JSX prop is a
  finding. Pass the key; the child reads
  `useData(part.of(key))`.
- The React skill states the rule.
- An app may see a new finding after the
  upgrade. Hedl has one.

## 0.25.0

Each backend owns its wire (ADR 0140 steps 2
and 3, ADR 0154). No change for an app that uses
`ws` or `memory`.

- Core keeps the meaning, in values: the faults,
  the route table, `meta`, one `renew`.
- The codec and the text envelope moved into
  each backend: `ws` and `memory`.
- `memory` still sends each value through the
  codec, so a test sees what the wire does.
- `watch` is required. A `remote` with no
  `watch` fails the start (`remote.watch`).
- The execution id is the call's own field,
  `execution`, not `meta.execution`. A hook's
  `meta` no longer has it.
- On the socket it still rides as `m.execution`.
  An open page and a new server agree.
- For a backend author: `transport` lost
  `sendInput`, `openInput`, `TextServe`,
  `TextStream`. A client's `send` and `open` take
  the call as a value and give a `Reply`.
- Core with rpc: 35,071 to 34,696 B gzip.

## 0.24.0

A client board can ask again on a clock, per keyed
cell (ADR 0139 decision 3). TanStack's name.

```ts
board({
  read: ws.client,
  refetchInterval: { tasks: 30_000 },
});
```

- Each part in use asks again whole, every 30 s.
- A cell left out never asks by time. That is the
  default, as in TanStack.
- The clock stops when the part's last reader
  leaves.
- A part that rides a wider part asks nothing on
  its own clock.
- A part that waits on a fault (`refused`,
  `invalid`) wakes on it.

## 0.23.1

A cell write is a little faster. No API change.

- A watcher that throws is caught at the watcher
  loop, not around each write.
- The `WriteInDerived` check stays in the write;
  its error is built outside it.
- One cell, one watcher, 4M writes: 81 to 80 ns
  per write. 0.21.1 took 75 ns.
- The rest is the catch that keeps a throwing
  watcher safe. Vue and Preact pay it too.

## 0.23.0

A keyed read can name a window: an order and a
limit (ADR 0139 decision 2). The store sorts and
cuts. Core does not.

```ts
useData(board.tasks.where(
  { project },
  { order: "-created", limit: 50 },
));
```

- The board's `load` gets the part and the window
  as one input. A window it does not take is
  refused.
- A window keeps the store's order. Its members go
  in the one cell, so `of(key)` sees them.
- A signal in the part asks the whole window
  again. `invalidate` of the part asks each window.
- A window does not ride a whole part, and a whole
  part does not ride a window.
- A new window starts `pending`, with no rows.
- A board with no `load` fails a window (`failed`):
  nothing sorts.

### Size

- Core cap 23,040 B (+192), with rpc 35,072 B
  (+256).

## 0.22.0

A unit that depends on a slot tag now gets what
it would get from the unit in that slot
(ADR 0151). Before, it got the handle.

- A resource in a slot arrives built. An async one
  waits before the body runs.
- A cell in a slot arrives as its value.
- An operation in a slot arrives as a subflow.
- `.all` and `.optional` give each unit the same
  way, in the order the tag holds them.
- `tag.controller` gives the controller of the cell
  or operation in the slot.
- A resource that reads a slot rebuilds when the
  resource in the slot is released.
- `scope.resolve(tag)` and a start hook's config
  still read the handle as bound.
- A list or record inside one tag value stays as
  bound.

```ts
const store = tag<Resource.Handle<Db>>({
  label: "store",
});
const rows = operation({
  label: "rows",
  depends: { store },
  run: ({ store }) => store.all(),
});
```

### Speed

- An operation that reads a slot: 3.5 to 6% faster.
- An inline `scope.run({ depends, run })`: 3.8%
  slower. It checks its depends on each call.

### Upgrade

- Code that read a slot in `depends` and then
  resolved the handle by hand now gets the value.
  Drop the extra step.
- A slot that held a cell only to pass a resource
  can hold the resource now.

## 0.21.3

Two services with one address now fail the start
(ADR 0153). Before, the first one won.

- Two boards with a cell of the same name served
  one address. The second board's client got the
  first board's rows, with no fault.
- The server transport now raises
  `DuplicateAddress` at start, in `ws.server` and
  in the memory transport.
- The fault names both units. A board gives its
  cell's label:

```
DuplicateAddress
  address: "flows"
  services: ["approvals.flows", "admin.flows"]
```

### Upgrade

- A server with a clash does not start. Rename one
  cell, or one rpc key.
- To keep the old rule (the first wins, with a
  warning at start), set `strict: false`:

```ts
ws.server({ path: "/rpc", services, strict: false });
```

- A test that relied on the first winning needs
  `strict: false` too.

### Install

From npm:

```bash
bun add @tinkered/core@0.21.3 \
  @tinkered/react@0.21.3 \
  @tinkered/bun@0.21.3
bun add -d @tinkered/analyze@0.21.3
```

## 0.21.2

A write made while watchers hear another write
now waits its turn (ADR 0152). Each watcher hears
writes in the order they were made.

- A chain of writes deeper than 100 raises
  `UpdateDepth`. It names the last cells written.
  Before, a derived that wrote its own source
  looped about 2,900 times and kept a wrong value.
- A cell write inside a derived's factory raises
  `WriteInDerived`.
- A watcher that throws ends only its own round.
  The first error goes to the first write.
- A derived slot may hold an operation (ADR 0150,
  point 9). The factory gets a caller.
- A plain write allocates nothing new: on the bench
  `write` and the standard ten show no difference
  from 0.21.1.

### Install

From npm:

```bash
bun add @tinkered/core@0.21.2 \
  @tinkered/react@0.21.2 \
  @tinkered/bun@0.21.2
bun add -d @tinkered/analyze@0.21.2
```

## 0.21.1

`tinker/plain` reads a derived's `depends` and
`factory` as unit bodies, as it reads an
operation's `run`. 0.21.0 called them plain
functions. Core, React and Bun have no code
change.

### Install

From npm:

```bash
bun add @tinkered/core@0.21.1 \
  @tinkered/react@0.21.1 \
  @tinkered/bun@0.21.1
bun add -d @tinkered/analyze@0.21.1
```

## 0.21.0

Core has `derived`: a computed read, keyed by
its config (ADR 0150). It replaces a `useMemo`
that keeps a slice stable. React reads it with
`useData`. Bun and analyze have no code change.

### Install

From npm:

```bash
bun add @tinkered/core@0.21.0 \
  @tinkered/react@0.21.0 \
  @tinkered/bun@0.21.0
bun add -d @tinkered/analyze@0.21.0
```

### Derived

```ts
const viewer = tag<string>({ label: "pr.viewer" });

export const prView = derived({
  label: "pr.view",
  config: { viewer: viewer.required },
  depends: (c) => ({
    rows: prs.where({ viewer: c.viewer }),
  }),
  factory: ({ rows }) => rows.get().length,
});

const view = useData(prView({ viewer }));
```

- The config is the key: strings, finite
  numbers, and slots (a cell, a read, a capsule
  export, a resource). No operation.
- Every reader of one config shares one entry.
  The last watcher leaves, and the entry goes.
- It computes again only when a source changed.
- A pending resource suspends React. A failed
  one is the entry's fault.
- With no required key, the bare unit reads:
  `useData(total)`.

### Size

Core grows by about 1 KiB gzip. The core cap
rises by 1 KiB, to 22,528 B.

### What to change in an app

- Nothing is required.
- A `useMemo` that keeps a slice stable can move
  to a `derived`.

## 0.20.1

A Workflow SDK flow file passes `tinker/plain`
(ADR 0148, issue #35). Core, React and Bun have
no code change.

### Install

From npm:

```bash
bun add @tinkered/core@0.20.1 \
  @tinkered/react@0.20.1 \
  @tinkered/bun@0.20.1
bun add -d @tinkered/analyze@0.20.1
```

### Flow files

A flow file ends in `.flow.ts` or
`.flow.server.ts`. In it, a function whose body
starts with `"use workflow"` or `"use step"`
passes:

```ts
export async function nameFlow() {
  "use workflow";
  return await suggest();
}

async function suggest() {
  "use step";
  return callOperation("naming.suggest");
}
```

- A workflow may call its steps by name.
- Other code that calls a step by name gets a
  finding at the step.
- `start(nameFlow, [...])` is no call by name.
- A helper in a flow file still fails.

### What to change in an app

- Remove each `plain.entries` row you wrote for
  a workflow or a step, and name the file
  `*.flow.server.ts`.

## 0.20.0

`tinker/plain` looks at who calls a function
(ADR 0149). Core, React and Bun have no code
change.

### Install

From npm:

```bash
bun add @tinkered/core@0.20.0 \
  @tinkered/react@0.20.0 \
  @tinkered/bun@0.20.0
bun add -d @tinkered/analyze@0.20.0
```

From GitHub:

```bash
R=https://github.com/lagz0ne/tinkered/\
releases/download/v0.20.0
bun add $R/tinker-core-0.20.0.tgz \
  $R/tinker-react-0.20.0.tgz \
  $R/tinker-bun-0.20.0.tgz
bun add -d $R/tinker-analyze-0.20.0.tgz
```

### A call by name takes the pass away

A function passes `tinker/plain` when something
else calls it: Core, a library, React. Now the
check also reads the calls. A passing function
that your code calls by name is a finding:

```text
src/page.tsx:3 tinker/plain a helper, called
by name at src/page.tsx:7
```

Your code may call by name:

- an operation, through the scope;
- a closure: a function that reads a name of a
  function around it;
- an entry in `tinker-analyze.json`.

### What to change in an app

- **New findings.** Make each helper an
  operation, or write it inline.
- **`cn` is not built in.** List it:

  ```json
  "src/ui/classes.ts": {
    "cn": "shadcn's registry imports it."
  }
  ```

- **The listener pass is gone.** A named
  function handed to `addEventListener` is a
  finding. Write the listener inline.

## 0.19.0

Each rpc call has an execution id (ADR 0147).
React, Bun and Analyze have no code change.

### Install

From npm:

```bash
bun add @tinkered/core@0.19.0 \
  @tinkered/react@0.19.0 \
  @tinkered/bun@0.19.0
bun add -d @tinkered/analyze@0.19.0
```

From GitHub:

```bash
R=https://github.com/lagz0ne/tinkered/\
releases/download/v0.19.0
bun add $R/tinker-core-0.19.0.tgz \
  $R/tinker-react-0.19.0.tgz \
  $R/tinker-bun-0.19.0.tgz
bun add -d $R/tinker-analyze-0.19.0.tgz
```

### The execution id (ADR 0147)

- The client makes one id per call. It goes as
  `meta.execution`.
- The server binds it as the `execution` tag.
- A fault has it: `error.execution`.
- The server's `rpc call failed` log line has
  the same id, with tracing off too.
- A call ends at its reply, as a TanStack Query
  mutation does.

To see your own write at once:

```ts
await run(api.move, { input });
await run(board.invalidate, {
  input: { tasks: { project } },
});
```

Read the id on the server:

```ts
const audit = operation({
  depends: { id: execution.optional },
  run: ({ id }) => id.present && id.value,
});
```

## 0.18.2

`@tinkered/analyze` reads gap markers. Core,
React and Bun have no code change.

### Install

From npm:

```bash
bun add @tinkered/core@0.18.2 \
  @tinkered/react@0.18.2 \
  @tinkered/bun@0.18.2
bun add -d @tinkered/analyze@0.18.2
```

From GitHub:

```bash
R=https://github.com/lagz0ne/tinkered/\
releases/download/v0.18.2
bun add $R/tinker-core-0.18.2.tgz \
  $R/tinker-react-0.18.2.tgz \
  $R/tinker-bun-0.18.2.tgz
bun add -d $R/tinker-analyze-0.18.2.tgz
```

### Gap markers (ADR 0145)

A gap is a finding that waits on a Tinker
change. Name the gaps doc in
`tinker-analyze.json`:

```json
{ "gaps": "docs/tinker-core-feedback.md" }
```

Mark the line, and give it a row:

```ts
// tinker-gap: G3
const answer = await fetch("/api/auth");
```

- The finding is allowed while row `G3` is open.
- A row allows at most its `Lines` count.
- A stale marker, a closed or missing row, or a
  row over its count breaks `tinker/gap`.
- Each run prints `gaps: G1 3/3, G3 5/5`.

## 0.18.1

A faster fan-out in React. No API changed.

### Install

From npm:

```bash
bun add @tinkered/core@0.18.1 \
  @tinkered/react@0.18.1 \
  @tinkered/bun@0.18.1
bun add -d @tinkered/analyze@0.18.1
```

From GitHub:

```bash
R=https://github.com/lagz0ne/tinkered/\
releases/download/v0.18.1
bun add $R/tinker-core-0.18.1.tgz \
  $R/tinker-react-0.18.1.tgz \
  $R/tinker-bun-0.18.1.tgz
bun add -d $R/tinker-analyze-0.18.1.tgz
```

### `useData` holds its scope (ADR 0144)

- A `useData` call reads the scope from context
  in its first render only.
- React then keeps no changing context item on
  that component. A sibling that does not render
  costs less.
- Site bench, one write to 50 components, in
  Chromium: 47.2 µs to 40.3 µs.

### One behaviour changes

```tsx
<ScopeProvider scope={scope}>
  <Page />
</ScopeProvider>
```

- When `scope` becomes another scope, `Page`
  mounts again.
- Before, `Page` stayed and read the new scope.
- Typed text, focus, and scroll below the
  provider start fresh.
- `create` mode and `SessionProvider` did this
  already.

### The same as before

- A render after the scope closed raises
  `Disposed`.
- `useData` with no provider raises `NoProvider`.
- Core, Bun and analyze have no code change.

## 0.18.0

The packages are now `@tinkered/*`, and each
release goes to npm too (ADR 0146).

### Upgrade

- Rename every import: `@tinker/core` is now
  `@tinkered/core`. The same for react, bun and
  analyze.
- In `package.json`, rename the keys. Then pick
  npm or the GitHub URLs below.

### Install from npm

Once npm has the packages:

```bash
bun add @tinkered/core @tinkered/react \
  @tinkered/bun
bun add -d @tinkered/analyze
```

### Install from GitHub

```bash
R=https://github.com/lagz0ne/tinkered/\
releases/download/v0.18.0
bun add $R/tinker-core-0.18.0.tgz \
  $R/tinker-react-0.18.0.tgz \
  $R/tinker-bun-0.18.0.tgz
bun add -d $R/tinker-analyze-0.18.0.tgz
```

## 0.17.10

A new package, `@tinker/analyze`: the rule checks
in one command.

### Install

On Bun:

```bash
R=https://github.com/lagz0ne/tinkered/\
releases/download/v0.17.10
bun add $R/tinker-core-0.17.10.tgz \
  $R/tinker-react-0.17.10.tgz \
  $R/tinker-bun-0.17.10.tgz
bun add -d $R/tinker-analyze-0.17.10.tgz
```

The four URLs:

- https://github.com/lagz0ne/tinkered/releases/download/v0.17.10/tinker-core-0.17.10.tgz
- https://github.com/lagz0ne/tinkered/releases/download/v0.17.10/tinker-react-0.17.10.tgz
- https://github.com/lagz0ne/tinkered/releases/download/v0.17.10/tinker-bun-0.17.10.tgz
- https://github.com/lagz0ne/tinkered/releases/download/v0.17.10/tinker-analyze-0.17.10.tgz

### `@tinker/analyze` (ADR 0145)

- `tinker-analyze check` reads an app's files and
  prints each broken rule: file, line, rule id.
- After the findings, each broken rule names its
  next step and the skill to read.

```text
src/a.ts:1 tinker/plain a plain function

tinker/plain: make it an operation
  read: @tinker/core#core/operation
```

- Rules: `tinker/plain`, `tinker/one-wire`,
  `tinker/react-state`.
- The app's exceptions go in
  `tinker-analyze.json`, each with a reason.
- `@tinker/analyze/lint` is the Oxlint plugin:
  `tinker/cell-write`, `tinker/blank-lines`,
  `tinker/body-steps`.
- Core, React and Bun have no code change.

## 0.17.9

Core and React ship agent skills. A run hook
can ask which op it wraps.

### Install

On Bun:

```bash
R=https://github.com/lagz0ne/tinkered/\
releases/download/v0.17.9
bun add $R/tinker-core-0.17.9.tgz \
  $R/tinker-react-0.17.9.tgz \
  $R/tinker-bun-0.17.9.tgz
```

The three URLs:

- https://github.com/lagz0ne/tinkered/releases/download/v0.17.9/tinker-core-0.17.9.tgz
- https://github.com/lagz0ne/tinkered/releases/download/v0.17.9/tinker-react-0.17.9.tgz
- https://github.com/lagz0ne/tinkered/releases/download/v0.17.9/tinker-bun-0.17.9.tgz

### Skills for agents (ADR 0143)

- `@tinker/core` holds six skills in
  `skills/core/`: the entry, operation, data,
  capsule, rpc and testing.
- `@tinker/react` holds one in `skills/react/`.
- The format is Agent Skills. An app reads them
  with TanStack Intent:

```bash
bun add -d @tanstack/intent
bunx intent install
bunx intent list
bunx intent load @tinker/core#core/operation
```

- Each code example in a skill is compiled
  against this release.
- Each rule has an id, such as `tinker/plain`.
  A mistake in a skill carries the id of its
  rule.

### A run hook asks which op it wraps (ADR 0142)

- `event.is(op)` is a type guard. A true answer
  gives `op`, `call`, `input` and `next()` that
  op's types.
- `event.input` is the input the body gets. A
  raw call is parsed at the read.

```ts
hooks: {
  run(event) {
    if (!event.is(press)) return event.next();
    const { room } = event.input;
    return event.next();
  },
},
```

### Upgrade

- Change the three URLs.
- No code changes.

## 0.17.8

A shorter request path. No API changed.

### Install

On Bun:

```bash
R=https://github.com/lagz0ne/tinkered/\
releases/download/v0.17.8
bun add $R/tinker-core-0.17.8.tgz \
  $R/tinker-react-0.17.8.tgz \
  $R/tinker-bun-0.17.8.tgz
```

The three URLs:

- https://github.com/lagz0ne/tinkered/releases/download/v0.17.8/tinker-core-0.17.8.tgz
- https://github.com/lagz0ne/tinkered/releases/download/v0.17.8/tinker-react-0.17.8.tgz
- https://github.com/lagz0ne/tinkered/releases/download/v0.17.8/tinker-bun-0.17.8.tgz

### The WebSocket client

- The frame of a tick goes in the next task,
  with no timer. Before, it waited at least
  1 ms on Bun and Node, and 4 ms in a browser
  when timers nest.
- One call at a time, Bun to Bun:
  1,362 µs to 108 µs.
- A call or a watch takes its `abort` listener
  off the scope's signal when it ends.
  Before, each call left one there.

### The server side

- A run that is not the transport's own makes
  no logger: a run hook reads `op` first.
- The protocol reads `log` only when it logs
  a fault.

### Core and React

- Trace ids come from a table. A traced request
  on Node: 22,489 to 17,975 instructions.
- React holds the scope and the namespace in
  one context. One update: 147.1k to 142.3k
  instructions.

### Upgrade

- Change the three URLs.
- No code changes.

## 0.17.7

Two client sets reach one memory server again.

### Install

On Bun:

```bash
R=https://github.com/lagz0ne/tinkered/\
releases/download/v0.17.7
bun add $R/tinker-core-0.17.7.tgz \
  $R/tinker-react-0.17.7.tgz \
  $R/tinker-bun-0.17.7.tgz
```

The three URLs:

- https://github.com/lagz0ne/tinkered/releases/download/v0.17.7/tinker-core-0.17.7.tgz
- https://github.com/lagz0ne/tinkered/releases/download/v0.17.7/tinker-react-0.17.7.tgz
- https://github.com/lagz0ne/tinkered/releases/download/v0.17.7/tinker-bun-0.17.7.tgz

### Memory

- A memory client reaches the memory server in
  its peer, whichever `createMemory()` made it,
  as two sockets reach one URL.
- 0.17.6 needed a server for each pair: a second
  client set (a signed one) on the default server
  gave `failed`, "memory: no server here".
- A peer with no memory server is `link` with
  `sent: false`.

### Upgrade

- Change the three URLs.
- A second `pair.server(...)` added only for
  0.17.6 can go.

## 0.17.6

Clear exits at the transport SPI (ADR 0141): a
backend ends with a value, and a throw is a bug.

### Install

On Bun:

```bash
R=https://github.com/lagz0ne/tinkered/\
releases/download/v0.17.6
bun add $R/tinker-core-0.17.6.tgz \
  $R/tinker-react-0.17.6.tgz \
  $R/tinker-bun-0.17.6.tgz
```

The three URLs:

- https://github.com/lagz0ne/tinkered/releases/download/v0.17.6/tinker-core-0.17.6.tgz
- https://github.com/lagz0ne/tinkered/releases/download/v0.17.6/tinker-react-0.17.6.tgz
- https://github.com/lagz0ne/tinkered/releases/download/v0.17.6/tinker-bun-0.17.6.tgz

### rpc and remoteData

- A backend's `send` resolves with
  `{ ok: true, text }`, `missing`, or `link` with
  `sent`. Its `open` resolves with `{ ok: true }`
  or the same exits. Neither throws.
- A throw in a backend is a bug. Core logs the
  cause with the address and gives `failed` with
  `from: "local"`. It is never `link`, so a keyed
  part waits for `invalidate`.

### Memory

- Each `createMemory()` has its own server ops. A
  second pair in one scope now reaches its own
  server. It gave `CapsuleMissing`, shown as
  `link`.
- A memory server that closes ends its open
  watches as `link`, and its close settles. It
  hung until the client closed.
- A closed peer is `link` with `sent: false`.

### Upgrade

- Change the three URLs.
- A transport of your own: `send` and `open`
  return a value, not a throw (`transport.Exit`).
- A test that read a broken setup as `link` now
  reads `failed`, from local, with the cause in
  the log.

## 0.17.5

A fault says who spoke: the server, or this side
(ADR 0141).

### Install

On Bun:

```bash
R=https://github.com/lagz0ne/tinkered/\
releases/download/v0.17.5
bun add $R/tinker-core-0.17.5.tgz \
  $R/tinker-react-0.17.5.tgz \
  $R/tinker-bun-0.17.5.tgz
```

The three URLs:

- https://github.com/lagz0ne/tinkered/releases/download/v0.17.5/tinker-core-0.17.5.tgz
- https://github.com/lagz0ne/tinkered/releases/download/v0.17.5/tinker-react-0.17.5.tgz
- https://github.com/lagz0ne/tinkered/releases/download/v0.17.5/tinker-bun-0.17.5.tgz

### rpc and remoteData

- Each fault has `from`: `"server"` or `"local"`.
- A local fault has `sent`. It is `false` when
  nothing left, so the server ran nothing.
- An address no one serves is the new server
  fault `missing`, as HTTP 404. It was `link`.
- A keyed part on a `missing` address waits for
  `invalidate`, as for `refused`. It no longer
  asks again with back-off.

### @tinker/bun

- A 404, on the socket or on a bytes POST, is
  `missing`.
- A socket drop says `sent` per call: a message
  that never left on the socket is
  `sent: false`.

### Upgrade

- Change the three URLs.
- Code that read an unknown address as `link`
  reads `missing`.
- A server on 0.17.5 sends `missing` for an
  unknown address. Move the client and the server
  together.

## 0.17.4

A keyed part has its own state, and a fault that
is the server's answer ends the asking (ADR 0139,
decisions 1, 4 and 5).

### Install

On Bun:

```bash
R=https://github.com/lagz0ne/tinkered/\
releases/download/v0.17.4
bun add $R/tinker-core-0.17.4.tgz \
  $R/tinker-react-0.17.4.tgz \
  $R/tinker-bun-0.17.4.tgz
```

The three URLs:

- https://github.com/lagz0ne/tinkered/releases/download/v0.17.4/tinker-core-0.17.4.tgz
- https://github.com/lagz0ne/tinkered/releases/download/v0.17.4/tinker-react-0.17.4.tgz
- https://github.com/lagz0ne/tinkered/releases/download/v0.17.4/tinker-bun-0.17.4.tgz

### remoteData

- `board.status(read)` gives a part's state:
  `pending` until its first answer, then `ready`
  or `fault`. It is `undefined` when no reader
  holds the part.
- The page tells "not read yet" from "nothing
  there": a part with no member is `ready`.
- A part that rides a ready part is `ready` at
  once.
- A `refused` or `invalid` part waits for a
  trigger. There is no ask again until an
  `invalidate` names it. Only a broken link asks
  again by itself.
- `board.part(call)` gives a guard the part of a
  keyed join or ask, typed. Any other call gives
  `undefined`.

### Upgrade

- Change the three URLs.
- Read a part's fault from `board.status(read)`.
  `board.faults` is still per key: a later good
  answer of another part clears it.
- A page's "Try again" calls `invalidate` with the
  part. A refused part no longer asks again every
  few seconds.
- `part`, `status` and `states` are now reserved:
  a board cell must not use these names.
- A guard that parsed the part by hand can use
  `board.part(call)`.

## 0.17.3

A keyed signal carries its trace, as a push does.

### Install

On Bun:

```bash
R=https://github.com/lagz0ne/tinkered/\
releases/download/v0.17.3
bun add $R/tinker-core-0.17.3.tgz \
  $R/tinker-react-0.17.3.tgz \
  $R/tinker-bun-0.17.3.tgz
```

The three URLs:

- https://github.com/lagz0ne/tinkered/releases/download/v0.17.3/tinker-core-0.17.3.tgz
- https://github.com/lagz0ne/tinkered/releases/download/v0.17.3/tinker-react-0.17.3.tgz
- https://github.com/lagz0ne/tinkered/releases/download/v0.17.3/tinker-bun-0.17.3.tgz

### remoteData

- A keyed pass runs `remoteData.send`, a producer
  span. Each signal of the pass carries it as
  `meta.traceparent`.
- The reader's ask runs under `remoteData.receive`,
  a process span that links the send (OTel
  messaging).
- A pass from `invalidate` sends under that call:
  the send is in the writer's trace.
- A pass from a set on the cell sends in the
  request's trace, with no parent span: a write
  hook does not see its writer's span. The
  single-cell push is the same.

### Upgrade

- Change the three URLs.

## 0.17.2

A keyed board's `load` runs in a session of its
own, closed when it returns. Before, it ran on the
root: a session resource it used stayed open.

### Install

On Bun:

```bash
R=https://github.com/lagz0ne/tinkered/\
releases/download/v0.17.2
bun add $R/tinker-core-0.17.2.tgz \
  $R/tinker-react-0.17.2.tgz \
  $R/tinker-bun-0.17.2.tgz
```

The three URLs:

- https://github.com/lagz0ne/tinkered/releases/download/v0.17.2/tinker-core-0.17.2.tgz
- https://github.com/lagz0ne/tinkered/releases/download/v0.17.2/tinker-react-0.17.2.tgz
- https://github.com/lagz0ne/tinkered/releases/download/v0.17.2/tinker-bun-0.17.2.tgz

### remoteData

- A load gets the ask's signal. Its session closes
  when it returns, as a `fill`'s tagged call does.
- A transaction that begins on first use now ends
  with the load. Found by Hedl's Checks board.
- A tab that drops the ask stops the load.

### Upgrade

- Change the three URLs.

## 0.17.1

A keyed part that a part in use holds whole opens
no stream of its own: it rides that part's stream.

### Install

On Bun:

```bash
R=https://github.com/lagz0ne/tinkered/\
releases/download/v0.17.1
bun add $R/tinker-core-0.17.1.tgz \
  $R/tinker-react-0.17.1.tgz \
  $R/tinker-bun-0.17.1.tgz
```

The three URLs:

- https://github.com/lagz0ne/tinkered/releases/download/v0.17.1/tinker-core-0.17.1.tgz
- https://github.com/lagz0ne/tinkered/releases/download/v0.17.1/tinker-react-0.17.1.tgz
- https://github.com/lagz0ne/tinkered/releases/download/v0.17.1/tinker-bun-0.17.1.tgz

### remoteData

- A list that reads `where({})` and rows that read
  `of({ id })` share one stream. A set sends one
  signal and one ask.
- When the covering part leaves, a rider rides
  another cover, or opens its own stream.

### Upgrade

- Change the three URLs.

## 0.17.0

Keyed data: `data` has a mode, and a keyed cell
holds members under keys (ADR 0135 to 0138).
`remoteData` serves a keyed cell part by part.

### Install

On Bun:

```bash
R=https://github.com/lagz0ne/tinkered/\
releases/download/v0.17.0
bun add $R/tinker-core-0.17.0.tgz \
  $R/tinker-react-0.17.0.tgz \
  $R/tinker-bun-0.17.0.tgz
```

The three URLs:

- https://github.com/lagz0ne/tinkered/releases/download/v0.17.0/tinker-core-0.17.0.tgz
- https://github.com/lagz0ne/tinkered/releases/download/v0.17.0/tinker-react-0.17.0.tgz
- https://github.com/lagz0ne/tinkered/releases/download/v0.17.0/tinker-bun-0.17.0.tgz

### Core

- `data({ mode: "keyed", key, parse })` makes a
  keyed cell. `key` reads the key from a member.
- Its controller: `set(member)`, `update(key, fn)`,
  `delete(key)`, and the reads `of(key)` and
  `where(part)`.
- `cell.of(key)` and `cell.where(part)` name a read.
  `scope.resolve(read)` gives its reader.
- A write wakes the readers of its member and of its
  parts, and no other.
- New errors: `MissingMember`, `KeyChanged`,
  `InvalidKey`.

### remoteData

- A keyed cell on a board is served by part. The
  first reader of a part asks for it. The last
  reader leaves it.
- The guard (`onStart`) runs at each ask.
- `board.invalidate` marks parts dirty, on the
  server and on the client.
- `board({ serve: true, load })` reads parts from a
  store. The server then keeps no member.
- A keyed cell takes no `config`. `invalidate` is a
  reserved key.
- Guide: `docs/keyed-projector.md`.

### React

- `useData(cell.where(part))` and
  `useData(cell.of(key))` read one part or member.

### Upgrade

- Change the three URLs.
- Nothing else: every old call keeps its type.
- A board cell named `invalidate` must take
  another name.

## 0.16.2

A stop during start ends the start, so `serve`
never listens after a stop (ADR 0134).

### Install

On Bun:

```bash
R=https://github.com/lagz0ne/tinkered/\
releases/download/v0.16.2
bun add $R/tinker-core-0.16.2.tgz \
  $R/tinker-react-0.16.2.tgz \
  $R/tinker-bun-0.16.2.tgz
```

The three URLs:

- https://github.com/lagz0ne/tinkered/releases/download/v0.16.2/tinker-core-0.16.2.tgz
- https://github.com/lagz0ne/tinkered/releases/download/v0.16.2/tinker-react-0.16.2.tgz
- https://github.com/lagz0ne/tinkered/releases/download/v0.16.2/tinker-bun-0.16.2.tgz

### Core

- After a stop, a start hook's `next()` rejects.
  A stop is a close, a stop signal, or a start
  timeout. So no hook does its after-work.
- Before, a `close()` during start ran the close
  hooks first. Then `serve` still listened, and
  nothing closed the port.
- A stop signal during start ends the start once
  the running hooks return. `ready` rejects with
  the signal's reason; `closed` is `cancelled`.
- A signal that aborted before start: no start
  hook runs.

### Upgrade

- Change the three URLs.
- Remove a gate capsule that checks the stop
  signal after `serve`'s `next()`.
- A test that waits for `ready` after a stop
  during start: `ready` now rejects with the
  stop's reason.

## 0.16.1

A stopped stream no longer leaks, and no longer
fails its root's close (ADR 0133). No API change.

### Install

On Bun:

```bash
R=https://github.com/lagz0ne/tinkered/\
releases/download/v0.16.1
bun add $R/tinker-core-0.16.1.tgz \
  $R/tinker-react-0.16.1.tgz \
  $R/tinker-bun-0.16.1.tgz
```

The three URLs:

- https://github.com/lagz0ne/tinkered/releases/download/v0.16.1/tinker-core-0.16.1.tgz
- https://github.com/lagz0ne/tinkered/releases/download/v0.16.1/tinker-react-0.16.1.tgz
- https://github.com/lagz0ne/tinkered/releases/download/v0.16.1/tinker-bun-0.16.1.tgz

### Core

- A call given a `signal` that rejects with that
  signal's reason is cancelled for its caller.
  Before, the caller's root kept the reason as a
  panic: its `close()` said `failed`.
- This hit every rpc stream a reader left, and
  every session that opened a keyed `remoteData`
  project. Each kept about 4,000 B on the tab.
- rpc and keyed `remoteData` no longer call
  `AbortSignal.any` over a long-lived signal.
  Node 22 kept about 180 B per call.
- `bench/heap-stop.mjs` holds the budget:
  64 B kept per stop; now 5 to 7 B.

### Upgrade

- Change the three URLs. No code change.
- A `try/catch` around a subflow you stop by its
  own `signal` now leaves the session clean.

## 0.16.0

`serve` is a capsule; `run` is the host
(ADR 0132). `testCapsule` is gone (ADR 0131).

### Install

On Bun:

```bash
R=https://github.com/lagz0ne/tinkered/\
releases/download/v0.16.0
bun add $R/tinker-core-0.16.0.tgz \
  $R/tinker-react-0.16.0.tgz \
  $R/tinker-bun-0.16.0.tgz
```

The three URLs:

- https://github.com/lagz0ne/tinkered/releases/download/v0.16.0/tinker-core-0.16.0.tgz
- https://github.com/lagz0ne/tinkered/releases/download/v0.16.0/tinker-react-0.16.0.tgz
- https://github.com/lagz0ne/tinkered/releases/download/v0.16.0/tinker-bun-0.16.0.tgz

### Breaking

- `@tinker/bun`: `serve(main, pages)` is gone.
  - Put `serve({ port, pages, websocket,
    handlers })` first in `capsules`.
  - Call `run(main)` in the host file.
  - `main` answers its root: `createScope(...)`.
  - A handler's start returns `{ fetch,
    websocket? }`; `ws.server` does.
- `@tinker/core/testing`: `testCapsule` is gone.
  Test tooling is a plain capsule in a
  `*.testing.ts` file.

## 0.15.0

rpc and remoteData are Core primitives
(ADR 0130). Units take tags (ADR 0129).
A new package: `@tinker/bun`.

### Install

On Bun:

```bash
R=https://github.com/lagz0ne/tinkered/\
releases/download/v0.15.0
bun add $R/tinker-core-0.15.0.tgz \
  $R/tinker-react-0.15.0.tgz \
  $R/tinker-bun-0.15.0.tgz
```

The three URLs:

- https://github.com/lagz0ne/tinkered/releases/download/v0.15.0/tinker-core-0.15.0.tgz
- https://github.com/lagz0ne/tinkered/releases/download/v0.15.0/tinker-react-0.15.0.tgz
- https://github.com/lagz0ne/tinkered/releases/download/v0.15.0/tinker-bun-0.15.0.tgz

### rpc in Core

- `rpc`, `channel`, `bytes`, `remoteData`
  and `transport` are in `@tinker/core`.
- `memory` is in `@tinker/core/testing`.
- An app without rpc bundles no rpc code.
- A watch its link drops fails as `link`,
  as a call does (it threw a plain error).
- Contracts take any Standard Schema.

### Moving an app

- `~/components/rpc`, `remote-data`:
  import from `@tinker/core`.
- `~/components/protocol`: read it from
  `transport`.
- `~/components/memory`: import from
  `@tinker/core/testing`.
- `~/components/ws`: the server from
  `@tinker/bun`, the client from
  `@tinker/bun/client`.
- `~/base/bun-host`: `serve` from
  `@tinker/bun`.
- `~/components/bun-sql`, `bun-sqlite`:
  `@tinker/bun/sql`, `@tinker/bun/sqlite`.
- A bytes field marks your own field:
  `bytes(z.custom<RpcBody>(), { max })`.
- A bad rpc output raises `SchemaRejected`,
  not a `ZodError`.

### Unit tags

- `operation`, `resource` and `data` take
  `tags: [...]`.
- The handle keeps them. The non-secret
  ones go on the unit's span.
- An inline op has `tags` undefined. So a
  handle no longer passes as an inline op:
  a wrong input now shows as a type error.

## 0.14.1

Faster handles. No API change.

### Install

On Bun:

```bash
R=https://github.com/lagz0ne/tinkered/\
releases/download/v0.14.1
bun add $R/tinker-core-0.14.1.tgz \
  $R/tinker-react-0.14.1.tgz
```

On Node, with npm:

```bash
R=https://github.com/lagz0ne/tinkered/\
releases/download/v0.14.1
npm install $R/tinker-core-0.14.1.tgz \
  $R/tinker-react-0.14.1.tgz
```

The two URLs:

- https://github.com/lagz0ne/tinkered/releases/download/v0.14.1/tinker-core-0.14.1.tgz
- https://github.com/lagz0ne/tinkered/releases/download/v0.14.1/tinker-react-0.14.1.tgz

### Core

- Handles are classes, not `Object.create`
  over a handle just made. V8 can now share
  one shape between them.
- A session under a root with `session` hooks
  takes 56% fewer instructions than in 0.12.
- A session made on the starting handle:
  51% fewer than in 0.12.
- Root start: 32% fewer than in 0.12.
- A sync `run` does not change.
- Notes: `research/learnings/2026-11-09-handle-shapes.md`.

### Upgrade

- Change the two URLs. No code change.
- Do not take a verb off a handle
  (`const { run } = scope`). ADR 0108 forbids it,
  and it no longer works on the starting handle.

## 0.14.0

A root with capsules has a starting type
(ADR 0128). Breaking.

### Install

On Bun:

```bash
R=https://github.com/lagz0ne/tinkered/\
releases/download/v0.14.0
bun add $R/tinker-core-0.14.0.tgz \
  $R/tinker-react-0.14.0.tgz
```

On Node, with npm:

```bash
R=https://github.com/lagz0ne/tinkered/\
releases/download/v0.14.0
npm install $R/tinker-core-0.14.0.tgz \
  $R/tinker-react-0.14.0.tgz
```

The two URLs:

- https://github.com/lagz0ne/tinkered/releases/download/v0.14.0/tinker-core-0.14.0.tgz
- https://github.com/lagz0ne/tinkered/releases/download/v0.14.0/tinker-react-0.14.0.tgz

### Starting handle

- `createScope({ capsules })` returns a
  `Scope.Starting`. Its `run`, `settle`,
  `session` and `controller(op).run` always
  return a promise.
- `await scope.ready` gives the started
  `Scope.Handle`. Its sync calls stay sync.
- `createSession()` on it gives a starting
  session; its `ready` gives the started
  session.
- `isStarting(scope)` tells the two apart.
- A root with no `capsules` does not change.
- `capsules` that may be unset (a variable)
  types as either. Narrow it with
  `isStarting`.

### React

- `ScopeProvider` takes a starting root. It
  waits for `ready`: a `<Suspense>` above shows
  its fallback; a failed start reaches the
  error boundary.
- In `create` form it renders nothing until
  start ends, and does not suspend.

### Upgrade

- Await each call on a capsule root, or take
  `const live = await scope.ready` first.
- Pass the started handle to code that wants
  a `Scope.Handle`, and to `renderToString`.
- Make `no-floating-promises` an error: it
  finds each call that is not awaited.

## 0.13.0

A call waits for start, and a capsule's author
ships test tooling as a test capsule
(ADR 0127).

### Install

On Bun:

```bash
R=https://github.com/lagz0ne/tinkered/\
releases/download/v0.13.0
bun add $R/tinker-core-0.13.0.tgz \
  $R/tinker-react-0.13.0.tgz
```

On Node, with npm:

```bash
R=https://github.com/lagz0ne/tinkered/\
releases/download/v0.13.0
npm install $R/tinker-core-0.13.0.tgz \
  $R/tinker-react-0.13.0.tgz
```

The two URLs:

- https://github.com/lagz0ne/tinkered/releases/download/v0.13.0/tinker-core-0.13.0.tgz
- https://github.com/lagz0ne/tinkered/releases/download/v0.13.0/tinker-react-0.13.0.tgz

### A call waits for start

- While a root starts, `run`, `settle`,
  `session` and `controller(op).run` wait for
  every start, then run.
- So do sessions made during start.
- After a failed start or a close, a waiting
  call meets the closed scope: `run` raises
  `Disposed`; `settle` returns its result.
- `await using scope = createScope(...)`
  closes the scope at the end of the block.

### Test capsule

- `testCapsule(of, def)` from
  `@tinker/core/testing`: a capsule only tests
  install, labelled `<of>.testing`.
- Its ops reach `of` through `of`'s exports.
- A prod file does not import it, so the
  bundler leaves it out.

### Upgrade

- A run before `ready` no longer raises
  `NotResolved`; it waits. A test that checked
  that error now gets the value.
- A sync op's `run` returns a promise while
  the root starts. `await` it there.
- `await scope.ready` before a call still
  works; it is no longer needed.

## 0.12.0

A capsule exports a foreign value as is
(ADR 0125). An edge picks the layer a write
lands on (ADR 0126).

### Install

On Bun:

```bash
R=https://github.com/lagz0ne/tinkered/\
releases/download/v0.12.0
bun add $R/tinker-core-0.12.0.tgz \
  $R/tinker-react-0.12.0.tgz
```

On Node, with npm:

```bash
R=https://github.com/lagz0ne/tinkered/\
releases/download/v0.12.0
npm install $R/tinker-core-0.12.0.tgz \
  $R/tinker-react-0.12.0.tgz
```

The two URLs:

- https://github.com/lagz0ne/tinkered/releases/download/v0.12.0/tinker-core-0.12.0.tgz
- https://github.com/lagz0ne/tinkered/releases/download/v0.12.0/tinker-react-0.12.0.tgz

### Foreign exports

- A value in `exports` that is not a unit,
  such as a React component, is exported as
  is: `talk.Panel`.
- The capsule is then a module to use
  anywhere.

### Placed edges

- `cell.atScope.controller`: a write lands at
  the root, outside any namespace.
- `cell.atNamespace.controller`: a write lands
  at the root, in the caller's namespace.
- `cell.controller` does not change: the
  caller's own layer.
- They work from a session, a tagged call and
  a call with a `signal`.
- A read view (a capsule's cell export) has
  neither.
- `tinker/cell-write` also flags both on
  another capsule's raw cell.

### Upgrade

- Nothing breaks. The 0.11.0 way to write the
  root, a `scope`-target resource that takes
  the controller, still works.

## 0.11.0

A capsule's cell export is read-only
(ADR 0123).

### Install

On Bun:

```bash
R=https://github.com/lagz0ne/tinkered/\
releases/download/v0.11.0
bun add $R/tinker-core-0.11.0.tgz \
  $R/tinker-react-0.11.0.tgz
```

On Node, with npm:

```bash
R=https://github.com/lagz0ne/tinkered/\
releases/download/v0.11.0
npm install $R/tinker-core-0.11.0.tgz \
  $R/tinker-react-0.11.0.tgz
```

The two URLs:

- https://github.com/lagz0ne/tinkered/releases/download/v0.11.0/tinker-core-0.11.0.tgz
- https://github.com/lagz0ne/tinkered/releases/download/v0.11.0/tinker-react-0.11.0.tgz

### Read views

- A cell in `exports` is now a read view on the
  handle: `talk.point`.
- It has no `controller` and no path to the
  cell.
- `depends: { p: talk.point }` hands a reader:
  `get()` and `watch()`.
- `scope.resolve(talk.point)` and a hook's
  `load(talk.point, meta)` answer the reader.
- `useData(talk.point)` reads it in React.
- To change the cell from outside, call an op
  the capsule exports.
- The raw cell, imported from its own file,
  keeps full power.

### Upgrade

- `talk.point.controller` is now a type error.
  Use the raw cell inside the capsule, or an
  op the capsule exports.
- `mail.outbox === outbox` is false for a cell
  export. Ops and resources keep the same
  object.
- New lint `tinker/cell-write` (warn): a
  `.controller` on another capsule's cell.

## 0.10.1

The first release under tag `v0.10.1`.
It has Core and React only.

### Install

On Bun:

```bash
R=https://github.com/lagz0ne/tinkered/\
releases/download/v0.10.1
bun add $R/tinker-core-0.10.1.tgz \
  $R/tinker-react-0.10.1.tgz
```

On Node, with npm:

```bash
R=https://github.com/lagz0ne/tinkered/\
releases/download/v0.10.1
npm install $R/tinker-core-0.10.1.tgz \
  $R/tinker-react-0.10.1.tgz
```

The two URLs:

- https://github.com/lagz0ne/tinkered/releases/download/v0.10.1/tinker-core-0.10.1.tgz
- https://github.com/lagz0ne/tinkered/releases/download/v0.10.1/tinker-react-0.10.1.tgz

The React tarball names Core by its URL.

### Bun is the main runtime

- Core and React declare
  `"engines": { "bun": ">=1.4" }`, next
  to Node `>=22.18.0`.
- CI has a `bun` job on Bun 1.4. It runs the
  Core and React tests on Bun. Then it loads
  the built Core and React on Bun: a scope
  starts, reads a cell, and closes.
- Node 22 is still tested, in the `gates`
  job.

### Start is sunset

Start is gone from this repo (ADR 0122).

- Removed: `packages/start`,
  `apps/start-min`, `apps/start-scaffold`,
  and the `tinker` CLI.
- The removed code stays in tag
  `start-archive`.
- Old `start-v*` releases stay up. Their
  tarball URLs still download.
- Asset names are the same. Only the tag
  name changed: `start-vX.Y.Z` is now
  `vX.Y.Z`.
- To move up from 0.10.0: replace the two
  `start-v0.10.0` URLs with the two above.

### A hook opens a session

Core, ADR 0121 section 14.

Every hook event now has
`session(options, meta)`:

- It opens a child session of the hook's
  owner, as `createSession` does. The owner
  is the root in `start` and `close`, and the
  hook's session in the others.
- It takes the hook's `ns` and trace, unless
  `options` names its own. In a `run` hook,
  the session's spans sit under the run's
  span.
- The caller closes it. The owner's close
  closes it too. The hook's `signal` does
  not.
- Every `session` hook runs on it. A
  `session` hook that calls `session()` must
  guard itself, or it opens sessions without
  end.
- Once the root closes, it raises `Disposed`.
  In a `close` hook, that holds before
  `next()` too.
- `scope.capsules` gets one line per capsule:
  unit `<label>:session`, with `role`,
  `explain`, and `opened`. The type is
  `Capsule.Opened`. The first call writes the
  line, even when that call fails. `opened`
  counts the sessions that opened.

### A defaulted config key may be left out

Core, ADR 0121 section 15. No code changed;
tests now pin this rule.

- A config key whose tag has a default may
  be left out of the capsule call. The hook
  and every unit read the default.
- A key whose tag has no default must be
  named.

### React

No code change. React moves to 0.10.1 with
Core.
