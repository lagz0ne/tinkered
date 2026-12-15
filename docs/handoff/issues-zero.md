# Handoff: issues-zero

Written 2026-12-08 by paseo-bbcd338.
Repo: `/home/rocky/dev/tinkered`.
Mission page: `docs/missions/issues-zero.md`.
Leads so far: paseo-bbcd338. Do not resume it.

## Goal

Keep the open issues of `lagz0ne/tinkered` at 0.

## Done

- #103 closed as exists (`z.lazy`), 2026-12-08.
- 0.38.0 is on npm (bump `e620f130`, 2026-12-09).
- #112 and #114 closed with that release.
- 0.38.1 is on npm (bump `9f3ac137`,
  2026-12-09). #106 closed with it.
- #116 closed with ADR 0195 (a window read
  loads in pages), 2026-12-09. Its build is two
  Ready cards: `core/paged-read`, then
  `skills/paged-read`.
- Duke picked on 2026-12-09 05:42 UTC: #113 B,
  the discussions A, #115 B.
- #24, #25, #85, #91 and #97 closed with a map
  to the board (`e995761f`): five Parked cards
  and four rows in core feedback.
- ADR 0196 is on main (`e995761f`): a worker
  run from a start hook is its own trace.
- #115 closed, 2026-12-09: three of its four
  Core facts are in the Core skills. The loop
  itself is the Parked card `harness/package`.
- 0.39.0 is on npm (another lead's bump,
  `0a9d7e29`).
- 0.39.1 is on npm (bump `f4c2b72c`,
  2026-12-09). It holds the #115 skill lines.
- 0.39.2 is released (bump `3d11124c`,
  2026-12-10). It holds the first half of
  #117: the advice for a write set that comes
  and goes, in `core/testing` and the cli
  README.
- 0.39.3 is on npm (bump `d247513f`,
  2026-12-10). #118 closed with it, as exists:
  a lost link is data in `board.faults`. The
  `core/rpc` skill shows the code.
- 0.40.0 is on npm (bump `95e3210f`, released
  from `518378f6`, 2026-12-10). #113 closed with
  it: a worker run from a start hook is its own
  trace, with a link (ADR 0196). Duke picked
  the wide link: also after the span has ended.
- 0.41.0 is on npm (bump `078f4ed5`,
  2026-12-10). #117 closed with it: a
  `tinker/effect` finding names the tests of
  each write set (ADR 0197, Duke picked A).
- 0.41.1 is on npm (bump `a12b2038`,
  2026-12-11). #120 closed with it, as exists:
  a contract holds keys and stand-ins, and a
  resource loads its schemas (Duke picked A).
  The `core/performance` skill shows the code.
  The Core form (`rpc.later`) is a row in core
  feedback, with create as the first asker.
- ADR 0198 is on main (`c8ff9584`,
  2026-12-11): a lazy module names what it
  takes. Duke asked for outside functions
  through `depends`; the old shape kept the
  whole library. The measure is in the hub
  folder under `m-foreign/`.
- Card `cli/module-rule` is Done (head
  `9d5463d8`, 2026-12-11): `tinker check` has
  the rule `tinker/module`. Its `ci` and
  `mutation` runs are green.
- ADR 0199 is on main (`8c3375bf`,
  2026-12-11): the check says which packages
  can be lazy. Duke: the goal is to tell what
  should be lazy, not to make every import
  dynamic.
- 0.42.0 is on npm (bump `2ac68307`,
  2026-12-11). It holds the rule
  `tinker/module`. The `release` run passed on
  its fourth try. The first three got a 500
  from the public signing log that npm uses.
- Card `cli/lazy-facts` is Done (head
  `25210026`, 2026-12-11): the check prints
  which packages can be lazy. The review found
  two wrong words; ADR 0199 gained a where for
  the first (`e964ea09`). Its `ci` and
  `mutation` runs are green.
- 0.43.0 is on npm (bump `10cd64b1`,
  2026-12-11). It holds the block of
  `tinker check` that says which packages can
  be lazy. The publish got the signing log's
  500 once more; a re-run of the failed job
  passed.
- Duke picked A on 2026-12-11 13:08 UTC: the
  check measures no first load in a browser
  (ADR 0199, decision 10). The one measure of
  the site is in the hub folder under
  `m-firstload/`.
- Nine issues came on 2026-12-12 from one
  reporter, #123 to #131: a 41k-line app moved
  to 0.43 from the template. None had repro
  code. Five investigators checked each claim
  on main; their reports and logs are in the
  hub folder under `triage/`.
- 0.44.0 is on npm (bump `568a5e72`,
  2026-12-12). It holds the words for six of
  the answers (`910ad6ec`) and the `ui-v1`
  lead's two Core type changes. #125, #127,
  #128 and #130 closed with it.
- Duke picked A on 2026-12-12 13:13 UTC: Core
  marks a built resource's promise as settled
  (ADR 0201, #126).
- Duke picked C on 2026-12-12 13:56 UTC: a key
  field holds a string, a finite number, a
  boolean or `null`, and `undefined` is
  refused (ADR 0202, #129).
- #123 closed, 2026-12-12. The site's fix is
  on main (`cc0b8f4c`, landed as `568f6f17`;
  `ci` and `mutation` passed). Duke said yes
  to the template push at 15:38 UTC: template
  v0.29.1 holds the same fix (`b0f300f`).
- 0.44.1 is on npm (bump `35bb8357`,
  2026-12-12). #126 closed with it: a built
  resource renders at once in `useResource`.
- 0.45.0 is on npm (bump `0dbac635`,
  2026-12-12). #129 closed with it: a key
  field holds a boolean or `null`.
- 0.46.0 is on npm (bump `ac771e20`,
  2026-12-13). #131 closed with it: on a file,
  `db` of `bunSqlite` is a read-only reader
  (ADR 0203, Duke picked C). Postgres needed
  no change: the same cases passed on Bun.sql
  and PGlite.
- #124 closed, 2026-12-13 (Duke picked B).
  The telemetry queue retries as OTLP says
  (`be4cf852`), and the telemetry capsules
  take `sampleRatio` (`31e7c7ba`, ADR 0204).
  No npm release: both are app code. The
  template has both since v0.30.1.
- 0.47.0 is on npm (bump `d0ed8a14`,
  2026-12-13). #134 closed with it: a closure
  that holds state passes `tinker/plain`
  (ADR 0205; Duke picked A, with guards).
- Card `cli/closure-names` is Done (head
  `c28dbb01`, 2026-12-13): a type, a class or
  an enum that a function declares is no read
  of an outer name. Its `ci` and `mutation`
  runs are green.
- 0.47.1 is on npm (bump `70abe659`,
  2026-12-13). It holds `cli/closure-names`.
- 0.47.2 is on npm (bump `01088486`,
  2026-12-14). It holds nine lifetime fixes
  in Core and React that the
  `core-react-review` lead landed. No one had
  released them four hours after their green
  runs.

## In flight

In the ledger:
`mission ledger tinkered/issues-zero --verify`.

- #136: the site part is on main as
  `9d8f19bb` (2026-12-15, ADR 0206). Its
  `ci` run 49439938578 and `mutation` run
  49439938568 passed. The card is Done.
- #136 stays open: it is about the template.
  The same change is commit `0d8750c` on the
  local branch `land-0302` of `tpl-046`, as
  0.30.2. It is not pushed.
- Its gates passed in a job slot
  (`trial-0302b.log`): 36 files, 243 tests.
- The template differs in one point: a tab
  shows a span on its console only with
  `spans` on. So its test sets `spans`.
- Next: Duke's yes for that push. Then push,
  `watch-tpl.sh`, and close #136 with the
  tag. The stream is `w136`.
- The review's leftovers are the Ready card
  `site/telemetry-loop-error`.
- #136 came from Duke's GitHub account, but
  an agent wrote it. Read it as a reporter's
  claim. The same holds for #137.
- The probe is `probe-136.test.ts` in the hub
  folder. Its log is `probe-136.log`. The
  precedent is under `prior-136/`.
- #137 is open (2026-12-14): a batch for cell
  writes. The repro held on main. The triage
  is a comment on the issue.
- Duke picked option B on 2026-12-15: ADR
  0207, `batch(work)`. The card is
  `core/batch-writes`, in Review. Its branch
  is `core/batch-writes`, in
  `../tinkered-batch-writes`, head
  `67cb2e6a`. The stream is `w137`.
- The writer's report is
  `writer-137-report.md`. An Opus reviewer
  reads the diff: its brief is
  `review-brief-137.md`, its report goes to
  `review-137-report.md`.
- After the review: one fix round, every
  gate again, push, a release, close #137.
- The writer found a stale name in ADR 0207
  d11: `WriteInDerived` is `WriteInRead`
  now. The lead fixes that word.
- `batch` has no glossary row yet.
- The round spec check runs in a job slot:
  `statechart.sh` in the hub folder. On main
  it shows 2 breaks: the spec is older than
  the fix `0ebef947`. The branch brings it
  to 0 breaks.
- #137 needs a release when it lands.
- The spikes for #137 are the worktrees
  `triage/wt-137a` (`batch`, +35 B) and
  `triage/wt-137b` (`setMany`, +26 B). Their
  logs are `spike-137a.log` and
  `spike-137b.log`. The precedent is under
  `prior-137/`.
- The app that found #136 and #137 is the
  mission app on this box. Its workaround is
  in its `app/src/paseo/feed.ts`.
- The sweep heartbeat runs every 6 hours.
- #130: a longer `optimizeDeps.include` list
  changed nothing in a run of the template's
  browser tests (`wtpl/browser-before.log`).
  It stays out of the template.
- The template is on Tinker 0.46. Its last
  release is v0.30.1 (`c4a031a`, 2026-12-13;
  its `gates` run 49062570275 passed). It
  holds the #124 changes. Duke said yes to
  each push, v0.30.0 and v0.30.1. A new push
  needs a new yes.
- Not checked for #131: macOS, where Bun
  uses the system SQLite and may read a URI
  name as an in-memory database.
- The proof and the trials of #131 are three
  test files in the hub folder, under
  `tpl-131/tests/`. Their logs are
  `proof-131.log`, `proof-131-fix.log` and
  `proof-131-pg.log`.
- The Postgres run needs a server:
  `tpl-131/issue131-pg.sh` starts one in a
  rootless podman container and removes it.
- The rpc entry of Core is near its cap:
  35,501 of 35,513 B on `e61783fb`. Core
  alone is 24,644 of 24,684 B. With `batch`
  the rpc entry is 35,531 B, at its new cap.
- #131, part 2: the `reportError` option is
  not in Tinker. The reporter was asked for
  code.
- One question to Duke at a time.

## Next steps

1. The sweep: `gh issue list --state open`. A
   new issue gets a leg and goes through
   `docs/issue-triage.md`.
2. The open issues, in the order of "In
   flight".
3. `core/async-dep-words` is Ready: the second
   asker of a core feedback row.

## Waiting on the human

See the ask legs: `mission road tinkered/issues-zero`.

## Traps

- No toolchain on vibea. `npx pnpm` fails inside
  the repo (devEngines): start it from `/tmp`.
- The offload copy has no `.git`. Two test
  files need one: the scripts run `git init`.
- No git hook runs here (`core.hooksPath` is not
  set). Run `vp check` through the gate before
  each push.
- An install inside a worktree sets that path
  for every worktree. A push then runs the
  whole test suite on vibea. So run `fmt.sh`
  through `offload`, never straight here.
  The undo: `git config --unset core.hooksPath`.
- Pin the gate to vibea2 (`--host vibea2`).
  On vibea, under load, a Core test passes
  its time limit (see below).
- A cli test must not read a file outside
  `packages/cli` by a relative path. A
  Stryker sandbox holds only the package, so
  each cli `mutation` lane stops in its dry
  run (#135). Check with
  `npx stryker run --dryRunOnly` before a
  landing that adds a cli test with a path.
- A `mutation` run takes about 85 minutes
  after a change to `closure.ts`.
- A `mutation` run also starts each night. It
  has its own queue, and the release reads
  push runs only. A push need not wait for it.
- That nightly run has ended cancelled since
  2026-11-29: the lane `cli-7` passes 5 hours.
  The Ready card is `repo/nightly-cli-7`.
- Before a Playwright bump, tell the perf lead:
  `mission send work/perf "<text>"`.
- The gate runs the site app's checks too.
  `ci` runs them, and a gate without them let
  a red bump through (0.40.0).
- A change to a site test changes the line
  count in `apps/site/tinker.graph`. Run
  `tinker graph --write` in `apps/site`.
- `stryker-sandbox.test.ts` in Core can pass
  its 30 s limit on vibea under load. It takes
  under 1 s on vibea2.
- The main checkout can hold another lead's
  uncommitted lines. Work in a worktree, and
  push with `git push origin HEAD:main`.
- `npm view` fails inside the repo. Read
  `registry.npmjs.org` with `curl`.
- `vp check` checks the format of `.md` too.
  In `TODO.md`, a list inside a card with text
  after it fails. Write the card flat.
  `fmt.sh` in the hub folder runs the formatter.
- A push to main while a bump's `ci` run is
  not done cancels that run. Check
  `gh run list --commit <full sha>` first.
- A new test file that reaches many cli files
  makes the `mutation` lane `cli-7` slow: 2
  hours on the 0.41.0 bump, 5 minutes before.
- Two site tests can fail on time when
  vibea2 is full: `play.test.ts` and
  `play-nav.test.ts`. Both wait for a
  compile. Run the gate again.
- A skill file may have 500 lines at most.
  `core/rpc` has 496, `core/performance` 498.
- No script checks the code in a skill's
  fence. Check a new example by hand, or in a
  test.
- The cli test "upgrade with no connection
  from the registry" failed once in the
  `mutation` lane `cli-7` (#133) and passed on
  the next push. It expects `ECONNREFUSED` in
  the text.
- The template `lagz0ne/tinker-app` is on Tinker
  0.46 (v0.30.1). A clone is in the hub folder
  under `tinker-app/`.
- A push from that clone needs the owner's
  name in the URL, as the main checkout's
  remote has it. Without it git takes another
  account and the push gets a 403.
- Send a gate's output to a file
  (`> gate.log 2>&1`). A failed run's output
  is cut in the tool, and the cause is lost.
- The Core build reads test files too. A new
  test with a string such as `"up"` can fail
  it (`private-fields.json`).

## How

The gate, from inside a worktree:

```bash
D=~/work/tmp/2026-12-08-tinkered-issues
offload --host vibea2 --timeout 55min -- \
  bash -c "$(cat $D/gate-land.sh)"
```

`env PART=rest` or `env PART=browser` before
`bash` runs one half of the tests.

One command with the tools on PATH:

```bash
offload --timeout 40min -- \
  bash -c "$(cat $D/with-tools.sh)" _ \
  'vp check'
```

## Start here

1. Read this file and the mission page.
2. Run `mission ledger tinkered/issues-zero --verify`.
   A FAIL or DO line is your first job.
3. Run `git log --oneline -10` and
   `git status --short`.
4. Run `gh issue list --state open`.
