# TODO — Kanban

The live board. Move a card between lanes; keep it in one lane only.
Long ticket notes and proof stay in [the track files](docs/roadmap/).

```text
Ready → Doing → Review → Done
         ↕
       Blocked

Parked = deferred; not scheduled
```

- **Ready:** approved and clear enough to start; ordered top to bottom.
- **Doing:** one card per lead. Name the owner, next step, and proof needed.
- **Review:** work is saved; review or checks still remain. Keep the owner and next step.
- **Blocked:** name the exact missing thing and the next step once it is available.
- **Parked:** an idea or deliberate deferral. Record what would make it worth starting.
- **Done:** proof was observed. Link the result; keep only recent cards here.

Finish approved work through Done. Blocked and Parked cards keep their true state.
[Earlier work and full migration history](docs/roadmap/archive/todo-2026-09-19.md).
[Done cards before the stack-v1 run, and the Parked cards removed on 2026-10-02](docs/roadmap/archive/todo-2026-10-02.md).
[Start cards closed by the sunset on 2026-11-01 (ADR 0122)](docs/roadmap/archive/todo-2026-11-01.md).

## Ready

- **cli/tests-shared-modules** — found on `cli/graph-state-lines`. Twelve test files give each app one link to the package's `node_modules`, and then run `tinker check` on the app. Vite writes a short-lived `node_modules/.vite-temp/*.mjs` there. The linter skips a real `node_modules` folder, but it walks into a link. So a check can stop with `lint/unknown Failed to open file` when another test removes that file. 2 of 12 runs failed under load. `state-line`, `marks`, `outside` and `budget` have the fix: a real folder, a link per package, and no link to `.vite-temp`.
  Owner: none yet.
  Next: make the folder and link each package in it, as `marks.test.ts` does, in the other files that run `check` with a whole link: effects, effect-tests, exits, graph, graph-rules, loose-watch, module-state, notice, reads, stages, unit-spread.
  Verify: six runs of each file at the same time, two rounds, all green.

- **react/batch-render** — from the review of `core/batch-writes` (#137, ADR 0207). No React test pins one render after a batch. Core's tests pin one telling and one build.
  Owner: none yet.
  Next: in `packages/react/tests/use-data-keyed.test.tsx`, with its render counter: 10 sets of one part in `batch` give 1 render of that part's panel and 0 of the others.
  Verify: the test passes, and fails when `batch` runs its work with no round; `pnpm run check` and the React tests green.

- **site/telemetry-loop-error** — from the review of `site/telemetry-window` (#136, ADR 0206). The reviewer read these four points in the code. No run has shown one.
  One: nothing handles an error a send loop throws. Main had the same shape before. Only a browser with no `AbortSignal.any` can throw there. After such a throw the queue still counts the batch as held.
  Two: a tab that closes with `pagehide` alone can start both hide requests from the close.
  Three: no real-browser test fires `visibilitychange` with the page hidden.
  Four: no test covers the byte half of the full-batch trigger.
  Owner: none yet.
  Next: a red test for the loop error first. Then one test for each other point, or a line that says why not.
  Verify: each point has a test that was red before its fix, or a reason on the card. `pnpm run check` and the site tests green.

- **cli/fix-text-order** — From the reviews of `cli/closure-pass`. `fixOf` picks a skill section by a part of its title first. "a plain function" is a part of the adapter finding's words, so only the order of the sections keeps the adapter's fix right. Pick by the code in backticks first, then by the title.
  Owner: none yet.
  Next: a brief. The change moves the pick for every rule, so list each rule's fix before and after.
  Verify: red without the change: with the two sections swapped, the adapter finding still prints the adapter's fix. `pnpm run check`, `pnpm run skills` and the cli tests green.

- **cli/pins-stryker-input** — ADR 0174. `tinker pins --json` adds `ops`: each changed op with `path`, `start`, `end` (its `run` body lines), `files` (traced files that reached it) and the shared `untraced` list. No new flag.
  Owner: Claude lead (thread "Judge test value with capsules and graph"); Opus writer.
  Next: after cli/tinker-pins lands.
  Verify: on the lab fixture, `--since HEAD` after editing `dispatch.sendOne` lists one op with its body range and `tests/dispatch.test.ts`; Stryker with that range and the ADR 0174 mutator list runs on it; `pnpm run check` and cli tests green.

- **tools/blueprint-mutation-lane** — found on `repo/mutation-in-ci`. `stryker run` in `tools/blueprint` stops in its dry run: "No tests were executed" (Vitest `related` finds no test for the mutated files). With `vitest.related: false`, one test fails under Stryker: "verify on the golden pair with no key prints zero findings" (`expected 1 to be +0`). Seen on main `721be1a0`. The lane is out of `mutation.yml` until this card is done.
  Verify: the lane's dry run passes; the lane clears 85; it is back in the `mutation.yml` matrix.

- **core/g110-wall-clock** — found on `core/rpc-contracts-value`. `build/private-fields.test.ts` G110 asserts a guard flags within 2,000 ms of wall clock. On this shared box (load 20-30) it took 2,027-6,567 ms and failed `ticket.sh` and `pnpm validate` with no code change (seen in two trees, one without the card's change). A test must not depend on the box's speed.
  Verify: G110 checks what the guard does, not how fast; it passes under load (for example 20 runs while a mutation lane runs).

- **core/paged-read** — GitHub #116, ADR 0195 (accepted 2026-12-09). A window whose `load` answers a page (`{ rows, next, more, total? }`) is a paged read: one list over its loaded pages, `board.more` for the next page, `page` on `board.status(read)`, and a reload of the loaded pages in order on a trigger. Core adds only `after` to `load`'s input.
  Next: measure both entries first. The rpc entry has 416 B of room (35097 of 35513 B) and the no-rpc entry 489 B (24195 of 24684 B). A need for more stops the card as Blocked, with the exact size.
  Verify: one test per ADR 0195 decision 1 to 8, at the public seam, red without its code; `pnpm run check` and the Core, React, bun and site tests green; `check-core-entries` within both caps, both sizes on the card.

- **skills/paged-read** — ADR 0195. After core/paged-read lands. `core/data` and `core/performance` name `order`, `size`, `after` and the page answer; the Core README's keyed remote data rules gain the paged read; the changelog says it. The glossary rows (page, cursor) are in.
  Verify: `pnpm run skills` and `pnpm run prose` pass; the skill's plain fence is a whole example.

- **cli/apps** — The template first: the cast-free board and todo pages with a `switch` per answer (project files `sure-right/union-cast-gate.diff`), the base config on `src/**`, scripts on `tinker`. Then Hedl (cast gate, 62 findings as gap rows) and acountee. Last, the site's `src/play/starter/**` (31 casts) leaves its gate exception. Needs 0.26.0 on npm.
  Verify: `tinker check: OK` in the template; its browser and server tests pass; Hedl's gap counts only go down.

- **skills/check-names-skill** — ADR 0143 decision 5. The template runs `tinker-analyze check` (tinker-app 0113472). Left: the lint messages for `tinker/one-door` and `tinker/floating`, and `MissingConfig` (`tinker/config`), name their skill. The template passes `roots: ["tinker/components", "src"]` to `tinker/cell-write`.
  Verify: a planted case per rule prints its rule id and `read: <skill>`.

- **skills/bun** — `@tinkered/bun` has no skill: `serve`, `ws`, `/client`, `/sql`, `/sqlite`.
  Verify: `pnpm run skills` passes with a `packages/bun/skills/bun/SKILL.md`; the pack holds it.

- **skills/hedl-move** — Hedl's six `.agents/skills/tinker-*` are app copies. Move what is library knowledge into the package skills; keep only Hedl's own rules in Hedl.
  Verify: Hedl's `AGENTS.md` points at the package skills; no fact is in two places.

- **analyze/map** — ADR 0129 S1. `packages/analyze`: the TS-checker pass from the scratch proof (project files `tinkered/plans/agentic-first/proof-callshape/`) as a tested tool: graph, call shapes, SARIF out. From the proof: a line on every `if` and exit; a file:line id per call site and exit; `break` and `continue` in loops; capsule exports read to their unit kind; a dispatch-by-table node with its hook and table.
  Verify: on Hedl c8f8770, 800 ops and 1124 edges; the 6 analyzer gaps close; the cancel-route SARIF has a line on every step.

- **analyze/lint** — ADR 0129 S2. Rules A1, A2, N1, E1, R1, each finding in one shape with file and line.
  Verify: Hedl gives 1 A1, 0 A2, 1 N1 (`sink.route`), 3 E1 findings; a planted case per rule fails.

- **analyze/route-span** — ADR 0129 S3. The tinker-app routes driver puts `http.route` and `http.response.status_code` on the span of the op a row runs.
  Verify: a Hedl route test reads both on that span.

- **analyze/conform** — ADR 0129 S4. `tinker-analyze conform --spans`: fitness (divergence 0), coverage C. Close the 6 analyzer gaps first; the 11 transport-dispatch ops become read-next pointers.
  Verify: Hedl suite gives 0 divergences; the absence list names file and line.

- **analyze/backtrace** — ADR 0129 S6. `slice <subject>` and `backtrace <failed run>`: path at file and line, candidate exits, read-next pointers; SARIF `codeFlows` out, shown to people in a SARIF viewer. Scratch: `backtrace.cjs`, `overlay.cjs`, `formats.cjs`.
  Verify: the Hedl talkSay run redraws to `talk.ts:106 raise Refused`.

- **devtools/pair** — ADR 0129 follow-up, in tinker-app `tinker/components/devtools/` (Duke 2026-11-09 06:54, 06:57). A capsule pair, as rpc: `devtools.server` runs the analyzer at start (each `bun --hot` reload) and turns each failed run into a backtrace, all SARIF in one data cell; `devtools.client` reads it by live remoteData and exports `<Devtools.Panel/>`, placed by the user. The same SARIF goes to `.tinker/devtools.sarif` for an agent. LLM-first setup: wired in the template's `cmds/dev.ts`, plus a `tinker-devtools` skill. Needs `analyze/map` and `analyze/backtrace`.
  Verify: in Hedl dev, a failing route shows its codeFlow in the panel and in the file; a file edit refreshes both.

- **analyze/effects** — ADR 0129 S5. GET-safe and query-in-loop findings.
  Verify: Hedl gives the 5 GET routes and 21 loop sites of the proof.

- **jev/review-enobufs** — `tools/jev/lib.mjs:80` runs `git` through `execSync` with the default `maxBuffer`, so a big range crashes with `spawnSync /bin/sh ENOBUFS`.
  Seen on `node tools/jev/review.mjs 5a9f13a9..154f5a2b` (a 123k-line diff).
  Verify: that command exits 0.

- **core/closing-no-any** — `closingOf` joins a layer's ancestors with `AbortSignal.any`. On Node 22 each call keeps a record on the root's signal, so a session resource that reads `ctx.closing` keeps about 180 B per session (ADR 0133, not done there).
  Verify: a `bench/heap-stop.mjs` row for a session resource that reads `ctx.closing` stays within 64 B.

- **hedl/tasks-keyed** — keyed data k07. Unblocked: Core 0.23.0 has the window (ADR 0139 2). In Hedl: the panel reads `where({ project }, { order: "-created", limit: 50 })`; the load takes `order` and `limit`; the projector calls `invalidate` for each notice; the tasks board has no session tag. k08 (checks, Inbox) and k09 (`remoteData` loses `config`) follow in the track.
  Verify: the e2e flows pass; a task change sends one member to a reader of that project; a reader of another project gets nothing.

- **core/size-guard-cast-yield-arg** — A cast that reaches a value through `yield`, `yield*` or a call argument (`Array.from(s)`, `const [{ layer }] = Array.from(s)`) still builds clean. TS 7 types these reads, so the never-less rule holds; this card flags them for safety.
  Verify: plants for yield, yield* and Array.from fail the build; typed controls stay clean.

- **cli/answer-read-tests** — ADR 0176. Two test gaps the reviewer left as nits on cli/answer-read.
  (1) No test has a server in another process or worker thread: 3 live mutants at `packages/cli/src/exits.ts:307` (the session check, the one-way check, the no-near-call path).
  (2) `place < own.place` at `packages/cli/src/exits.ts:312` has no test: two seeded calls in a row, the first leaves echo unread, the second reads ping; expect the echo finding.
  Next: after cli/answer-read lands.
  Verify: each of the 4 mutants is red; `pnpm run check` and the cli tests green.

- **eval/paired-conditions** — From the Hono v5 read (2026-12-09). Hono runs each agent aid with and without it, 5 to 15 runs a cell, and logs each CLI change against a run (`honojs/agent-dx`, the "Practical" suite; `honojs/cli` `docs/agent-dx-log.md`). Ours is not paired: ADR 0156 says the goal "is not measured", and `docs/roadmap/writer-trial/REPORT.md` says no group ran without Jev. So we do not know what `tinker check` and the skills each add.
  The suite: 3 change requests on the template (`lagz0ne/tinker-app`), graded by hidden checks, in 3 conditions that differ only in the named files.
  (1) **none**: `AGENTS.md` names no `tinker check` and has no skills block, and the `tinker` scripts are out of `package.json`; types, lint and tests stay.
  (2) **check**: `tinker check`, its script and its `AGENTS.md` lines; no skills block.
  (3) **check+skills**: the template as shipped.
  5 runs a cell with one cheap writer (`deepseek/deepseek-v4.1-flash`, the one in `tools/writer-trial/config.json`), trial limits on: 45 runs, at most $135 at the $3 cap.
  Each run records: hidden checks pass or fail, the writer's own "done" claim, model turns, tool calls, tokens, time, `tinker check` runs, dev server starts, and pattern kills (`pkill`, `killall`).
  Known models: Hono Agent DX; SWE-bench (hidden tests on a real repo); an ablation (one part taken out per condition); `benchctl ab` for the verdict words.
  Next: find the CUJ eval's files. ADR 0156 names that eval as the measure, and its results sit under `/home/paseo/cuj10/`: not in the repo, not on vibea. With them, add the condition setting there and use rung A's journeys as the hidden checks. Without them, add a template suite to `tools/writer-trial`.
  Verify: one results file with 45 rows, one per run, each with every field above; the three start trees differ only in the named files (the diff is on the card) and share one task text and one checker hash; in each condition's setup the golden app passes the hidden checks and a planted-bug app fails them; a report gives, for the check and for the skills, one of "helps", "costs" or "no difference we can see", with the pass counts and the median tokens beside it; the first entry of a dated log (Experiment, Findings, Change) is in the track's `PROGRESS.md`. A capped or crashed run counts as failed, never dropped.

- **core/async-dep-words** — Core feedback "Async deps force an async body", second asker 2026-12-11. A sync body over an async dep fails with TS2322 or TS2769 ("Property 'then' is missing"), and the words do not name the async dep. The error says which dep is async and that the body must be `async`. Types only: no runtime change, 0 B.
  Verify: a type test where the error text names the dep; `pnpm run check` and the Core tests green; both entry sizes unchanged.

## Doing

- **cli/tinker-pins** — ADR 0173. `tinker pins [root] [--since <ref>] [--json]`: the `exits` capsule gains a write hook and, under `TINKER_TRACE` / `TINKER_MUTANT`, traces and puts in one graph mutant (swap, empty, drop, fail) at a fact `tinker.graph` states; each mutant runs only the test files that reached it; prints each live one; exit 0 unless it cannot run. Probe and its results: project files `tinkered/plans/graph-mutants/`.
  Owner: Claude lead (thread "Judge test value with capsules and graph"); Opus writer.
  Next: reviewer re-checks the fix round (7d0cd3b5), then land.
  Verify: on the pattern lab, `tinker pins` prints the 7 live mutants the probe found (6 `dispatch.sendOne` swaps, `signup.join` drop of `signup.members`); `--since` with no op change prints 0 mutants; a planted check that pins `sendOne` makes its swaps die; `pnpm run check` and the cli tests green.
- **cli/near-lines** — ADR 0248 (Duke, 2027-01-02: "Build it as planned", on the prover for copies). Two functions whose code is the same but for one spot get a `near` line in `tinker.graph`, with an input where their answers differ. tla-ts (`tla`, pinned) runs each pair on every small input. A pair it cannot read gets no line.
  Owner: Claude (thread "Finish the open Tinker CLI work").
  Next: the pairs in `graph/same.ts`, the reader and the model in `graph/near*.ts`, the run in `prove/near.mjs`.
  Verify: `tests/near.test.ts` green: a pair with one other operator gets its line and its input; a pair that reads a clock gets none. Counts on six code bases in the ADR. `pnpm run check`, `pnpm -r run test`, `pnpm run prose`, `pnpm run skills` green; the `mutation` run green.

## Review

- **cli/run-external-code** — ADR 0216 (Duke, 2026-12-20: Reylo replaces Drizzle in the template, B; the switch is a `tinker.json` key, 1). `"runExternalCode": true` lets `tinker check` run TypeScript 7.1 content mappers: the types stage passes `--runExternalCode` to `tsc` or `tsrs`; the graph opens the TS 7 API with `runExternalCode`. The CLI's TS API copy moves to 7.1.2 (7.1.0-beta types a mapped import as `any`), `tsrs` to 7.1.0.
  Owner: Claude lead (thread "Revisit reylo as Drizzle replacement").
  Review: NOT READY, one finding (an app on tsrs 7.1.0-beta got an empty graph, exit 0). Fix round: a `tsrs` that is no 7.1.x release stops `graph` and `check` with exit 2 and names the upgrade; its test is red without the fix.
  Next: land.
  Verify: `tests/content-mapper.test.ts` 4/4, 3 red on main, the graph test red without the API option; cli tests 436/436; `pnpm run check` and `pnpm run prose` green.

- **repo/public-build** — Run the public build on GitHub.
  Owner is core-react-review.
  Commit `85eba4a8` restores the public CI jobs and moves release, the Core copy, status and the site build to GitHub.
  The server makes the Docker image and deploys it.
  All 48 workflow checks passed.
  The two site files matched after unpacking and the server file could still run.
  Next, check the full tree and get approval for one push.
  Verify CI, all 37 CLI reports, the score floor of 85%, both release checks and the live playground.

- **repo/hosted-mutation** — Run mutation checks on GitHub again.
  Owner is core-react-review.
  The repo is public again.
  Local commit `37c35294` uses GitHub Ubuntu 24.04 for mutation jobs and the CLI score.
  All 133 local checks on the workflow passed.
  Next, get approval for the new commit and label only the first runner for deployment.
  Verify the push and the next nightly run on GitHub.
  Each must have all 37 CLI reports and a score of at least 85%.

- **repo/gate-fixes** — Keep the 0.49.0 checks and split the work.
  Owner is core-react-review.
  Commits `1a5ef224` and `6e57fc79` split two CLI jobs into 14 jobs.
  Each of the 51 CLI files under test has one job.
  All 3,012 mutations in the two jobs remain.
  The score check rejects 36 reports and a score below 85%.
  The full test run passed on `c23ee46b` after the site test timed out on an earlier run.
  The hosted workflow keeps the same tests and allows one waiting nightly run.
  Next, run the full checks on the new commit before the push.
  Verify CI, mutation, deployment on the first runner and the next nightly run.

- **repo/nightly-cli-7** — Split the CLI mutation checks from 12 jobs to 25.
  Owner is core-react-review.
  [The 0.49.0 push](https://github.com/lagz0ne/tinkered/actions/runs/49736287883/job/153224112761) hit the same five-hour limit as the nightly runs.
  The new jobs split whole files by count.
  New files go to `cli-7-rest`.
  A fresh cache keeps 2,395 moved results out of that job.
  The local replay of [12 reports](https://github.com/lagz0ne/tinkered/actions/runs/49724177585) kept all 8,880 results and the score of 88.45%.
  Next, get Duke's approval to push.
  Let the push fill 14 empty caches and the next nightly run check all files.
  Verify that both runs pass with 25 reports and a CLI score of at least 85%.
  A timeout should open an issue.
  A person who stops a run should get no issue.
  Leave that change for a separate card.

- **react/group-release** — Ship grouped reads in 0.49.0.
  Owner is core-react-review.
  [ADR 0213](docs/decisions/0213-grouped-use-data.md) covers React and the CLI graph.
  The 179 React tests passed.
  The scope model reached 36 states with no breaks.
  Verify CI, mutation, the six npm packages and the playground.

- **release/0.48.2** — Ship the two Core fixes.
  Owner is core-react-review.
  The local checks and tests passed on the packed Core fixes.
  Next, verify CI, mutation and the release on GitHub.
  Check that npm serves all six packages at `0.48.2`.

- **core/mutation-seeded-random** — Core's mutation run loads its own source and replays seeded ids.
  Owner: Codex lead; Haiku writer.
  Review: [code READY on d188bacb](/home/paseo/plans/mutation-fix-review.md).
  Proof: gates on `d188bacb` exited 0; plain pass 900 tests; full mutation 86.11, floor 85, exit 0.
  Next: the lander lands `core/mutation-seeded-random` and marks it Done.
  [Core progress](docs/roadmap/core-v1/PROGRESS.md#coremutation-seeded-random).

- **core/start-timeout-and-hose** — ADR 0119.
  Owner: lander. Next: land after mutation.
  Verify: Core 920, dist 1164, ticket exit 0; size 16,360 B within the 16,384 B cap.
  Proof: [Core progress](docs/roadmap/core-v1/PROGRESS.md#final-startup-fixes).

## Blocked

## Parked

- **core/keyed-list-of-other-cell** — found by the review of `core/keyed-one-map`. `preset(B, a.get())` gives a list of cell `A` to cell `B`. When the two cells have different `key` functions, `B` reads by the keys of `A` (old), and since ADR 0227 `A` can also read by the keys of `B`. The fix: admit a list as it is only when the same `key` function made it. It needs about 20 B more than the caps have, and no app does it. Restart: an app that presets one keyed cell from another, or room under the caps.

- **core/keyed-look** — one write into a chain of n keyed resources makes n x n looks, because each `get` starts a new pass over all that is above it. A count of changes in place of the pass gives n looks, but the form that was tried gave an old value in three cases: a source dropped by its last watcher, a read while the source builds, and a nearer namespace bucket. The longest chain in our five apps is 3, where it saves about 0.01 ms a write. `resource-keyed-current.test.ts` holds the three cases. Numbers: [the learnings](research/learnings/2026-12-23-keyed-look.md).
  Restart when: an app has a chain of 10 or more keyed resources, or its profile shows `BuiltEntry.fresh`.

- **cli/graph-module-names** — `tinker.graph` names the functions an operation takes from a lazy module. The report of ADR 0199 says which units use a package, so this waits.
  Restart when: someone needs those names in the committed graph, for review.

- **cli/init** — From the Hono v5 read (2026-12-09). `hono agent-init` sets up an app in one command and writes its `AGENTS.md` block between markers, so a second run replaces it. Ours is five steps by hand in `docs/start.md`. `tinker init [root]` would write `intent.skills`, the `AGENTS.md` block, the `tsconfig` `extends`, the lint `gates` and the check script. It is a new command: ADR 0156 keeps a fixed list and names `tinker new` as an idea only, so an ADR comes first.
  Restart when: Duke asks for it, or an app set up by hand is found with a step missing.

- **analyze/statechart** — ADR 0129 parked part: state moves from code (checker-narrowed writes, lint M1). Restart once the `analyze/*` cards are Done.

- **core/size-13k** — the rest of the path to 13 KiB, with the same API.
  Parked 2026-10-06 (user: good for now). Measured, not landed:
  cheaper namespace and resource code 871 B, cheaper hook code 503 B,
  shorter error text 184 B, one tagged-call fast path 356 B (speed risk).
  Restart when Core nears its 16 KiB cap again. Patches and reports: `~/.cache/size-research/`.

- **core/held-controller-free-slow-close** — clear `cell` and `prev` in `finishLayer`'s loop (`index.ts` near :4027)
  and in `freeData`'s not-moved branch.
  Restart when: a fast-close free keeps `lifecycle` level, so every path frees at once.
  Verify: a GC probe shows freed on every path; `lifecycle`, `session` and `taggedres` not B slower (N=61).

- **core/traceparent** — one W3C `traceparent` helper for every package.
  Parked 2026-10-05: no package parses `traceparent` today (hono, http, and nats are gone).
  Restart when a package needs to read or write the header.

- **core/span-clock-reads** — GitHub #24, a parked decision (Duke 2026-10-19: "no trade-off until we know the intention"). With `observe` on, Core reads the clock on span open, on span close and on each log line. Measured on main `d109390`: `currentTimeMillis` self time is 26% of `opobs`, 19.2% of `oplog` and 9.4% of `requestobs`; in a real Start request it was 0.23 to 0.41%. Options: keep it (exact time per event); one read per run, shared by span open, logs and close; a cached time per event-loop turn, as nginx `ngx_time_update`, Linux `CLOCK_MONOTONIC_COARSE` and Envoy's cached `TimeSource` do. Risk: it changes the time resolution in spans and logs (ADR 0034).
  Restart when: Duke names what the time in a span is for, or a profile of a real app request (not a bench) shows the clock reads above the 0.41% seen in Start.

- **core/resource-observe-off** — GitHub #25, a parked decision. A resource option such as `observe: false`, checked in `openSpan`, as `namespace({ observe: false })` does (ADR 0119). It is a new public option, so an ADR comes first. Measured on tinker-app `e3d44fa` (start-min SSR): 3 of 4 spans per request were Start's own wiring resources (`request.renderLifetime`, `request.close`, `router.tabLifetime`); a test build that skipped them took telemetry under the middleware from 1.64% to 0.07%. Cost: under 40 B gzip, and fewer spans for the inner parts of a framework. Start went out on 2026-11-01 (ADR 0122), so the measured case is gone.
  Restart when: a package or an app shows the resource spans of its own wiring as a measured cost per request.

- **cli/graph-review-facts** — GitHub #91 (easel). The graph as the source of a design review: the states and moves of a screen, the impact set of a change, an approval that turns to "changed" when its reach changes. Built: view lines (#58), the `tinker/unit-spread` finding for an operation made from a spread (0.35.6), and names in place of most `?`. Open, as the issue lists them on 2026-11-29: A2, the source file on each operation line, as a view line has; A3, the operations each case of a view runs (`runs{denied:home.askAgain}`); A4, the input kinds of an operation (`takes{approve,reject}`); A5, an edge from a view to its child views; A6, a line for each view, also one with no reads and no runs; A7, a contract member to its operation; B, `tinker graph --json`; C, `tinker graph impact <paths>` and `tinker graph reach <view>`; and the cause of the `calls{?}` and `faults{?}` lines in `cli.*` (81 each at 0.34.22).
  easel's order of value: real names in `uses{}` and `calls{}`, then A5 and A6. Check each item against the CLI README before a start.
  Restart when: Duke picks one item (one at a time, each its own card), or easel runs its three spikes again and names the item that fails one.

- **cli/stage-facts** — GitHub #97 (easel). A package outside Tinker adds a primitive of its own. Built in 0.36.3: a marker (ADR 0177), a mark line (ADR 0178), a stage from outside (ADR 0179). Open: a facts file of a stage that runs the app, and what `tinker check --write` means for it; who refuses a `?` in a mark; one doc and one skill on how to extend (`core/extend` in the issue).
  The two Core asks of the issue are rows in [core feedback](docs/roadmap/core-feedback.md): the whole state of a scope, and a unit kind from outside.
  Restart when: a package's stage needs a committed facts file (easel's explorer is the first one), or a second package asks.

- **harness/package** — GitHub #115. `@tinkered/harness`: an agent loop on Core as a package in this repo (a turn, a door for each tool call, a budget, four guard slots, sessions in a store). Duke 2026-12-09 05:42 UTC: not in this repo now; it is an outside package on ADR 0177 to 0179 (a marker, a mark line, a stage). It is the third try: `@tinker/harness` (ADR 0043) and Tinkerer (ADR 0053) went out on 2026-10-02. The reporter's proof: 159 tests on a fake wire, and a gym of 312 plays inside the noise of pi; their live turns still run on pi. Open in the issue: a pump in a start hook holds the close of the scope until each turn ends.
  Restart when: a second app asks for the loop, or the reporter's live turns run on it.

None. All Parked cards were removed on 2026-10-02 (user); they are kept in the archive linked above.

## Done

- **cli/copy-size** — ADR 0247 (Duke, 2027-01-02: "make sure we are doing generic thing", then "I follow your recommenda"). A new copy is a finding only from 50 tokens and 5 lines, the defaults of jscpd. A smaller one is a fact that `--write` takes. The 15 nodes of ADR 0245 came from two apps: they decide only what the graph lists now.
  Owner: Claude (thread "Finish the open Tinker CLI work").
  Done: `measured` and `bigMin` in `packages/cli/src/graph/same.ts`. Released as 0.68.0. Open for Duke: what to do with the prover steps. It reads about 1 in 100 functions of three libraries, and 15 in 100 of a Tinker app that did not set the number; there it added one pair to what the shape finds.
  Proof: `tests/new-copy.test.ts` (28 tests) green. On five code bases the same lines at the size are 9, 19, 21, 7 and 70 (they were 135, 96, 150, 32 and 341). All package tests green. Mutation pick on the changed lines: 34 of 34 killed. On main: `ci` 53270900365, `mutation` 53270900417.
- **cli/new-copy** — ADR 0246 (Duke, 2027-01-02: "Yes, should be an error"). A same line that the committed `tinker.graph` does not know is the finding `tinker/same`, and `--write` does not write it. Known: the file has the same code in as many places or more, or it has each of the places. A file with no same lines yet takes each one at its first write.
  Owner: Claude (thread "Finish the open Tinker CLI work").
  Done: `sameAgainst` in `packages/cli/src/graph/same.ts`, `fileRows` in `graph.ts`. Open, asked to Duke on 2027-01-02: the least size of a copy that fails. The 15 nodes came from two apps; on three libraries that size marks one-line glue. jscpd's default is 50 tokens and 5 lines.
  Proof: `tests/new-copy.test.ts` (12 tests) green. All package tests green. Mutation pick on the changed lines: 45 of 47 killed (95.7 %).
  Landed: 0.67.0, 2027-01-02 (4ea3cb1). ci 53264039000, `mutation` 53264039004 and release 53264820399 green.

- **cli/same-lines** — ADR 0245 (Duke, 2027-01-02: "let's include and move on"). `tinker.graph` gets one `same` line per function whose code is in two places or more: the same but for the names of its own variables. More places than `limits.copies.max` is the warning `tinker/same`. Format 7. It is step 1 of three: the next two judge look-alikes with tla-ts (the input where they differ, then the proof).
  Owner: Claude (thread "Finish the open Tinker CLI work").
  Done: the finder is `packages/cli/src/graph/same.ts`; the facts are kept by file. What a new copy does to the check is ADR 0246 (card cli/new-copy).
  Proof: `tests/same.test.ts` (37 tests) and two in `limits.test.ts` green. On two apps (1,100 and 743 operations) 135 and 96 lines, a sample of 10 read by hand, all true copies. All package tests green (cli 898). Mutation pick on the changed lines: 103 of 113 killed (91.2 %).
  Landed: 0.66.0, 2027-01-02 (1b5d175). ci 53260146254, `mutation` 53260146229 and release 53261291184 green.

- **cli/exits-start-timer** — found while an app of 212,000 lines moved from 0.49.0 to 0.60.0: four of its tests pass alone and fail under `tinker check`. When the reads check asks, `exits` has a `start` hook that marks the scope's start (a3ac3709). Core gives a scope with a start hook its `startTimeout`: a `clock.sleep(10_000)`. So a test that counts the sleeps of its clock, or the calls of `clearTimeout`, sees one more, in `tinker check` only.
  Owner: Claude (thread "Finish the open Tinker CLI work").
  Done: Duke picked (b) on 2027-01-01, ADR 0244. A `run` event has `starting`: true while the root's start hooks run. `exits` reads it and has no `start` hook, so Core arms no start timer for it.
  Proof: three tests red on a6c15ea and green now: two in Core's `start-gate.test.ts` (`[true, false]`, and `[false]` for a call on the starting handle), one in `reads.test.ts` (a test clock counts no sleep; it was `[10000]`). All package tests and `pnpm validate` green; Core 25,670 B and 37,844 B, caps unchanged. Mutation pick: Core's changed lines hold no mutant, the CLI's 5 of 5 killed. The start machine has no new state or step, so its spec did not change and no spec run was made.
  Landed: 0.65.0, 2027-01-01 (cbd1d41). ci 53213805832, `mutation` 53213805958 and release 53214372050 green.

- **skills/step-earns-operation** — Duke, 2027-01-01, the option "Correct the skill only". The `core/operation` skill, "a long run body", says when a step gets its own operation: two or more units use it, it is a step of its own, or its caller goes over 15 without it. Else its lines stay in the caller. No new check. ADR 0243.
  Owner: Claude (thread "Finish the open Tinker CLI work").
  Proof: `pnpm run skills` green with the skill at 499 of its 500 lines; the example's operations type-check and run in a scratch test. To see later: in the largest app, 18 % of one week's new operations were simple with one user; the share must go down.
  Landed: 0.64.2, 2027-01-01 (f67f5b82). ci 53154441707, `mutation` 53154441709 and release 53155077019 green.

- **cli/upgrade-in-monorepo** — found when an app of 212,000 lines moved to 0.60.0. `tinker upgrade` in the app folder of a workspace stopped with "no lockfile at <the app>": the lockfile of a Bun or pnpm workspace is at its top. It now takes the nearest lockfile, up to the repo's top, and installs there. ADR 0192, As built.
  Owner: Claude (thread "Finish the open Tinker CLI work").
  Proof: two tests in `upgrade-install.test.ts`, red before the fix: a workspace with `bun.lock` and one with `pnpm-lock.yaml` at its top move each `@tinkered/*` key of the app and start the new CLI in the app. A third holds the limit: no lockfile is read above the repo's top, and none above an app in no repo. An app with no lockfile still gets the line. The pick on the changed lines: 18 of 21 mutants killed here, and a test for the one that showed a refusal with no test.
  Landed: 0.64.1, 2027-01-01 (1f97aa2c, 6e321f51). ci 53141125586, `mutation` 53141125559 and release 53141711403 green.

- **core/size-split** — Duke's PR 182. A bundle leaves out keyed data, tracing and the remoteData server when the app does not use them; `tinker build` and `@tinkered/core/linked` are gone. ADR 0242.
  Owner: Claude (thread "Finish the open Tinker CLI work").
  Proof: every gate and `pnpm validate` green on the merged tree. The first `mutation` run on main (1af23c49) stopped the release: Core 78.44 and the CLI 80.14 on the changed lines. `804e6e9c` adds the tests; the Core lane gives 86.22.
  Landed: 0.64.0, 2027-01-01 (1af23c49, 804e6e9c). ci 53136388104, `mutation` 53136388154 and release 53137457653 green.

- **cli/no-walk** — Duke, 2026-12-28, the option "Remove the walk too". `tinker walk`, `@tinkered/cli/walk`, its key and its skill are gone. ADR 0240.
  Owner: Claude (thread "Tìm phần CLI còn thiếu").
  Proof: the CLI's tests and the help texts in `main.test.ts` on `ecdcf8e0`; the score job counts its own lanes.
  Landed: 0.62.0, 2026-12-28 (ecdcf8e0). ci 52231136297, `mutation` 52231136239 and release 52232366382 green.

- **cli/no-state-lock-lines** — Duke, 2026-12-28: "if we can't prove the value, we'd rather clean our mess up". The `state` and `lock` lines of `tinker.graph` and `graph.states` are gone, with their code and tests. ADR 0239.
  Owner: Claude (thread "Tìm phần CLI còn thiếu").
  Proof: the largest app runs 0.62.0; its graph took 83.6 s before and 35 s after, one run each (the owner thread's handover note of 2027-01-01).
  Landed: 0.62.0, 2026-12-28 (7c81c62c, released at ecdcf8e0). ci 52231136297, `mutation` 52231136239 and release 52232366382 green.

- **cli/graph-states-off** — Duke, 2026-12-27: "at least if [an agent does not] see that value let them turn that off, or prove its value". `"graph": { "states": false }` in `tinker.json` leaves the state and lock lines out. ADR 0238.
  Owner: Claude (thread "Tìm phần CLI còn thiếu").
  Proof: two tests, red before the change (`state-line.test.ts`, `build.test.ts`). On an app of 212,000 lines the graph takes 43 s in place of 69 s with `tsc`, 32 s in place of 63 s with `tsrs`. A second Claude reviewed it and found that the first form still read the code for the lines; `engine-requests.test.ts` pins that.
  Landed: 0.61.0, 2026-12-27 (88647a1b). ci 52136191286, `mutation` 52136191230 and release 52137282281 green. The first `mutation` run (52132976177) stopped the release at 83.3: one fault of six lived, and the new test in `engine-requests.test.ts` kills it.

- **cli/graph-one-pass** — Duke, 2026-12-27: "we need to do final judgement on our build", with his standing "if we can fix and make it faster, do that autonomously". The graph stage got slower in 0.53.0; a change now goes through the names of an app in one pass. ADR 0233 d9 and d10.
  Owner: Claude (thread "Tìm phần CLI còn thiếu").
  Proof: `packages/cli/tests/state-large.test.ts`, red on 0.60.1 by its time (54 s, now 2.3 s); the graph of a large app in 62 s, 77 s before, the same to the byte there and on six smaller apps. A second Claude reviewed it: ready.
  Landed: 0.60.2, 2026-12-27 (936383d1). ci 52083252739, `mutation` 52083252715 and release 52084180106 green.

- **bun/one-link** — found while an app of 212,000 lines moved from 0.49.0 to 0.60.0: its first page passed its size limit. A page with only `ws` also carried the HTTP client. Both default clients are marked `@__PURE__`.
  Owner: Claude (thread "Tìm phần CLI còn thiếu").
  Proof: `packages/bun/tests/one-link.test.ts` bundles a page from the built package, and is red without the mark; the link code of a page goes from 3,465 to 2,704 B gzip.
  Landed: 0.60.1, 2026-12-26 (48974d15). ci 51941732102, `mutation` 51941732098 and release 51942641928 green.

- **cli/unused** — the same ask of Duke, #168, and his pick "A warning in tinker check": `entries` in `tinker.json`, and `tinker/unused` for a unit that no entry reaches or a cell that nothing reads. ADR 0237.
  Owner: Claude (thread "Tìm phần CLI còn thiếu").
  Proof: `packages/cli/tests/unused.test.ts`; 91 units named on five apps, each checked a second way with `tsc`; 231 of 259 planted faults found. The published 0.60.0 names the three of #168.
  Landed: 0.60.0, 2026-12-25 (736945d4). ci 51815324971, `mutation` 51815324888 and release 51816928392 green.

- **cli/pins-one-run** — Duke, 2026-12-25: "Actually all of those" (issues #164 to #169). #165 and #166: `tinker pins` takes one test run for its trace, none after a green check, says how far it is, and a test file of another runner stops nothing. ADR 0235.
  Owner: Claude (thread "Tìm phần CLI còn thiếu").
  Proof: `packages/cli/tests/pins-runs.test.ts` and `pins.test.ts`; the app of #165 in 2.4 s after a check, 14.4 s on 0.58.2. The published 0.59.0 passes over a Playwright file.
  Landed: 0.59.0, 2026-12-25 (9b833e4b). ci 51809312018, `mutation` 51809311836 and release 51810728805 green.

- **cli/build-aot** — the same ask of Duke, #169: `"aot": true` in the `build` of `tinker.json`. ADR 0236.
  Owner: Claude (thread "Tìm phần CLI còn thiếu").
  Proof: `packages/cli/tests/build.test.ts` and `content-mapper.test.ts` for both kinds of binary; the template's server: first answer 32 ms, not 68. The published 0.59.0 builds the app of #169.
  Landed: 0.59.0, 2026-12-25 (d56d0e0b), with the runs above.

- **cli/failed-report** — Duke, 2026-12-25: "Actually all of those" (issues #164 to #169). #164 and #167: a failed check names what ran and what did not, and one test run shows every exit. ADR 0234.
  Owner: Claude (thread "Tìm phần CLI còn thiếu").
  Proof: 15 tests in `packages/cli/tests` that fail on 0.58.2. The published 0.58.3 shows all 7 missing exits of a small app in one run.
  Landed: 0.58.3, 2026-12-25 (c5777fce). ci 51802989170, `mutation` 51802989208 and release 51803673399 green.

- **cli/check-scale** — Duke, 2026-12-25: "The walk and build cli actually made the build and check worse". On an app of 212,000 lines `tinker check` ran out of memory and its graph did not end. ADR 0233, with #149 and #150.
  Owner: Claude (thread "Tìm phần CLI còn thiếu").
  Proof: the numbers are in the ADR. `state-large`, `stages` and `tool-output` have tests that fail on 0.58.1.
  Landed: 0.58.2, 2026-12-25.
  After: ask Duke if the check may take the type errors from the CLI's own TypeScript, which saves `tsc` (35 s, 8.8 GB on that app).

- **perf/core-react-0581** — Duke, 2026-12-25: "optimize the hell out of the core and react code. Speed speed speed, then size size size". Work in flight is a count, a signalled call ends in place, each layer has its own closing signal, an rpc call has one record, and `useData` shares a store that holds no value. No API change.
  Owner: Claude (thread "Make Core and React faster").
  Proof: [the learnings](research/learnings/2026-12-25-core-react-speed.md) have the numbers. Two reviews; each fault they found has a test that is red without its fix. Seven code models and two random plays on the new Core: no new break.
  Landed: 0.58.1, 2026-12-25 (9bb48a1c). ci 51735390060, `mutation` 51735390069 and release 51736274203 green.
  After: the list of private names is written again, Core 25,469 to 25,397 B (72 B less), no code changed. It ships with the next release.

- **cli/walk-lanes** — ADR 0232 (Duke, 2026-12-25: "how long is the walk, and how might we speed it up"). `--lanes` shares the walk itself, a call is made once in a state, and `pgWorld` reads the rows with a function of the database.
  Owner: Claude (thread on what the CLI lacks).
  Verify: `packages/cli/tests/walk-lanes.test.ts`, `walk-command.test.ts`, `walk-search.test.ts`, `walk-world.test.ts`.
  Proof (2026-12-25, 4 cores): acountee, 60 states, 105 s to 32 s with four lanes; Mission, 100 states, 23.8 s to 12.0 s; the same findings, and one lane and four give the same bytes; planted faults 19 of 24 before and now; 14 of 14 lost locks found.
  Landed: 0.58.0 on npm, 2026-12-25 (9ae23ca9). ci 51723372497 and `mutation` 51723372477 green. The published package gives the same output as the local build.

- **cli/walk-command** — ADR 0231 (Duke, 2026-12-25: "Try B"). `tinker walk [root] [--at-once [--lanes <n>]]`: `walk` in `tinker.json` names the file that opens the app, Bun loads it in a process of its own, and the lanes share the pairs of calls.
  Owner: Claude (thread on what the CLI lacks).
  Verify: `packages/cli/tests/walk-command.test.ts` (10 tests; two of them need `PG_URL`), `tests/walk-world.test.ts`.
  Proof (2026-12-25): the same findings as the test file on mail and acountee; acountee, 34 pairs: 217 s with one lane, 125 s with four, the same nine findings; a killed lane, a killed command and Ctrl-C leave no process. Fixed on the way, each red first: `pgWorld` could not put back a table with the name of a Postgres type, nor one with a generated column.
  Landed: 0.57.0 on npm, 2026-12-25 (46d153e1). ci 51700597135 and `mutation` 51700597141 green.
  After: 0.57.1, the walk sends no input that the schema refuses (`tests/walk-search.test.ts`, two tests red first). Seen on acountee.

- **bun/keep-alive** — done 2026-12-25 (ADR 0230; Duke, 2026-12-25: "keepAlive in ws.client"), in 0.56.0. The page asks a silent link and drops it with no answer. The server did not change.
  Proof: `packages/bun/tests/keep-alive.test.ts` (four tests red on main before, each review fix red without it); a real cut of 10 s: a fresh step after 0.4 to 2.5 s, 8.2 s without; Opus convention-review NOT READY, one fix round (all items); ci 51697746009 and mutation 51697746004 green on `7f9ee384`.

- **cli/walk** — done 2026-12-25 (ADR 0229), in 0.55.0. `@tinkered/cli/walk`: `walk` calls every operation of the real app from its schemas, state by state, and holds each call to shared rules; `atOnce` runs each two calls at the same time through a gate on the Postgres wire. Proof: each of acountee's 14 locks taken out alone is found, and the unchanged app gives no report on its PR and invoice pairs; mail, 10 of 10 planted lost `where`s; ci 51680502912 and `mutation` 51691797487 green on fd43ac28 (walk lanes 92.9, 88.0, 84.5; the package 88.6); 0.55.0 on npm.
- **core/reader-ends-at-closing** — done 2026-12-24 (ADR 0104), in 0.54.3. A `remoteData` reader followed the work signal. So `close({ graceful: true })` never ended with an open board, and an answer in the one step between a forced close and its abort was an unhandled `Disposed` (CI run 51610074530). It follows `closing` now. Proof: two tests in `packages/core/tests/remote-data-edges.test.ts`, both red without the fix; Core tests 1,810; ci 51618293575 and mutation 51618293675 green on bdadaa98.

- **cli/serve-line-forms** — done 2026-12-24 (ADR 0218), in 0.54.3. A `serve` line reads an operation of a capsule whose config is filled, and a hook list in a `const`. Proof: `packages/cli/tests/serve-forms.test.ts`, six of the new forms red without the fix; mission 47 of 47 addresses known; the graphs of Hedl, omarchy-mail, acountee and the template do not change.

- **site/preact** — ADR 0228 (Duke, 2026-12-24). The site draws with Preact, in the tab and on the server. The benchmark has a page of its own with React.
  Verify: the site tests; the same walk of clicks on the React build and this one; start code 159 to 101 KB gzip.

- **core/keyed-one-map** — done 2026-12-24. ADR 0227 (Duke: "How about the keyed data, can we make that way faster"). A write of a keyed cell takes the map of members from the value it replaces, in place of a copy; a held `where` reader does the one edit to its last answer. On main as `8674e7ba`, in 0.54.2.
  Proof: `pnpm validate` green; `ci` 51581741463 and `mutation` 51581741490 green; npm has 0.54.2. The review said READY for the code on the second look; its first look found a wrong list, now a test. Random plays give the same lines on 0.54.1 and on this Core. On the published package, 100 `set`s in 1,000 rows: Node 13 to 0.5 ms, Bun 2.2 to 0.2 (a shared cloud machine, not the box queue). Caps 25475 and 36455 B.

- **site/no-gap** — Duke, 2026-12-24: "Yes, start the new one first". The playground is a Dokploy Application, `tinkered-playground`, in place of a Compose app. Docker Swarm starts the new container, and the old one stops when the new one is healthy.
  Proof: on a test address, an old version to a new one, 491 requests, none failed at the switch. On playground.tini.works, two loops of requests while the old app stopped (4c6ef516): each answer was 200.
  The old Compose app is stopped, not deleted. The first two tries of the move started it again: `curl | grep -q` fails under `pipefail`, so the check missed each good answer. The first try gave 12 s of errors.

- **cli/build-and-dev** — ADR 0218, 0220: `tinker build` makes the page and the server binary with the shortcuts the graph proves; `tinker dev` runs both in full; `tinker check` compares each kept answer in the tests (Duke, 2026-12-23: "a part of the cli (build and dev)", "The server and the page").
  Owner: Claude (thread "Generate shortcut paths from the graph").
  Done: released in 0.54.0 (`mutation` run 51536980752 green) and 0.54.1 (51539274601): a built server no longer reads the `bunfig.toml` of its folder.
  The template (0.33.0, 3c59c39) and omarchy-mail (5784a2d) use both commands. Hedl keeps its own build: the shortcuts give it no speed.
  Verify: `packages/cli/tests/build.test.ts`, `linked.test.ts`, `packages/core/tests/shortcuts.test.ts`, `packages/bun/tests/linked.test.ts`; copies of the template and omarchy-mail build and pass `tinker check`; wait per call in ADR 0220.

- **bun/small-body-no-copy** — `serve` hands on a small body of a known length with no copy stream (Duke, 2026-12-23: "equal or higher speed than hyper", "low hanging fruit first").
  Owner: Claude (thread "Generate shortcut paths from the graph").
  Done: released in 0.54.0; `mutation` run 51536980752 green.
  Verify: bun tests green, two new ones in `tests/serve.test.ts`; server CPU per small HTTP call 63 to 42 µs, middle of three turns in the cloud container (not `benchd`; Hyper 13 µs on the same run).

- **site/no-needless-roll** — Duke, 2026-12-24: "the page is down". A deploy stops the one container before the new one is healthy, so the page answered 404 for up to 2 minutes. Of the last 11 deploys, 4 changed nothing in the site.
  Now the deploy script does not roll when the new image is the live image.
  Verify: the script with stand-ins for `docker` and `curl`: same image, no roll; new image, or no healthy container, a roll. After this push, `playground` says "already live as".

- **site/fast-play** — ADR 0226 (Duke, 2026-12-24: the code part of the playground is slow). The first result needs no compiler, and the browser and Cloudflare keep the compiler and the preview's modules.
  Verify: `tests/play.test.ts` and `tests/built.test.ts` in `apps/site`; on a simulated phone the first result shows at 0.7 s, was 3.6 s.

- **react/preact** — ADR 0225 (Duke, 2026-12-23: "How about replace with preact"). `@tinkered/react` runs on Preact 11 with an alias in the app's bundler. A provider keeps its session open while a view in it waits; on Preact it closed and opened again without end.
  Owner: Claude (thread "Make Tinker's reactivity engine much faster").
  Done: 0.53.0 is on npm (2026-12-24). The pages of Hedl (8955174), acountee (63def92) and omarchy-mail (405e849) run on Preact with it.
  Verify: 172 page tests on React and 156 on Preact (16 tagged `react`); the two loop tests red on Preact without the fix; the release model 5 states, 0 breaks.

- **cli/graph-read-speed** — ADR 0190 decision 8 and ADR 0224 (Duke, 2026-12-23: "it can go way faster than this", then "Keep facts per file first"). Types, lint and graph run side by side, and the graph keeps its facts per file.
  The check after an edit, before the tests, 0.52.0 and 0.53.0: acountee 9.1 to 6.7 s, omarchy-mail 10.2 to 7.8 s, Hedl 18.9 to 12.8 s. With the Rust engine: 5.5 to 3.3, 5.3 to 2.9 and 10.4 to 4.8 s. The lint is the longest part now.
  Proof: released in 0.53.0; `mutation` run 51526888059 green, 85.95 on the changed lines. 0 lines differ in the graphs of the three apps. A sweep of 426 more edits on the released code: 0 facts differ from a full read.

- **cli/graph-state-lock-lines** — ADR 0219 (Duke, 2026-12-23, option "A: state and lock lines"). `tinker.graph` names each change of a status column with the operation that holds its guard, and each order in which a call locks two tables or more.
  Proof: released in 0.53.0; `mutation` run 51526888059 green, 85.95 on the changed lines. In acountee 21 state lines and 13 lock lines, in Hedl 33 state lines. A guard taken out of `approvals.transition` turns four `where` lines into `any`.
  The gate stopped the first landing at 82.3. About 850 more code forms, each with its answer written first, found six wrong claims. All are fixed.
  The published check on a copy of Hedl's main, with its tests: OK.

- **cli/graph-needs-tables-twice** — each operation's line has `needs{}` and `tables{}`, and a `twice` line names work one served call may do twice (Duke, 2026-12-23: "spot peformance, duplication better with tinker check").
  Proof: released in 0.53.0; `mutation` run 51526888059 green, 85.95 on the changed lines. In omarchy-mail 2 operations with unknown SQL and 25 `twice` lines, in Hedl none of either.

- **cli/graph-names-every-dep** — the graph names each dep that was `?` or had no mark (Duke, 2026-12-23: "less blindspot (best is no)").
  Proof: released in 0.53.0; `mutation` run 51526888059 green, 85.95 on the changed lines. `tests/named-deps.test.ts`. Operations with a `?`: omarchy-mail 41 to 0, Hedl 41 to 2 (the faults of an operation a package ships).

- **cli/linked-serve-lines** — ADR 0218 slice 1 (Duke, 2026-12-22, "Write a file at build"). `tinker.graph` gets one `serve` line per address an rpc capsule runs: its operation and its hooks, in the order they run.
  Proof: released in 0.53.0; `mutation` run 51526888059 green, 85.95 on the changed lines. `tests/serve-line.test.ts`. Hedl 34, omarchy-mail 30 and the template 9 addresses, no `?`.

- **cli/limits** — ADR 0223 (Duke, 2026-12-23). `tinker check` warns of complexity over 15 and of the same part in more than 2 operations. `limits` in `tinker.json` sets both. The check stays OK.
  Proof: `limits.test.ts`, 13 tests; planted faults in the new lines, 97% caught. On copies of the apps' main: Hedl 112 warnings (105 and 7) and OK, omarchy-mail 1.

- **site/server-draw** — ADR 0222. File routes, the server draws the first screen, and models of the shared sea and Play.
  The deploy script compares the live `/index.html`, and looks for drawn text on `/`.
  Proof: `ci`, `mutation` and `playground` green on 61476205. On the live site, in Chromium: `/`, `/guide/rpc`, `/live`, `/play` and `/bench` have drawn text and no error, Play builds, and both sea frames get data.
  Its first push was red in `validate` (two lanes). The push hook runs both now.

- **core/check-an-answer-once** — found while measuring Hedl. `runHooks` checked each output twice: after the work, and at the end in case a hook changed it. The last check runs now only when an `onSuccess` or `onError` hook ran on the way to it.
  Proof: the test "each side checks an output once" in `rpc-lifecycle.test.ts`, red on main before it (4 checks a call, 2 now).
  Hedl's `projects.state` (113 KB), its real server binary, turn by turn in the cloud container: 13.2 to 11.5 ms and 14.7 to 12.3 ms. One check of that answer alone takes 2.0 ms. Calls with small answers show no difference.
  Size: +26 B, 36,124 B with rpc, 3 B under the cap. Stryker on the changed lines: 14 of 14 caught.

- **core/served-watcher-throw** — found by the review of `core/set-many`. A server told its own watchers of a served write before it sent the write. So a watcher that threw stopped the send, and one that wrote a plain cell again left each client on the first value.
  On `dd7ee52f`, the write and its send are one `batch`: the server's watchers hear it after it is sent, and a throw still goes to the writer.
  Proof: 3 tests in `remote-data.test.ts` and `remote-data-keyed-cell.test.ts`, red on main before it. The review found that a first form signaled the clients of a refused write; a test pins that it does not.
  Size: 36,098 B with rpc, 29 B under the cap. The `mutation` run 51251645675 is green.

- **core/set-many** — ADR 0211 (Duke, 2026-12-15, option B), from `mission/bugee`. On `4679708b`, a keyed controller has `setMany(members)`: one write, one copy of the map, one new list.
  Proof: `keyed-set-many.test.ts`, the served test and the session test, each red on main before it. 4,000 members take 2.5 ms, where 4,000 sets in a `batch` take 1,298 ms (container, Node, not in the bench queue).
  An independent review and 6,000 random runs against the same sets in a `batch` found no difference.
  Size: +106 B and +108 B, caps 25,274 B and 36,127 B (ADR 0211 decision 9). The `mutation` run 51245708569 is green.

- **core/release-before-first-hold**. Bug 20 of [resource-life](docs/states/resource-life/README.md): `close()` never resolved when a dependency released a resource before that resource's first hold (ADR 0027, ADR 0063 d3).
  On `afe8230`, the hold callback of the build unlinks the late instance as `released`.
  Path 6 in `tests/statechart/resource-life-paths.test.ts`, default and named: both fail without the fix.
  The bench queue shows no difference on `lifecycle`, `taggedres` and a case made only of the changed line.
  Size: +29 B, caps 24,784 B and 35,611 B (Duke, 2026-12-21). The `mutation` run 50928483012 is green.

- **core/resource-cycle-twice**. Bug 19 of [resource-life](docs/states/resource-life/README.md): `close()` never resolved after a failed resource cycle (ADR 0027).
  On `abae29c`, a build that fails while it resolves its dependencies gives back the holds it took.
  ADR 0063 has one new line: a release does not wait for the borrowers of an instance that was never built (Duke, 2026-12-21, option A).
  `tests/statechart/resource-cycle-paths.test.ts`: 10 pass, and 9 fail without the fix.
  A Codex agent checked three rounds on the box; round 3 found no loop and no hang, and `lifecycle` and `taggedres` showed no difference.
  Size: +78 B, caps 24,755 B and 35,582 B. The `mutation` run 50768759832 is green.

- **ui/service-check**. Duke accepted [ADR 0214](docs/decisions/0214-check-services-on-a-socket.md).
  The app capsule checks local installs.
  On `40c6dc6c`, [both apps](docs/roadmap/ui-v1/wiring/README.md#check-the-server-command) passed all 58 tests on Tinker 0.48.1.
  Both server command tests caught `team.read: missing` when the socket left out the service.
  No CLI change.

- **core/watch-stop**. On `6397574f`, a used stop releases the listener and cell.
  The last stop inside `eq` releases the old value.
  All three tests failed on `8e01b850`.
  The Core ticket and all 22 local checks passed.
  [CI](https://github.com/lagz0ne/tinkered/actions/runs/49676321527) passed all 3 jobs.
  [Mutation](https://github.com/lagz0ne/tinkered/actions/runs/49676321667) passed all 22 jobs.
  Read the [memory checks](docs/roadmap/performance-revisit/PROGRESS.md).

- **ui/base** and **ui/wiring**. Both layouts passed the browser checks.
  The [shared list](docs/roadmap/ui-v1/wiring/README.md) caught the missing service in 17 tests.
  On `2b4e47b7`, CI 49540519799 and mutation 49540519970 passed.
  The service check has its own card.

- **ui/swap**. Both layouts passed the [same checks](docs/roadmap/ui-v1/swap/README.md).
  On `6756ce17`, CI 49528801416 and mutation 49528801310 passed.

- **core/export-out-of-read** — done 2026-12-16 (from `mission/bugee`, not a GitHub issue). A keyed resource's build ends its span after it puts the reading marker back. So an observer's `export` may write a cell when a keyed build ends or fails. A span that ends inside a reader's build still may not write (a test pins it; the open question is in `core-feedback.md`).
  Owner: issues-zero lead; Opus writer c9895008; Opus reviewer 104a3bee.
  Proof: 3 new tests in `resource-keyed.test.ts`; the first two failed on main (`WriteInRead`). The reviewer said READY with 2 nits, both done by the lead. The lead's gate on `9cdb5afe`, on vibea2, exited 0: Core 1686 tests, `vp check`, prose, skills, the release check, the site and the size check. Core alone 24,677 B of 24,684, no cap change. `keyed-resource` with `watch.cfg`: 6 rules in 24,044 states, 0 breaks. ci and mutation: named in the release card.

- **ui/worklist-cache**. On `6b4f8f69` the UI cache uses the tests and config.
  [CI](https://github.com/lagz0ne/tinkered/actions/runs/49514732628) passed all 3 jobs.
  [Mutation](https://github.com/lagz0ne/tinkered/actions/runs/49514732589) passed all 22 jobs.
  The fresh UI run scored 90.99 percent on 877 changes.
- **ui/worklist-tests**. On `6378fb31` the 38 new tests brought the UI suite to 99.
  All passed. The first score used old results.
  See the [fresh run](https://github.com/lagz0ne/tinkered/actions/runs/49514732589/job/152438307581).
- **ui/worklist**. Duke accepted ADR 0210 for the private kit on `c9c29753`.
  The [installed package](docs/roadmap/ui-v1/packed/README.md)
  passed 43 app tests and 32 discovery tests on Tinker 0.48.1.
  Both models held. Both business apps passed after a restart.
  The board passed with both hosts. Public names stay open.

- **repo/tests-under-load** — done 2026-12-15, asked by the box's perf lead. On main as `53bc4cc0`.
  The site's server tests and bun's tests have a 20 s limit; they used Vitest's 5 s default. bun's close test (#64) waits until its call has started; it slept 30 ms before.
  Before: the gate's tests part was red three times on a box at load 44 on 8 cores. `play-nav` and the 413 test ran out of the 5 s, and the close test failed with `wait: link`.
  Proof: the gate in four runs, each exit 0. An Opus reviewer said READY. `ci` 49502479965 and `mutation` 49502479945 are green on `16566301`, the release on top of it.
  Not shown: a green run on a box that busy. Left: the 30 ms sleep after `app.close` in the same test.

- **ui/discover**. The [same test file](docs/roadmap/ui-v1/discovery/README.md)
  checks commands, confirmation and feedback without a view.
  Both CLI checks and all 32 app tests passed.
  A partial list hides a draft.
  The board still keeps some choices in React.
  No package change.

- **ui/view-parts**. The ui-v1 lead owns this private trial.
  The [nested worklist](docs/roadmap/ui-v1/nested/README.md)
  uses one kit for purchases, repair and the canvas.
  A fresh copy passed 82 tests and all four CLI checks.
  Two tabs passed on both hosts, including a lost reply.
  The address check reached 1,072 states with no breaks.
  Duke accepted ADR 0210 for the private package.

- **ui/retry-view**. The [retry trial](docs/roadmap/ui-v1/retry/README.md)
  keeps Retry and the answer after the row closes.
  All 42 tests and six browser cases passed.
  An unavailable action has no way to clear the answer.
  The page reads every form on each edit.
  Both views kept one Retry in the nested trial.
  The original proof stays unchanged.

- **ui/parts-trial**. [Three browser runs](docs/roadmap/ui-v1/parts/README.md).
  Tailwind changed one action with the components layer.
  An app rule matched it without changing the package.
  Done on main in `c6b19d84` with the checks below.

- **ui/capsules**. Private [two-task proof](docs/roadmap/ui-v1/PROGRESS.md#two-tasks-with-one-ui).
  The same UI passed requests and repair, digest `eb274f19`.
  All 38 tests, both browser restarts and both CLIs passed.
  The submit model reached 14 states with no broken rule.
  Done on main in `c6b19d84`.
  [CI](https://github.com/lagz0ne/tinkered/actions/runs/49468813183) passed all 3 jobs.
  [Mutation](https://github.com/lagz0ne/tinkered/actions/runs/49468813024) passed all 22 jobs.
  Keep the API open.

- **core/batch-writes** — done 2026-12-15. GitHub #137, ADR 0207. On main as `de4abcd9`. It goes out in 0.48.0.
  `batch(work)`, exported from `@tinkered/core`: the readers of the writes made in `work` hear once, when it ends, by the queue of ADR 0152. 10 sets of one part in a batch build its keyed resource once; on the old code they built it 10 times.
  Saved as `8192fcbf` to `de4abcd9`. The round spec came first: it was brought up to the code, then `batch` was added. 23 new tests failed on the old code. The reviewer said READY with one question and seven small points. The one fix round closed the six in the branch; the lead added the glossary row, the word fix in ADR 0207 d11 and the chart.
  Proof: the lead's round check on `de4abcd9`: 13 rules, 7,260 states, 0 breaks. The lead's `gate-land.sh` ended with fail=0 there. The writer's `scripts/ticket.sh --no-mutation --check-only` exited 0 on the head before the last rebase.
  Size, gzip: Core with rpc is 35,531 B, and its cap went from 35,513 to 35,531 B. Core alone is 24,673 B under its cap of 24,684 B.
  `ci` run 49444788487 and `mutation` run 49444788379 passed on `de4abcd9`.
- **site/telemetry-window** — done 2026-12-15. GitHub #136, ADR 0206. On main as `9d8f19bb`. The site has no release.
  In a tab the telemetry queue sends on a 5 s timer, at once while a full batch waits, and when the page is hidden. `telemetry.browser` takes `hide`. A tab's span makes one record.
  Saved as `11d912f4` to `9d8f19bb`. The reviewer said NOT READY for two findings: a hide could go on sending past what the tab held, and the full-batch trigger counted records a request already held. The one fix round closed both. It also closed a third: an older request's accept ended a newer retry wait. The reviewer then said READY.
  Proof: the lead's `gate-land.sh` ended with fail=0 on `9d8f19bb`, on its second run. The first run failed on three `packages/cli` tests that timed out at 60 s. The branch touches only `apps/site`. The site ran 205 tests; it ran 186 before.
  `ci` run 49439938578 and `mutation` run 49439938568 passed on `9d8f19bb`.
  #136 stays open until the template has the same change. That push needs Duke's yes.

- **core-react/five**. Done on 2026-12-15 at `e61783fb`.
  All five cases failed on `ee420ebf` and passed on the built packages.
  The Core ticket, seven state checks and 22 budget checks passed.
  [CI](https://github.com/lagz0ne/tinkered/actions/runs/49432483483)
  and all 22 [mutation jobs](https://github.com/lagz0ne/tinkered/actions/runs/49432483474)
  passed on the pushed commit.
  See [the five fixes](docs/roadmap/five-fixes/PROGRESS.md).

- **cli/closure-names** — done 2026-12-13. From the second review of `cli/closure-pass` (GitHub #134, ADR 0205). Released in 0.47.1 (bump `70abe659`).
  A type, an interface, a type parameter, a class or an enum that a function declares is no read of an outer name of the same name. Each branch of the `this` rule and of the `let` walk has a test.
  Saved as `b7f02aee` to `8e4ba06f`. The reviewer said NOT READY for one finding: a class or an enum that a function around the closure declares was still read as the outer name. The one fix round (`d4f5da13`) closed it.
  Proof: the lead's `gate-land.sh` ended with fail=0 on `c28dbb01`. Stryker's dry run alone passed there with 427 tests. The writer applied each mutant the reviews list: 28 of 29 die, and the one left changes no result on valid code.
  `ci` run 49082252759 and `mutation` run 49082252746 passed on `c28dbb01`. The cli score is 88.45; the floor is 85.
- **cli/closure-pass** — done 2026-12-13. GitHub #134, ADR 0205. It goes out in 0.47.0.
  A named function inside a passing function passes `tinker/plain` when it holds state of a function around it. Each `tinker/plain` finding prints the fix of its own skill section.
  Saved as `3e4b20ed` to `caa51ca8`. The first reviewer said NOT READY. The one fix round closed it and took two stricter rules: a `let` nothing assigns again is read as a `const`, and only the `this` of a function around counts. The second reviewer said READY.
  Proof: the lead's `gate-land.sh` ended with fail=0 on `caa51ca8`. The 21 trial shapes: 5 pass, 13 are findings, 3 pass as the ADR says. Template v0.30.1 has no finding.
  The first `mutation` run (49069052682) failed: a new test read Core from outside the package, and a Stryker sandbox holds only the package. Fixed forward in `fad7f2ee`.
  `ci` run 49070415931 and `mutation` run 49070416053 passed on `fad7f2ee`. The cli score is 88.17; the floor is 85.

- **site/telemetry-sample** — done 2026-12-13. GitHub #124, still open: the template is next.
  The telemetry capsules take `sampleRatio` (0 to 1, default 1). A span is kept by its trace id; a failed span is always kept (ADR 0204).
  Saved as `9fbe7f7e`, `b94e956b` and `85bbb7e2`. The reviewer said READY; the one fix round took its two points.
  Proof: 16 of the 17 new site tests failed on the old code; the other guards the default. The reviewer checked the arithmetic against `BigInt`: 906,261 checks, 0 wrong.
  The lead's `gate-land.sh` ended with fail=0 on `85bbb7e2`.
  `ci` run 49059617959 and `mutation` run 49059617951 passed on `31e7c7ba`.
  No npm release: the change is app code. The template gets it as v0.30.1, after Duke's yes.

- **site/telemetry-retry** — done 2026-12-13. GitHub #124, still open: sampling is next.
  The telemetry queue retries as OTLP says: it waits after a failed send, and drops a refused batch.
  Saved as `73548dbf` and `856bc439`. The reviewer said NOT READY once; the one fix round closed its three findings.
  Proof: 12 of the 17 new site tests failed on the old queue. For the other 5, the writer showed the mutant each one kills.
  The lead's `gate-land.sh` ended with fail=0 on `e5a2c750`.
  `ci` run 49056355834 and `mutation` run 49056355896 passed on `be4cf852`.
  No npm release: the fix is app code. The template gets it with the sampling, as v0.30.1.

- **bun/sqlite-reader** — done 2026-12-13. GitHub #131, closed. ADR 0203.
  On a file, `bunSqlite.connection` opens a writer and a read-only reader. `db` is the reader.
  A read on `db` sees committed rows only. A write on `db` throws SQLite's read-only error.
  Proof: two tests in `packages/bun/tests/sqlite.test.ts` fail on the old driver. The lead's gate passed on `4975b055`.
  Main `5bba4972`: `ci` 49044332609 and `mutation` 49044332579 passed.
  Released in 0.46.0 (`ac771e20`): `ci` 49045133834 and `mutation` 49045133668 passed.

- **core/key-scalars** — done 2026-12-12. GitHub #129, closed. ADR 0202.
  A key field holds a string, a finite number, a boolean or `null`.
  `undefined` in a key or a part raises `InvalidKey`. So does a key that is no string and no object.
  One rule for a keyed cell, the ask of a remote read, `board.status` and the config of a keyed resource.
  Saved as seven commits, `674ea968` to `c2f00543`; released in 0.45.0 (bump `0dbac635`).
  Proof: the new tests failed on the old code, five when run and two in the types.
  The reviewer said NOT READY once: `board.status` skipped the rule. The fix round closed its three findings.
  The lead's `gate-land.sh` ended with fail=0 on the branch and on the bump tree.
  Size: 24,517 of 24,684 B with no rpc, 35,470 of 35,513 B with rpc.
  `ci` run 49003583941 and `mutation` run 49003583938 passed on the bump.
  npm shows 0.45.0 for all six packages.

- **core/built-promise-marked** — done 2026-12-12. GitHub #126, closed. ADR 0201.
  When an async build settles, Core sets `status` and `value`, or `status` and `reason`, on its promise.
  React's `use()` then reads a built resource with no suspend.
  Saved as `bfd41f53` and `b49d7bb9`; released in 0.44.1 (bump `35bb8357`).
  Proof: all 7 new tests failed on the old code. The reviewer said READY.
  The lead's `gate-land.sh` ended with fail=0 on the branch and on the bump tree.
  `ci` run 48996353870 and `mutation` run 48996353919 passed on the bump.
  npm shows 0.44.1 for all six packages.

- **site/telemetry-health-write** — done 2026-12-12. GitHub #123, closed.
  The telemetry queue makes its health write once a task, in a microtask.
  Saved as `cc0b8f4c`. The reviewer said READY, with no finding.
  Proof: both new site tests failed on the old `queue.ts`.
  The lead's `gate-land.sh` ended with fail=0.
  `ci` run 48980580242 and `mutation` run 48980580261 passed on `568f6f17`.
  The same change is in tinker-app v0.29.1 (`b0f300f`). Its `gates` run 48992696236 passed.
  No npm release: the fix is app code.

- **core/keyed-cleanup** — ADR 0157 d5. Run every end after a throw.
  The reviewer cleared the held reader fix.
  Seven new tests and the Core ticket passed.
  [CI 48981940713](https://github.com/lagz0ne/tinkered/actions/runs/48981940713) passed on `3fadb7cf`.
  All 22 jobs in [mutation 48981940860](https://github.com/lagz0ne/tinkered/actions/runs/48981940860) passed.
  [Checks](docs/roadmap/keyed-cleanup/PROGRESS.md).

- **skills/port-answers** — done 2026-12-12. GitHub #123, #125, #127, #128, #129, #130.
  Words only: the skills and READMEs say what the answers on those issues say.
  Saved as `910ad6ec`; released in 0.44.0 (bump `568a5e72`).
  Proof: the lead's `gate-land.sh` exited 0 on the bump tree, on its second run.
  The first run hit 5 s test timeouts in three packages, under load.
  `ci` run 48977433238 and `mutation` run 48977433284 passed on the bump.
  npm shows 0.44.0 for all six packages.
  #125, #127, #128 and #130 are closed with that release.
  `mutation` on `910ad6ec` itself failed in lane `cli-7`: one `tinker upgrade` test got another error text (#133, which closed itself on the bump).

- **core/bytes-field-type** — Mission `ui-v1`, ADR 0130.
  Both upload exports build on `770ee4db`.
  [CI 48974727723](https://github.com/lagz0ne/tinkered/actions/runs/48974727723) and
  [mutation 48974727577](https://github.com/lagz0ne/tinkered/actions/runs/48974727577) passed.
  [UI progress](docs/roadmap/ui-v1/PROGRESS.md#upload-declarations).

- **ui/style** — Mission `ui-v1`, ADR 0200 decisions 8 and 9.
  Six browser tests passed on both hosts with both load orders and two themes.
  CI and [mutation 48972320091](https://github.com/lagz0ne/tinkered/actions/runs/48972320091) passed on `6bc8113a`.
  [UI progress](docs/roadmap/ui-v1/PROGRESS.md#stylesheet).

- **ui/package** and **ui/notes-mutation** — Mission `ui-v1`, ADR 0200.
  The `ui-v1` lead owns both cards.
  The private package landed at `16ff05a5`.
  The first UI mutation job failed with 76.74.
  The command runner landed at `9b335984`.
  The [UI job](https://github.com/lagz0ne/tinkered/actions/runs/48971167754/job/150622194925) caught 41 of 43 changes.
  The score reached 95.35 with the same floor of 85.
  [UI progress](docs/roadmap/ui-v1/PROGRESS.md#notes-mutation).
  [Mutation 48971167754](https://github.com/lagz0ne/tinkered/actions/runs/48971167754) passed.

- **core/rpc-type-names** — `b6239e9e`, ADR 0130.
  The owner is the `ui-v1` lead.
  The declaration test failed with 33 errors TS2883 before the fix.
  It now passes.
  The ticket check and all 22 validation checks passed.
  [Mutation 48969450225](https://github.com/lagz0ne/tinkered/actions/runs/48969450225) passed.
  [UI progress](docs/roadmap/ui-v1/PROGRESS.md#core-type-names).

- **cli/lazy-facts** — done 2026-12-11 (Duke picked A on 2026-12-11; ADR 0199). After the budget stage, `tinker check` prints for each entry the packages in its start code: raw bytes, where the app uses each one (`top level`, `in components`, `in <unit labels>`, `with another package`) and a word (`stays`, `can be lazy`); then the packages that load lazily, with `by` what loads each, `small` and `also at start`. A package used only in unit bodies that another package in the start code imports too reads `in <labels>, with another package: stays`. Facts only: no finding, no change to the exit status.
  Owner: Claude lead (mission `tinkered/issues-zero`); Opus writer; Opus reviewer.
  Proof: head `25210026`; the lead's `gate-land.sh` exit 0 on it; `ci` run 48755427436 and `mutation` run 48755427362 green on it, every cli lane among them; a planted app prints a line per where and per word (cli `budget.test.ts`), and the block prints in an OK report (`stages.test.ts`); the site's block has no `can be lazy` line: each package in its start code is at top level or comes with another package; review NOT READY at `65c11896` (2 must-fix: a wrong `can be lazy`, and a local name read as a use of an import), then one fix round (`90bc8d4a` to `25210026`), read by the lead, its new test red on `65c11896` first. The 0.43.0 bump is the next commit.

- **cli/module-rule** — done 2026-12-11 (Duke picked A on 2026-12-11; ADR 0198). `tinker check` has the rule `tinker/module`: a finding for a resource that imports an outside module in any shape but `const { a, b } = await import("lib"); return { a, b };`, for `import()`, `require` or `createRequire` in any other unit body, and for a second lazy module on one path. `tinker/plain` reads a library through any such resource, so one mistake gives one finding. The site's four resources took the shape, with no gap row. The `core/performance` skill teaches it.
  Owner: Claude lead (mission `tinkered/issues-zero`); Opus writer; Opus reviewer.
  Proof: head `9d5463d8`; the lead's `gate-land.sh` exit 0 on it; `ci` run 48734434700 and `mutation` run 48734434767 green on it, every cli lane among them; the build test holds both shapes on the real `zod/mini` (a named export is in the output, one not named is out; the whole-module shape keeps it); the site's `tinker check` is OK and its `tinker.graph` did not change; review NOT READY at `b5b2237c` (2 important), then one fix round (`75d86117`), read by the lead. The 0.42.0 bump is the next commit.

- **skills/late-shapes** — done 2026-12-11, released in 0.41.1 (GitHub #120; Duke picked A on 2026-12-10: the app cuts, Core does not change). A capsule stays in the root at `createScope`. What a feature's rpc contract adds to the start code is its schemas. The `core/performance` skill has the section "A contract's schemas load with its feature": the contract holds keys, types and one stand-in per schema; a resource whose whole factory imports the schemas file loads them, so the graph and the trace show the load. An operation that reaches the key through the capsule's export prints `calls{bugs.api/bugs.report} uses{bugs.schemas}`. Known limit: the call op that `rpc()` makes has no edge to the schemas. The Core form is a row in core feedback.
  Owner: Claude lead (mission `tinkered/issues-zero`); Opus writer; Opus reviewer.
  Proof: 7 tests in `packages/core/tests/rpc-late-schemas.test.ts`, with no `src` change: a call before the load fails with `DataValidationFailed`, names the stand-in and sends nothing; the upload limits are known at define; an operation that depends on the resource loads once, in one span; after the load a call, a refused bad input, a keyed read with a live change, and an upload work. Before the fix round the file had six tests, and the writer saw each red by a hand-made break; the fix round split the upload test in two. The reviewer said READY with no must-fix; the one fix round did its seven points, and the lead read that diff. The lead's gate on the bump `a12b2038`, on vibea2, exited 0 on its second run: `vp run -r test`, `vp check`, `vp run prose`, `vp run skills`, the release check, the site app's checks and the size check. Its first run exited 1 and the output was lost. `ci` run 48677345523 and `mutation` run 48677345568 are green on `a12b2038`. npm shows 0.41.1 for all six packages. #120 is closed with the answer. Measured alone, gzip: create's bugs contract is 1,964 B with its schemas and 620 B with keys only. Not measured: a real page build. Not run: Jev (no key on this box).

- **cli/effect-names-tests** — done 2026-12-10, released in 0.41.0 (GitHub #117, second half; ADR 0197; Duke picked A on 2026-12-10). Under a `tinker/effect` finding, each write set the runs gave has one line that names the tests that gave it, by the test line of the test's call: sorted, the first 3, then `N more`. A set that no test's call gave says `no test's call`: a start hook, or a timer that no test's call set. A set that only the file has gets no line. The compare, `tinker.effects` and `--write` do not change. The tie from a run to its test goes to the check's own `reads.tsv`, only when `tinker check` runs the tests.
  Owner: Claude lead (mission `tinkered/issues-zero`); Opus writer; Opus reviewer.
  Proof: 15 tests in `packages/cli/tests/effect-tests.test.ts`, one or more per decision 1 to 7 and 9, among them the two `over a socket` tests. The writer saw 9 of the first 10 fail on the old source; the tenth is the `--write` guard, which passes there by design. The reviewer said NOT READY with one must-fix: a held test's call that throws never ended, so a later server run said `no test's call`. The one fix round fixed it with a test that is red without the fix, and did the other 7 items. The reviewer did not read the fix round; the lead read its diff. In that round the socket tie moved from the nearest to the farthest holder of an execution id in a run's chain (decision 3), with its own test. The 21 tests of `tests/effects.test.ts` pass with no edit. The lead's gate on the bump `078f4ed5`, on vibea2, exited 0: `vp run -r test`, `vp check`, `vp run prose`, `vp run skills`, the release check, the site app's checks and the size check. `ci` run 48529917814 and `mutation` run 48529917828 are green on `078f4ed5`. npm shows 0.41.0 for all six packages. #117 is closed with the release. Not run: Jev (no key on this box) and the style census (it fails on the old cli source too; the writer saw no new hit line).

- **core/worker-root** — done 2026-12-10, released in 0.40.0 (GitHub #113, ADR 0196; Duke picked B on 2026-12-09, then A and A on 2026-12-10: the wide link). A hook's `run` with `role: "worker"`, from a start or close hook, is the root of its own trace, with a `link` event that names the hook's span, also after that span has ended. Every other role stays a child (ADR 0187 6). remoteData's two stream runs are workers, so each `ws.watch` is one trace per client life again. A known limit: in a root made with `createScope({ trace })`, a worker run stays in the given trace.
  Owner: Claude lead (mission `tinkered/issues-zero`); Opus writer; Opus reviewer.
  Proof: sizes 24305 B without rpc and 35236 B with rpc. The reviewer said READY after the one fix round. The tests for decisions 1, 2, 4 and 6 and the site's O3 were red on main's code. The lead's gate on the bump `95e3210f` exited 0: `vp check`, `vp run -r test`, `vp run prose`, `vp run skills`, the release check and the size check. That gate did not run the site app's checks, so `ci` was red on the bump for 12 minutes (the line count in `apps/site/tinker.graph`). `518378f6` fixed it, and the gate runs the site checks now. `ci` run 48497499325 and `mutation` run 48497499196 are green on `518378f6`; `mutation` run 48496601063 is green on the bump. npm shows 0.40.0 for all six packages. #113 is closed with the release. Not rerun: the statechart check of `remote-part`. The tool is not on this box, and the diff changes only the role passed to `run`.

- **skills/link-lost** — done 2026-12-10, released in 0.39.3 (GitHub #118, closed as exists). `ws.client` has no cell for the state of its link. The reporter wants to show "Reconnecting", turn off the write buttons while the link is down, and have fresh state before they come back. A page that reads a remoteData key has this as data: the key's fault in `board.faults` is `link` until its stream is open again and the fresh value is in. The `core/rpc` skill shows the code, and the bun README points to it. No code change.
  Owner: Claude lead (mission `tinkered/issues-zero`).
  Proof: a probe on main `37c3441a`, over a real Bun socket, passed: the fault is `link` 2 ms after the server stops, stays for 400 ms, and clears 303 ms after the server is back, with the write the reader missed in the cell. The lead's gate on the bump `d247513f`, on vibea, exited 0: `vp check`, `vp run -r test`, `vp run prose`, `vp run skills`, the release check and the size check. `ci` run 48489337546 and `mutation` run 48489337772 are green on `d247513f`. npm shows 0.39.3 for all six packages. The probe's output is on the issue. Not built: a link cell on `ws.client` itself (a new public name, Duke's pick); it waits for a page that `board.faults` does not cover. The `core/rpc` skill is at 496 of its 500 lines.

- **skills/effect-flake** — done 2026-12-10, released in 0.39.2 (GitHub #117, first half). A write that depends on time makes the effects stage of `tinker check` red by chance (ADR 0175 point 8 compares both ways, as built). The finding printed "if the change is meant, run `tinker check --write`", and a second write does not help. The `Right:` part of `[tinker/effect]` in `core/testing`, which the check prints, now says: a set that comes and goes with no change to the code is a write that depends on time or order. The cli README says the same.
  Owner: Claude lead (mission `tinkered/issues-zero`).
  Proof: the repro on main `065c63a5`: the cli effects tests pass 21 of 21 and pin both directions of the finding. The lead's gate on the bump `3d11124c`, on vibea, exited 0: `vp check`, `vp run -r test`, `vp run prose`, `vp run skills`, the release check and the size check. A probe of the test "a new write set is one finding" printed the new line under the finding. `ci` run 48440983585 and `mutation` run 48440982333 are green on `3d11124c`. Open: the second half of #117, a finding that names the tests of each set, waits for Duke's pick.

- **cli/first-page** — done 2026-12-09, released in 0.39.0 (ADR 0194; Duke 02:50 UTC: option A, then the go to land and bump; from the Hono v5 read). `tinker --help`, `-h` and `help` print the first page to stdout with exit 0. `tinker <command> --help` prints that command's part of the old text. A wrong call prints one line that names what is wrong, then the command's usage, in place of all 45 lines (2,859 bytes). An unknown command prints an answer for eight guessed words, such as `dev` and `test`. No notice on either.
  Owner: Claude lead (thread "Check the hono latest release"); Opus writer, Opus reviewer.
  Review: Opus convention-review NOT READY (L4: a broken fence in the cli README; C11: the build let `pins` and `upgrade` run after a flag, which no decision names), one fix round by the writer: the fence is fixed, and `pins` and `upgrade` run only as the first word, as before. The reviewer did not read the fix round; the lead read it.
  Proof: the writer's run of the new tests on the old `main.ts`: 41 of 41 red (its report). The lead's gate on the bump `0a9d7e29`, on vibea, exited 0: `vp check` 0 errors, `vp run -r test` (cli 379 tests), `vp run prose`, `vp run skills`, the release check and the size check. In that build `tinker --help` is 728 bytes on stdout with exit 0, `tinker dev` is 201 bytes on stderr with exit 2, and the largest wrong call, `tinker init`, is 219 bytes; before, each was 2,859 bytes. `ci` run 48236067290 and `mutation` run 48236067251 are green on `0a9d7e29` (20 lanes; the cli score is 88.33, floor 85). npm shows 0.39.0 for all six packages, and `npx @tinkered/cli@0.39.0` prints the first page with exit 0 and the `dev` answer with exit 2. Not run: the Jev judges (no key on this box). Not measured: what the short answers change for an agent; that is `eval/paired-conditions`.

- **template/gates-node** — done 2026-12-09 (Duke: option A). tinker-app's `gates` workflow was red since ad9e26c (2026-12-01): its "Block node" step made every later `node` call fail, and since ADR 0190 `check:plain` runs `tinker check` on Node. Now `check:plain` runs before the block step, with a comment that names ADR 0190. The block still guards `check` and `check:style`.
  Owner: Claude lead (thread "Check the hono latest release"). Pushed to `lagz0ne/tinker-app` as b5854e4.
  Proof: `gates` run 48234500416 on b5854e4 is green. Its `check:plain` step prints `tinker check: OK`, and the "node is blocked" step after it still stops a `node` call. The step now runs before the build, so it embeds 0 client files, not 3.

- **template/agent-run-line** — done 2026-12-09 (Duke's go; from the Hono v5 read). Hono's log (`honojs/cli` `docs/agent-dx-log.md`): with no line that says how an agent runs the app, 15 of 15 runs started a dev server and 24 of 44 killed processes by name; with the line, 0 of 15 and 0 of 84. tinker-app's `AGENTS.md` now says, under "After you edit": "Do not start `bun run dev` to check a change. `bun run check:plain` runs the tests; there is no server to start or stop." The section's six stages are right for the CLI it locks (0.36.0; `budget` came in 0.36.10).
  Owner: Claude lead (thread "Check the hono latest release"). Pushed to `lagz0ne/tinker-app` as ab3ff22.
  Proof: the line is in `AGENTS.md` on tinker-app's main (b5854e4), and `gates` run 48234500416 on that commit is green (see `template/gates-node`). Not measured: whether an agent on the template now leaves the dev server alone; that is `eval/paired-conditions`.

- **skills/harness-rules** — done 2026-12-09 (GitHub #115; Duke 05:42 UTC: option B, an outside package on ADR 0177 to 0179). Three Core facts from the port of an agent loop are in the Core skills: an op slot in `depends` has no `label`, `tags` or `input` (`core/slots`); an operation that returns another operation's answer whole takes all of its kinds as exits (`core/testing`, `[tinker/exit]`); the tags of a call are not on its span (`core/operation`). The fourth fact did not show on main: a run nested in an operation stops with the outer call's signal, as a dep, as a slot, with tags, or not awaited. Only a start-hook run with no signal holds a graceful close, and the `core/capsule` and `core/messaging` skills say that already.
  Owner: Claude lead (mission `tinkered/issues-zero`); Opus writer.
  Proof: the writer's probes passed 10 of 10 on vibea (its report; the probe file and its run log are in the mission's hub folder). The lead's gate before the push: `vp check` 0 errors, `vp run skills` and `vp run prose` exit 0. No test in Core pins three things the probes showed: an op slot's run stops with the outer signal, an op slot in `depends` has no `label`, a call's tags stay off its span.

- **core/remote-initial** — done 2026-12-09, released in 0.38.1 (GitHub #106, ADR 0184). `board({ read, initial })`: a reading root of `remoteData` starts with given values. A given plain key does not hold the start; a given keyed part is `ready` at its first reader, once. A given part is typed by the cell's key.
  Owner: Claude lead (thread "Keep GitHub issues at 0"); Opus writer, Opus reviewer.
  Verify: one test per ADR 0184 decision, red without its code; `vp check` and the Core, React, bun and site tests green; `check-core-entries` within both caps, the no-rpc entry not larger.
  Proof: the whole gate on the bump `9f3ac137` exited 0 on vibea: `vp check` 0 errors, Core 1567 tests, and the React, bun, site and CLI tests green. `check-core-entries`: 24195 B without rpc (cap 24684 B, as before), 35097 B with rpc (cap 35513 B, 183 B more). Red without its code: the writer took each decision's code out in an offload copy and saw its test fail, and the reviewer read the same; the reviewer's test for the one finding failed on `f4001fa5` and passes on the fix `3cc36a47`. `ci` run 48214241427 and `mutation` run 48214241308 are green on `9f3ac137`. npm shows 0.38.1 for all six packages; #106 is closed. Not run: the Jev judges (no key on the offload hosts).

- **core/autoresearch-2026-12-07** — done 2026-12-07 (daily autoresearch, five discovery slots: 3 exploit, 1 empty cell, 1 clean room; 5 measured, 5 kept, 5 landed). (1) Exploit, base 5, start-close: `isStarting` tests the class of the face; the `startingFaces` set is gone. (2) Exploit, base 6, rpc: the run hook's branch for a target that rpc does not govern is gone. (3) Exploit, base 6, remote-data: `remake` gives the copy the cell's `eq` as it is. (4) The empty cell (base 3, data-keyed) gave no claim; its slot went to rpc: the spare `AbortController` signal in `streamHere` is gone. (5) Clean room J3: a keyed answer admits its members through `admitAll`; `slotsOf` is gone, and its name left `private-fields.json`. No API change.
  Owner: Claude lead (thread "Daily autoresearch").
  Verify: `pnpm validate` on Node 26.13.1 for each commit; instructions per call on 8 call paths, each at most 0.1% over its base; the public `.d.mts` text the same.
  Proof: each commit measured on the one before: `pnpm validate` with no failing lane, public types the same, no test file changed. Core gzip (all `.mjs` in `dist`): 37533 B to 37436 B, 97 B less (26, 25, 6, 11, 29). `node scripts/check-core-entries.mjs`: 24195 B without rpc (cap 24684 B), 34914 B with rpc (cap 35513 B). The head against the day's base `702a6fe3`: all gates pass; largest change +0.01% (`close`, `resolve`); `rpc` -0.04%, `run` -0.02%. Not kept: `fastClose` through `abortSubtree` (20 B less, but `session` +1.04% and `resolve` +1.12%). Log: `results.tsv` and `cells.tsv` of the autoresearch folder.

- **core/autoresearch-2026-12-06-3** — done 2026-12-06 (third autoresearch run of the day, five discovery slots; 5 measured, 5 passed, 5 landed). (1) Exploit, base 5, start-close: the `halted` test is out; `end` holds both facts. (2) Exploit, base 5, session-hooks: `settleSession` is folded into `settleSessionEnded`. (3) Clean room J2: a bug fix, a first `watch` no longer calls `eq` with `undefined`; test in `data.test.ts`, red before the fix. (4) A named write checks the layer once. (5) `Capsules.installed` is out (-25 B): `need()` reads `routes.recs`; the name left `private-fields.json` (Duke allowed it 2026-12-07). No API change.
  Owner: Claude lead (thread "Daily triage three").
  Verify: `pnpm validate` on Node 26.13.1 for each commit; instructions per call on 8 call paths, each at most 0.1% over its base; the public `.d.mts` text the same.
  Proof: each commit measured on the one before: `pnpm validate` with no failing lane, public types the same; only the bug fix changed a test file (one new test). Core gzip: 37604 B to 37561 B, 43 B less (25, 6, 7, 5). The head against `9bb7b3ee`: largest change +0.05% (`resolve`). Log: `results.tsv` and `cells.tsv` of the autoresearch folder.

- **core/autoresearch-2026-12-06-2** — done 2026-12-06 (second autoresearch run of the day, the first with five discovery slots: 3 exploit, 1 empty cell, 1 clean room; 5 experiments, 4 kept). (1) Exploit, base 5: a start reads the root's stop signal; the `halt` record and `lifetime.halt` are gone. (2) Empty cell, base 4: one drain step for both close routes was discarded, `close` +0.52%. (3) Clean room J1: `originOf` walks `causesOf`. (4) Exploit, base 5: the call site, not `runSessionWrapped`, skips session hooks for a cancel scope. (5) Exploit, base 6: `remoteData` install tests `job.serve` only. No API change.
  Owner: Claude lead (thread "Daily triage three").
  Verify: `pnpm validate` on Node 26.13.1 for each commit; instructions per call on 8 call paths, each at most 0.1% over its base; the public `.d.mts` text the same.
  Proof: each kept commit measured alone on base `8aeef27c`: `pnpm validate` with no failing lane, public types the same, no test file changed. Core gzip (all `.mjs` in `dist`): 37668 B to 37604 B, 64 B less. `node scripts/check-core-entries.mjs`: 24314 B without rpc (cap 24684 B), 35076 B with rpc (cap 35513 B). The head against `8aeef27c`: all gates pass; largest change +0.02% (`run`, `session`, `rpc`). Log: `results.tsv` and `cells.tsv` of the autoresearch folder.

- **core/autoresearch-2026-12-06** — done 2026-12-06 (daily autoresearch, 5 experiments, 4 kept, 1 proposal). (1) The layer field `body` is gone: a body runs when `bodyEnd` is set and `bodyDone` is not; `ensureRunning` tests the caller first, then these two. (2) One helper, `bodyValue`, records how a session's body ended; the two copies are gone. (3) Proposal, not on main: the session hook chain carries the close result only (39 B); it needs `private-fields.json` to lose two names. (4) rpc lifecycle: the end of a call is one record; the `Settled` union and `outcomeOf` are gone. (5) A keyed answer tests an `of` part one time; `holds` tests a `where` part only. No API change.
  Owner: Claude lead (thread "Daily autoresearch").
  Verify: `pnpm validate` on Node 26.13.1 for each commit; instructions per call on 8 call paths, each at most 0.1% over its base; the public `.d.mts` text the same.
  Proof: each kept commit: `pnpm validate` with no failing lane, public types the same, no test file changed. Core gzip (all `.mjs` in `dist`): 37743 B to 37668 B, 75 B less (25, 11, 17, 25, then +3 for the order fix). `node scripts/check-core-entries.mjs`: 24372 B without rpc (cap 24684 B), 35136 B with rpc (cap 35513 B); the caps are not lowered. The head against the day's base `93d831c0`: all gates pass; `run` +0.07% (25467 to 25484), `settle` +0.10% (17704 to 17722), `session` -0.24%, `resolve` -0.27%, `close` -0.17%, `rpc` -0.12%. Log: `results.tsv` of the autoresearch folder.

- **core/autoresearch-2026-12-05** — done 2026-12-05 (daily autoresearch, 5 experiments, 5 kept). (1) The `WriteEvent`, `ResolveEvent` and `SessionEvent` classes are gone: `hookEvent` sets each event's fields, as for a start event. (2) rpc: the run hook reads the root's job and hands the remote or the implement entry to the step; four presence guards that `check` at start made unreachable are gone. (3) A start reports one outcome, to `settled`; `ready` is derived from it, and settles one microtask after it. (4) The routes hold each namespace's bindings as `placed`: the `nsTags` map by root and the flag are one fact now. (5) A root with capsules makes its close promise once; `lifetime.finish` is gone. No API change.
  Owner: Claude lead (thread "Daily autoresearch").
  Verify: `pnpm validate` on Node 26.13.1 for each commit; instructions per call on 8 call paths, each at most 0.1% over its base; the public `.d.mts` text the same.
  Proof: each of the 5 commits: `pnpm validate` with no failing lane, public types the same, no test file changed. Core gzip (all `.mjs` in `dist`): 37861 B to 37731 B, 130 B less (39, 38, 22, 16, 15). `node scripts/check-core-entries.mjs`: 24408 B without rpc (cap 24684 B), 35198 B with rpc (cap 35513 B); the caps are not lowered. Count change against the day's base `ee98bde3`: `resolve` -2.19% (61186 to 59844), `close` -1.73% (76995 to 75661), `rpc` -0.09%; no path is higher. Log: `results.tsv` of the autoresearch folder.

- **core/autoresearch-2026-12-04** — done 2026-12-04 (daily autoresearch, 5 experiments, 5 kept). Core held some facts two times; each copy is gone. (1) `createSession` reads the `session` hook list from the layer's routes: the `HookedHandle` class and the `chain` field are gone. (2) The async close calls the sync close's last step; `idle()` calls `joinPending`. (3) `ExtendedRoot` and `HookedSession` are gone: the root and a hooked session use the plain handle class. (4) The `EXTENSIONS` map is gone: the routes hold the capsule records. (5) The routes hold the lines of `scope.capsules`: no map by root, no walk. No API change.
  Owner: Claude lead (thread "Daily autoresearch").
  Verify: `pnpm validate` on Node 26.13.1 for each commit; instructions per call on 8 call paths, each at most 0.1% over its base; the public `.d.mts` text the same.
  Proof: each of the 5 commits: `pnpm validate` with no failing lane, public types the same, no test file changed. Core gzip (all `.mjs` in `dist`): 38040 B to 37861 B, 179 B less (69, 29, 47, 19, 15). `node scripts/check-core-entries.mjs`: 24503 B without rpc (cap 24684 B), 35332 B with rpc (cap 35513 B); the caps are not lowered. Largest count change against the day's base `7284fcee`: `session` +0.08% (52636 to 52676); `rpc` -0.05%; the other 6 paths are the same or lower. Log: `results.tsv` of the autoresearch folder.

- **core/read-start-guard** — done 2026-12-03 (daily triage three, run 2). `readStart` in `remote-data.ts` checked `config.read.present` after its one caller had made the same check (`serve | read`). The second guard is gone. No API change.
  Owner: Claude lead (thread "Daily triage three").
  Verify: Core tests; `vp check`; size caps; the perf lanes of `pnpm validate` on base and cut.
  Proof: `tests/remote-data-edges.test.ts:56` (key `serve | read`) passes on the cut. Gates, each exit 0: `vp run -r build`; `vp check`; `vp run -r test`; `node scripts/check-core-entries.mjs`: 24684 B without rpc, 35513 B with rpc at its new cap (25 B less). Perf lanes, base and cut the same: promises 0 sync and 5 async, live heap per request, kept heap per stop, slots. The guard ran one time per start, not on a read, write, run or close path.

- **core/one-defer-drain** — done 2026-12-03 (daily triage three). Core had two copies of the close-time defer drain. The async copy (`drainDefers`, `drainEntries`, `drainCloseEntry`, `finishCloseInstance`) is gone; `drainDefersSync` does the work. No API change.
  Owner: Claude lead (thread "Daily triage three").
  Verify: Core and React tests; `vp check`; size caps; a test for the drain order.
  Proof: `tests/close-drain.test.ts` passes on main `f6a487bf` and on the cut (sync, async, throwing and rejecting hooks: same order, same `teardownErrors`). Gates, each exit 0: `vp run -r build`; `vp check`; `vp run -r test`; `node scripts/check-core-entries.mjs`: 24684 B without rpc, 35538 B with rpc, each at its new cap (78 B less).

- **core/event-target** — done 2026-12-02 (ADR 0187). Core no longer has `event.op`, `event.cell` or `event.is`; Core's own code, tests, skills, README, site and examples moved by the codemod.
  Owner: Claude lead (thread "Conclude the Tinker 0.37.0 release"); Opus writer, Opus reviewer.
  Verify: `scripts/ticket.sh`; `scripts/scip.sh refs` for each member finds none; size caps.
  Proof: main had not moved (`e5eeedeb`); gates at the branch tip, each exit 0:
  - `vp run -r build`;
  - `vp check` (0 errors, 100 warnings);
  - `VP_RUN_CONCURRENCY_LIMIT=1 vp run -r test`;
  - `vp run prose`, `vp run skills`;
  - `node scripts/check-core-entries.mjs`: 24762 B without rpc, 35616 B with rpc, each at its new cap.
  - `pnpm validate`: every lane passes but fast-code "Engine changed: v26.14.0", red on main too (this box's Node).
  - `scripts/scip.sh refs`: none in all 7 packages (review).
  - Review: READY, two doc findings fixed: `/home/paseo/plans/core-event-target/review.md`.
  - Report: `/home/paseo/plans/core-event-target/land.md`.
    No version bump: 0.37.0 is a held set.

- **cli/event-target** — done 2026-12-02 (ADR 0187 next ticket, ADR 0192 decisions 4-5). The graph reads `isEventFor(event, x)` for `wraps{}`; `test.ts` and the cli fixtures use `event.target` and `isEventFor`; `tinker upgrade --from` runs the codemod `0.37.0 event-target`.
  Owner: Claude lead (thread "Conclude the Tinker 0.37.0 release"); Opus writer, Opus reviewer.
  Verify: `tinker.graph` of the site and welcome byte-equal after the codemod (seen); `vp check` exit 0; cli tests green.
  Proof: main had not moved (`b8620718`); gates at the branch tip, each exit 0:
  - `vp install`, `vp run -r build`;
  - `vp check` (0 errors, 100 warnings);
  - `vp run -r test` (cli 335/335 tests);
  - `vp run prose`.
  - Review: READY; one nit (the test count) fixed at landing.
  - Report: `/home/paseo/plans/event-target/land.md`.
    No version bump: 0.37.0 is a held set.

- **cli/upgrade** — done 2026-12-02 (ADR 0192 decisions 2-3). The notice in `check`, `graph` and `pins`; `tinker upgrade` fetches npm's latest, writes `package.json`, installs, and starts the new CLI with `--from`.
  Owner: Claude lead (thread "Conclude the Tinker 0.37.0 release"); Opus writer, on branch `cli/event-target`; Opus reviewer.
  Verify: tests with a fake registry (a `data:` URL) and a fake `bun` on PATH pass; README CLI part and `docs/upgrade.md` name it; cli tests 335/335.
  Proof: landed with cli/event-target; same gates, each exit 0.

- **cli/tsrs-engine** — done 2026-12-02 (ADR 0190, decision 5). `"types": "tsrs"` also sets `OXLINT_TSGOLINT_PATH` to the app's `tsrs-lint` for lint, and uses `tsrs/sync` for the graph. The app's `tsrs` is found only in its own `node_modules`; `NODE_PATH` is not read.
  Owner: Claude lead (thread "Speed up tinker check"); Opus writer, Opus reviewer.
  Verify: with `types: "tsrs"`, `tinker.graph` byte-equal and the same error findings on site, template, Hedl, omarchy-mail, tinker-app, acountee; Hedl full `tinker check` by `benchctl ab` (tsc vs tsrs) says "b is faster"; `vp check` and cli tests green.
  Proof: main had not moved (`f5e39340`); gates at `8a95a3ea`, each exit 0:
  - `vp install` (workspace yaml unchanged), `vp run -r build`;
  - `vp check` (0 errors, 100 warnings);
  - `vp run -r test` (cli 308/308 tests, also under the pre-push PATH);
  - `vp run prose`.
  - `tinker.graph` byte-equal, tsc vs tsrs: site, welcome, Hedl, omarchy-mail, tinker-app, acountee; same error findings.
  - Hedl full `tinker check`, `benchctl ab`: tsc 43.9 s, tsrs 23.6 s, "b is faster".
  - Review: READY; one fix round (`cdaf748f`).
  - Land fix (`8a95a3ea`): pnpm's `vp` shim sets `NODE_PATH`, so an app with no `tsrs` found the repo's; the pre-push test caught it.
    No version bump: 0.37.0 is a held set.

- **cli/graph-ts7** — done 2026-12-02 (ADR 0190, decisions 2-4). The CLI reads the app through the TS 7 sync API (`typescript-api` = `npm:typescript@7.1.0-beta`), not the TS 5.9 JS API; one batch of `getSymbolAtLocation` per app file primes a map the walk reads. Under Bun, tinker stops with `NeedsNode` (decision 7).
  Owner: Claude lead (thread "Speed up tinker check"); Opus writer, Opus reviewer.
  Verify: `tinker graph` byte-equal to the TS 5.9 build; Hedl graph by `benchctl ab`; `vp check` and cli tests.
  Proof: main had not moved (`da2fbdf1`); gates at `3cf725c3`, each exit 0:
  - `vp install` (workspace yaml unchanged), `vp run -r build`;
  - `vp check` (0 errors, 97 warnings, as main);
  - `vp run -r test` (cli 304 tests);
  - `vp run prose`.
  - `tinker.graph` byte-equal, main cli vs branch: site, welcome, Hedl, omarchy-mail, tinker-app.
  - Hedl graph, `benchctl ab`: main 25.3 s, branch 12.4 s, "b is faster".
  - Review: 6 findings (1 important: `check()` TSDoc); one fix round (`b3c789dd`) closed them all.
    No version bump: 0.37.0 is a held set.

- **cli/types-tsrs** — done 2026-12-02 (ADR 0190, decision 1, Q1 option B). `tinker.json` `types`: `"tsc"` (default) or `"tsrs"`; the stage runs that tool from the app's `node_modules/.bin`.
  Owner: Claude lead (thread "Speed up tinker check"); Opus writer, as the first commit of cli/graph-ts7 (`046da2c9`).
  Verify: a fixture with `tsrs` gives the same findings as with `tsc`; `vp check` and cli tests.
  Proof: landed with cli/graph-ts7; same gates, each exit 0.

- **cli/capsule-line** — done 2026-12-01 (ADR 0187 decision 7). `tinker.graph` format 4 gains one `capsule` line per capsule: `exports`, `governs`, `config`, `hooks`; an exported rpc or remoteData gets its own line by path, a remoteData also its wire.
  Owner: Claude lead (thread "Promote performance best practices in Tinker"); Opus writer, Opus reviewer (one fix round, head `8b6f2b2b`).
  Verify: cli tests; every committed tinker.graph rewritten with --write and its diff read; vp check; skills.
  Proof: rebased on main `6ebba031`; gates at `e4275536`, each exit 0:
  - `vp install`, `vp run -r build`;
  - cli `vp run test` (299 tests);
  - `vp check` (0 errors, 97 warnings);
  - `vp run prose`, `vp run skills`;
  - site and welcome `tinker check` under Bun: `tinker check: OK`, no `--write` needed.
    No version bump: the CHANGELOG part waits under "Unreleased".
    The `mutation` run is pending on CI.

- **docs/readme-home** — done 2026-12-01. Root README and site home: capsule patterns, tinker CLI, performance. The README goes from 624 to 325 lines; the site home reads the README.
  Owner: Claude lead (thread "Promote performance best practices in Tinker"); Opus writer, Opus reviewer (one fix round).
  Verify: vp run prose; README fences compile; site build, check, tests; vp run skills.
  Proof: main had not moved (`35eba572`); gates at `9f4dbfc1`, each exit 0:
  - `vp install`, `vp run -r build`, `vp check`;
  - site `build`, `check`, `check:plain`, `check:style`, tests;
  - welcome `vp run test`, `vp exec tinker check`;
  - core tests; `vp run prose`; `vp run skills`.
    The home at 360 px: scrollWidth 360; only code blocks scroll.
    No core source change, so no `scripts/ticket.sh`.
    No version bump: the CHANGELOG part waits under "Unreleased".

- **cli/erosion-facts** — done 2026-12-01 (ADR 0186). `tinker.graph` format 4: `tree{…} own{n} depth{n} reach{n} weight{n}` on each operation line; `copy` lines; `outside <folder> files{n} lines{m}` lines; `tinker/plain` reads `Object.freeze(v)` as `v`; `core/operation` skill entry "a long run body". From the SCB erosion work (project files `slopbench/handover-erosion-facts.md`).
  Owner: Claude lead (thread "Add erosion facts to tinker check"); Opus writer, Opus reviewer.
  Verify: the ADR example (`order.place` calls `stock.reorder`) prints `tree{if(order.capture if(stock.reorder)) else(cart.hold)} own{4} depth{3} reach{3} weight{11}`; a callback `items.map((x) => deps.r.run(x))` prints `.map(stock.r)`; a recursive call stops; a copy in two ops is one `copy` line, and a copy inside a bigger one is not; `run: named` prints `tree{?} own{?} depth{?} reach{?} weight{?}`; a fixture with `lib/a.ts` prints `outside lib files{1} lines{n}` and an ignored `dist/` adds nothing; a format 3 file is one finding; `const f = Object.freeze(() => 1); f()` inside a `run` is one `tinker/plain` finding (red on main first); `apps/site` and `examples/welcome` graphs rewritten; `vp check`, cli tests, `vp run skills`, `vp run prose` green.
  Review: Opus reviewer READY at `53030447` (round 4); after it, `aeb0c89d` (a `?` is no op call for a copy, red first) and two doc nits (rule 4, reach text).
  Proof: rebased on main `88509dd4`; gates at `e73638e7`, each exit 0:
  - `vp run -r build`;
  - `vp check` (0 errors, 97 warnings);
  - `vp run -r test`, 13 packages, one at a time;
  - core 1542, cli 291, react 145, devtools 24, bun 155 (3 skipped), site 149;
  - entry 59, examples core 5, react 1, welcome 7;
  - blueprint 119 (1 skipped), flight-trial 148, jev 152;
  - `vp run skills`; `vp run prose`.
    No core source change, so no `scripts/ticket.sh`.
    No version bump: the CHANGELOG part waits under "Unreleased".
    mutation: https://github.com/lagz0ne/tinkered/actions/runs/46699820162 (on `77a71f65`).

- **core/capsule-govern** — done 2026-12-01 (ADR 0187). A capsule's run and write hooks see only what it governs (its exports and its `govern` record); `governance: true` sees all. Every event has `target`; `isEventFor(event, unit)` narrows it. Every capsule has a label; a repeat gets an index. A capsule's start and close are spans.
  Owner: Claude lead (thread "Promote performance best practices in Tinker"); Opus writer; Opus reviewer READY 13:42 UTC.
  Files outside the brief's scope, forced by `GovernsNothing` or the new spans: root README, `examples/welcome`, `bench/core-probe.mjs`, `packages/entry` tests, `tools/flight-trial` tests, `apps/site` (tide and tests), `scripts/fast-code-driver.mjs`, `tools/jev` labels.
  Proof: gates after the rebase on #79 (`2f363233`) exit 0: `vp check`; tests of core, react, devtools, cli, bun, entry, site (build, check, test, `check:plain`), examples core, react, welcome, blueprint, flight-trial, jev; `core#test:dist`; `vp run prose`; `vp run skills`; `scripts/ticket.sh --check-only --no-mutation core 187`.
  `pnpm validate`: every lane passes but fast-code ("Engine changed"), which fails on main too on this Node.
  Size, measured after the rebase on #79: 24,434 B gzip without rpc; 35,302 B with rpc. Duke approved 2026-12-01 13:21 and 14:46 UTC.
  Bench (queued, vs main): hooked, run, op: no difference we can see.
  Mutation: CI run after push.

- **cli/budget** — ADR 0183. `tinker.json` `budgets`; `tinker check` builds each entry with the app's Vite config after the graph and sums its start code; `cmds/index.html` 170 KB gzip by default; over the limit is `tinker/budget` with the 3 biggest packages. Probe: project files `tinkered/perf-defaults/budget-probe.mjs`.
  Owner: Claude lead (thread "Promote performance best practices in Tinker").
  Proof: on npm as 0.36.10 (2026-12-01); cli tests 270 green (5 new in `tests/budget.test.ts`); `vp check`, `vp run skills`, `vp run prose` green; template `budget (cmds/index.html 140.3 KB)`.
  Verify: template `tinker check: OK` with its page at 140 KB; a page fixture over its limit fails with `tinker/budget` and its biggest package; a lazy chunk does not count; `vp check`, cli tests, `vp run skills` green.

- **cli/answer-read** — done 2026-11-29 (ADR 0176; Duke 00:13 UTC: option A, a gate in `tinker/exit`; 13:44 UTC: "Push to tinkered main now"). `tinker check` fails when a test calls an operation, the call reaches an exit, and no test reads its answer: a `tinker/exit` finding that names the test line. Released as 0.36.0.
  Proof: landed `2a433bee` as 0.36.0, on npm (18:41 UTC); `ci` run 46270403319 and `mutation` run 46270403327 green; gates exit 0 (cli 252 tests), Opus convention-review READY; golden ck12 (tinker-app `48968a1`): `tinker check: OK`, and with line 240 as `await rename("Lost edit", 2);` one finding, `issue.rename.do` `stale`, naming line 240; template main `ab485d9` on 0.36.0 reads the 3 answers: `check:plain` OK.

- **cli/outside-stages** — done 2026-11-29 (GitHub #97; ADR 0179; Duke 14:37 UTC: "B: tinker.json names the command"). `tinker.json` `stages` lists command names; `tinker check` starts each one from `node_modules/.bin` once its own stages are clean, reads its finding lines, and prints each fix from the skill section with its rule id. Code: `runStage` in `packages/cli/src/tools.ts`, `afterOwn` in `src/main.ts`.
  Proof: `tests/outside.test.ts`, 5 of 6 red first (exit 0 and no stage ran), green after: two stages in order on the `ran:` line; a finding fails by the stage's name with its skill's fix and stops the next stage; no stage runs after a red graph; a failure with no finding and a missing command exit 2; a bad `stages` value is a bad config. Released as 0.36.2.

- **cli/mark-lines** — done 2026-11-29 (GitHub #97; ADR 0178; Duke 13:36 UTC: "1: mark line, named by declaration"). `tinker graph` prints one `mark` line per fact of a marker on a unit, named by where the marker is declared; `tinker check` compares them to `tinker.graph`. Code: `packages/cli/src/marks.ts`.
  Proof: `tests/marks.test.ts` red first (no line; exit 0), green after: a package marker and an app marker, each kind of value, and a changed value as two `tinker/graph` findings. Released as 0.36.1. 2026-11-29, 0.36.3: easel's real move table gave `from{?} set{?}`; a value inside a value is now one part per literal, by its path (`tests/marks.test.ts`, red first).

- **core/marker** — done 2026-11-29 (GitHub #97; ADR 0177; Duke 12:27 UTC: "A: an option of tag"). `tag({ label, on })` makes a marker: its fact fits the `tags` of the unit kinds that `on` names, and no scope, session, call, namespace, capsule, `depends` or `config` takes it. Types only: one overload of `tag`, and `Tag.On`, `Tag.Marker`, `Tag.Mark`, `Tag.Facts`. Next for #97: how the CLI prints a marker.
  Proof: `tests/marker.test.ts` red in `tsc` first (`on` unknown, no `Tag.Facts`), green after; core 1,503 tests; size 23,550 B of 23,550 B (0 B); `vp check`, `vp run -r test`, `vp run prose`, `vp run skills` exit 0. Released as 0.35.6.

- **cli/effect-file** — done 2026-11-28 (ADR 0175; Duke 16:07 UTC: "Push to tinkered main now"). The `exits` capsule reports, for each run, its exit and the cells written inside it. `tinker check` compares these to the committed `tinker.effects`: one line per operation, exit and write set; each line that differs is a `tinker/effect` finding. `tinker check --write` writes `tinker.graph` and `tinker.effects`. Released as 0.35.0.
  Proof: landed `a83afdbd` as 0.35.0, on npm; `mutation` run 46163950158 green; gates exit 0 (cli 228 tests), Opus convention-review READY; golden tree tinker-app `48968a1`: two `--write` runs give the same 94-line `tinker.effects`, and with the seeded bug and eroded test one finding, `src/issues/ops.server.ts:204 tinker/effect issue.rename.do stale`.

- **skills/patterns** — done 2026-11-27 (Duke: "improve our recipe", capsule patterns). Three Core sub-skills: `core/resilience` (a throttler capsule fills the backend's op slot, Duke 06:34: `smtpMail({ throttle: throttler.runner })`; retry, breaker, bulkhead), `core/messaging` (queue with a start-hook pump and dead letter, listeners list slot, wire tap run hook), `core/server` (serve + routes tables + guards list slots). `tinker skill list` shows them.
  Proof: each pattern runs in the lab (project files `tinkered/patterns/lab`, main 1ce6491): `tinker check: OK`, 9 test files, 22 ops; each plain fence typechecks, lints and runs there; `vp run skills` and `vp run prose` green. Gaps 1-3 went to the issue desk.

- **cli/graph-format-line** — done 2026-11-27 (GitHub #68, from the easel read; no decision needed, option A of the issue). `tinker graph --write` writes `# tinker.graph 2` first; a file of another format (none is 1) is one `tinker/graph` finding that says to run `--write`, not one per line. ADR 0161 point 12. Released as 0.34.13.
  Proof: `graph.test.ts` "a tinker.graph an older CLI wrote is one finding" red on main (5 shown of many), green after; cli graph + exits tests 33 green; apps/site graph rewritten, its check OK.

- **bun/serve-hostname** — done 2026-11-27 (GitHub #63, daily issue run). `serve` takes a `hostname` tag (default null: Bun's own, every interface), passed to `Bun.serve`; the `url` cell names it. Released as 0.34.12.
  Proof: `serve.test.ts` "`hostname` is the address it listens on" red on main (url host `localhost`), green after; bun 143 tests; all packages green; `vp check` 0 errors.

- **bun/linger-before-close** — done 2026-11-26 (GitHub #61, #62; Duke 2026-11-26 02:25 UTC, daily issue run). #61: a reply that leaves the body unread now waits while `serve` reads the rest and drops it, for up to 30 s (nginx `lingering_close`, RFC 9112 9.6); the connection then stays open; past 30 s it closes as before. Bun's own 413 reset the socket too, so `maxRequestBodySize` is now out of the way and every cap is `serve`'s. #62: the socket offers permessage-deflate (RFC 7692, shared compressor); a frame of 1024 UTF-16 units or more goes compressed (the `ws` package's threshold). Released as 0.34.11.
  Proof: #61 test (node:http proxy, 16 posts of 30 MB to a 1 MiB handler) red on main (3 of 8 were 502), green after; curl through a proxy: 0.34.10 gave 502 in 20 of 20 (30 MB) and 10 of 20 (2 MB), the fix gives 413 in 80 of 80. #62 test red on main (no extension in the handshake), green after. `vp check` 0 errors; all packages' tests green; style census no new hits; `pnpm validate` 2 lanes fail on this box only (fast-code engine v22.23.5 rebaseline, kept-heap), both Core-only, no Core change.

- **repo/mutation-in-ci** — done 2026-11-25 (ADR 0170, ADR 0171; Duke A, A, A). `ci` jobs on hosted `ubuntu-24.04`, side by side. `mutation` runs each push to main, one hosted job per lane, `--incremental` from the Actions cache, nightly `--force`; cli runs as 7 file shards, `scripts/mutation-score.mjs` checks its floor. The release waits for `ci` and `mutation` on one commit; leads stop running lanes by hand.
  Proof: `ci` on main 3.4 min (17 min on the box); `mutation` run 45587569363 on `2a2e65b8` green: core 6,868 of 6,868 reused, 1 min, 86.78; react 507 of 507 reused, 90.14; cli score 94.44 on 3,776 mutants (shards 69 min to 3 h 38 min, no base yet).

- **cli/graph-views** — done 2026-11-25 (GitHub #58). `tinker graph` adds `view <path>#<name> reads{…} runs{…}` for each top-level declaration that calls `useData`/`useRun` from `@tinkered/react`; facts in the op line's words, `?` where it cannot name. No per-`kind` case map (a guess about intent; offered in the issue as a follow-up). An op labelled `view` keeps its one-word key. Landed `8e7a3f4d` with #60. Released as 0.34.10.
  Proof: red tests, green; all package tests exit 0 (cli 184); `vp check` 0 errors, 80 warnings (as main); prose, skills exit 0; `pnpm validate` 21 of 22 (G110 wall clock, also red on main under load: card `core/g110-wall-clock`); strict census no new hit; Opus convention-review NOT READY (an op labelled `view` misparsed), one fix round; then a landing fix: the view tests linked `../react` and failed in the Stryker sandbox, now cli devDependencies. cli mutation with #60 below.

- **cli/graph-faults** — done 2026-11-25 (GitHub #60). Each op line gets `faults{…}` after `exits{…}`: the faults its calls of a named contract member can end with, read from Core's own `Fault` type (no list in the CLI); `calls{?}` gives `faults{?}`. No test helper (issue option 2): no new API. Landed `8e7a3f4d`. Released as 0.34.10.
  Proof: 24 red tests, green; cli 184 tests; gates as #58; Opus convention-review NOT READY (two test gaps), one fix round; cli mutation on the changed files (`graph.ts`, `main.ts`, `exits.ts`) at `5a6d03fb` (cli source byte-identical to the landed tip) 88.92, kills alone 1088/1236 = 88.0, floor 85, exit 0.

- **core/rpc-contracts-value** — done 2026-11-25 (GitHub #54, closed). `api.contracts` is the object given to `rpc()` (`3bd47f38`). `rpc()` refuses `contracts`, `receive`, `addresses` and `uploads` as addresses, its handle's own members (`68e411e0`; before, such a name threw a raw `TypeError`); `remoteData` refuses them as cells with its own message (`e29533a1`). Sizes 23,456 B no-rpc (cap 23,457 B; key orders picked so the rpc chunk's hashed name fits), 34,125 B with rpc. Released as 0.34.9.
  Proof: tests red on main, green (`rpc-config.test.ts`, `remote-data-edges.test.ts`); Core 1,488 tests, dist 1,732; `vp check` 0 errors, 80 warnings; `ticket.sh` exit 0 (a first run failed only on G110's wall clock under load 29); `pnpm validate` 22 of 22; Opus convention-review READY, then NOT READY twice (a shadowed `contracts` address, then a board cell named `contracts`), two fix rounds (the second by the lead's call), READY at `e80de9c7`; Core mutation on `021b98f2` (holds #54 and #55): 88.94 but 84.17 on kills (328 timeouts at load 20); rerun with `--timeoutMS 30000`: 86.96, kills alone 85.96 (69 timeouts), floor 85.

- **core/validation-payload-type** — done 2026-11-25 (GitHub #55, closed). `DataValidationFailed`'s registry type is the union `{ label, cause } | { address, issues }` (`f97d7d95`); 13 test reads narrow with `"label" in`. Types only: sizes unchanged. Released as 0.34.9.
  Proof: the type test fails `tsc` against the old `errors.ts` (reviewer's temp tree), passes now; a run test over memory client and server reads `address` and the issues; `vp check` 0 errors, 80 warnings; Core tests, `ticket.sh`, `pnpm validate` 22 of 22, `vp run skills` exit 0; Opus convention-review READY (one nit fixed); Core mutation as above (one lane on `021b98f2`).

- **cli/graph-uses** — done 2026-11-24 (GitHub #56; ADR 0167 amended). Each graph line ends in `uses{…}`, the labels of the resources an op's `depends` names (a fact from `depends`); a graph rule selects ops by `writes` or `uses`, never both (`{ "uses": "drizzlePg.tx", "calls": "perm.canLead" }`). `writes` rules keep their meaning. Landed `b368ec79`. Released as 0.34.9.
  Proof: 14 red tests, green; all package tests exit 0 (cli 175); `vp check` 0 errors, 80 warnings (as main); prose, skills exit 0; `pnpm validate` 22 of 22 PASS; strict census no new hit; Opus convention-review NOT READY (a false `uses{?}` on any type with `factory`, two untested `?` branches), one fix round; cli mutation on the changed files at `998ca749` (cli source byte-identical to the landed tip) 91.58, kills alone 847/926 = 91.5, floor 85, exit 0.

- **cli/graph-names** — done 2026-11-24 (GitHub #59). The graph names a capsule's rpc contract member (`calls{access.user/users.me}`) and an `atScope`/`atNamespace` controller (`reads{access.logins.get}`) in place of `?`. A bare rpc const, a capsule whose label or exports object is not written in the call, and a computed key stay `?`. A contract member ends a graph rule's path. Landed `539c7adc`. Released as 0.34.9.
  Proof: 3 red tests on main, green; cli 166 tests; `vp check` 0 errors, 80 warnings (as main); prose, skills exit 0; `pnpm validate` 22 of 22 PASS; strict census no new hit; Opus convention-review NOT READY (2 S14 hits, a doc claim), one fix round; cli mutation on `graph.ts` at `539c7adc` 93.44 (kills alone 433/488 = 88.7), floor 85, exit 0. The whole-package lane ran at about 9 h on the loaded box (load 34), so the changed file ran alone, as for cli/graph-rule.

- **core/keyed-resource-watch-closed** — done 2026-11-24 (bug 18). A keyed resource watch on a closed scope raises `Disposed` also when another reader still watches the entry: `ensureOpen` moved from `join()`'s first-watcher branch to the top of `BuiltEntry.watch()` (`861de530`). Before, that watch raised nothing and joined the entry. ADR 0157 gets an As built note for the promise `ff565316` shipped; the keyed-resource spec gets rule WatchAfterCloseRefused. Size stays 23,457 B (the cap): the check at the top of `join()` was 3 B over, the one in `watch()` fits.
  Proof: keyed-resource `watch.cfg` 24,044 states, 0 breaks (`watch-before.cfg` 24,044 states, WatchAfterCloseRefused breaks); path test red on main, green; Core 1,487 tests, dist 1,731; `vp check` 0 errors, 80 warnings; `scripts/ticket.sh` exit 0; `pnpm validate` 22 of 22 PASS; Opus convention-review READY (one nit, fixed in `2255199d`); Core mutation on `2255199d` 88.34 (kills alone 85.38, 203 timeouts on a busy box), floor 85, exit 0. Released as 0.34.9.

- **core/keyed-watch-closed-scope** — done 2026-11-24. A keyed watch on a closed scope raises `Disposed` and leaves no part: one open check at the top of `KeyedControl#join`. Before, a refused watch left its part (the next `where` gave back the same reader), and with another part watched a new part's watch raised nothing and called the root's listener (on a `remoteData` board, an ask to the server). Duke 2026-11-24 07:45 UTC (card): the no-rpc cap is 23,457 B, up 10 B. Fix `34c79014`, cap `18bfc92c`. Released as 0.34.8.
  Proof: 2 tests red on main, green (`keyed-data.test.ts`); Core 1,485 tests, dist 1,729; `vp check` 0 errors, 80 warnings; `scripts/ticket.sh` exit 0; `pnpm validate` 22 of 22 PASS; size 23,457 B no-rpc (cap 23,457 B), 34,094 B with rpc; Opus convention-review READY, no findings; Core mutation on `2258cbaf` 86.79 (kills alone 85.80), floor 85, exit 0.

- **react/use-data-keyed-disposed** — done 2026-11-24. `use-data-keyed.test.tsx` threw `Disposed` 1 in 147 runs. Cause 1: React's subscribe ran after the scope closed; now it takes no subscription (`56d29395`). Cause 2: after close a written cell reads its initial value (ADR 0069), so React saw a change and rendered again, and the render raised (ADR 0144 d3); now `useData` keeps the last value it read while open (`e78fc435`). Option B (change ADR 0069) was not taken. Released as 0.34.8.
  Proof: red tests on main for both causes (5 of 5 runs each), a StrictMode build-once test (red with the calls swapped); after the fix `use-data-keyed.test.tsx` 200 runs, 0 failures; React 145 tests; `vp check` 0 errors, 80 warnings; `pnpm validate` 22 of 22 PASS; Opus convention-review NOT READY once (a false TSDoc claim), then READY twice, one fix round each part; React mutation on `e3e323ee` 90.38 (kills alone 88.18) and on `2aec7c9e` 90.34 (kills alone 88.36), floor 85.

- **skill/part-whole-key** — done 2026-11-24 (thread lead, from CUJ run 16: 3+ writer steps failed on it). The core/rpc skill now says a part can be one member by its whole key: after a set, Core asks again for each changed member by its whole key (ADR 0138 d11), so a read guard for `where({ userId })` also gets `{ teamId, userId }`. A 4-line guard shows the check.
  Proof: `vp run prose` exit 0, `vp run skills` exit 0. Released as 0.34.8.

- **bun/early-answer-close** — done 2026-11-24. A reply that leaves the request body unread now sends `connection: close`, as Go's net/http does: `serve` closes any handler's reply and its own 404 and 413 when the body was not read to its end; `ws.ts` closes its `admit` refusals, its 503s, its 413, and a bytes POST reply whose implementation left the body unread (for a bare `Bun.serve` host). A body read to its end keeps keep-alive. Under `serve` on main, `close()` did not hang (the body pipe stopped it); a bare host did. Fix `077361dc`, `4805e37d`; `e4684b9d` fixed a test that failed under `bun test` (`expect.poll`).
  Proof: 6 tests red on main, then green (`serve.test.ts`, `upload.test.ts`); bun 140 tests (vitest and `bun test`); `vp check` 0 errors, 80 warnings (as main); `pnpm validate` 22 of 22 PASS; Opus convention-review READY with 1 question and 2 nits, one fix round (all four items), READY at `2677c592`; bun mutation on `e4684b9d` 86.95 (kills alone 86.83) and `run.ts` 91.53, floor 85, exit 0. The first lane run on `2677c592` stopped in its dry run on `expect.poll`. Released as 0.34.8.

- **bun/body-limit-per-handler** — done 2026-11-24 (GitHub #57; Duke 2026-11-23 23:39 UTC: "Address the body limit issue then release"). `serve` holds each handler to its own `maxBody`, 1 MiB when unset: a read past it (Content-Length or count) fails, and `serve` answers 413 with `connection: close`. `maxRequestBodySize` stays the backstop; a `bytes()` key keeps its own max. A handler with a body gets a copy of the request and a server whose `requestIP`, `timeout` and `upgrade` map it back to Bun's own. Fix `5066a5fd`, `9c49a70c`. Released as 0.34.7.
  Proof: 3 tests red on main and the `requestIP` test red before its fix, then all green (`serve.test.ts`); bun 134 tests, all packages green; `vp check` 0 errors, 80 warnings (as main); `pnpm validate` 22 of 22 PASS; Opus convention-review NOT READY (`requestIP` on the copy gave null), one fix round, READY at `9c3456b3`; bun mutation on `9c3456b3` 86.74 (kills alone 86.62) and `run.ts` 91.53, floor 85, exit 0.

- **core/member-ask-fault-hidden** — done 2026-11-23 (bug 17). A member ask's fault (refused, failed, invalid, link) now puts each part in use that holds a member of the ask in fault, as ADR 0139 d4 wants; before, `board.faults` showed refused while `board.status(part)` stayed `ready`. `ready` still needs a whole hold; a stream's fault stays its own part's. Fix `e9b2f29b`, review round `9483e4a6`.
  Proof: remote-part `member.cfg` 2,860 states, 0 breaks (`member-before.cfg` 2,998 states, MemberFaultReachesPart breaks); 3 path tests red on main, green (`tests/statechart/member-fault-paths.test.ts`), plus 2 overlap tests; Core 1483 tests, dist 1727; `vp check` 0 errors, 80 warnings (as main); `scripts/ticket.sh` exit 0; `pnpm validate` 22 of 22 PASS; size 23,445 B no-rpc (cap 23,447 B, was 23,447 B), 34,082 B with rpc (cap 35,232 B, was 34,071 B); Opus convention-review READY with 3 nits and 1 question, one fix round; Core mutation on `9483e4a6` 86.76 (kills alone 85.85), floor 85, exit 0. Released as 0.34.7.

- **core/stream-call-session** — done 2026-11-23 (ADR 0169, project thread "Fix two remote stream bugs"; closes `core/local-stream-signal`). Any rpc stream call with a `signal` or `tags` broke: its child session (ADR 0090) ended when the call returned the reader, so a remote stream was cut at the answer and a stream run here never answered. Duke 2026-11-22 14:57 UTC picked A, the fetch rule: a stream key's call opens no child session (one check in `runHookCall`); the signal stops the stream as a break does; the tags bind the stream's own run and its lifecycle hooks; an aborted signal starts nothing. Duke 2026-11-22 22:57 UTC picked A for size: the no-rpc cap goes up 6 B to 23,447 B.
  Proof: rpc-stream spec 394 states, 0 breaks (before: 411 states, 3 breaks); kit cases on memory and ws and 4 path tests red on main, green; Core 1477 tests; `vp check` 0 errors; Opus convention-review NOT READY (tags missed the lifecycle hooks, tests), one fix round; on the box (Node 26.13.1) on `921b6ae3` (clean, same Core code as landed): fast-code bytecode and inlining PASS, same as main; `ticket.sh --check-only` exit 0; size 23,447 B (cap 23,447 B), 34,071 B with rpc; `check-slots` exit 0; Core mutation 87.20, kills alone 85.60, exit 0. Released as 0.34.6.

- **ci/validate-lanes** — done 2026-11-22. CI runs `pnpm validate` on every push to main, in a `validate` job on the box runner, on the Node that `scripts/fast-code-baseline.json` pins. `scripts/validate.mjs` uses the workspace's own `vp`, not a box-only path.
  Proof: CI run 45083550206 on `d25a71dd`: the `validate` job green (all lanes, 3 min); locally with no box path, 22 of 22 lanes PASS on Node v26.13.1.

- **repo/validate-three-lanes-red** — done 2026-11-22. `pnpm validate` exits 0 on the box's Node (v26.13.1). The three red lanes had three causes:
  - graph: `entry`'s `http.request` now sets its attributes on its own span (no hand-rolled `http GET /x` span); `bun` and `entry` ship span-tree tests (0.34.2).
  - two hands: `bun` and `entry` src, `apps/*/src/routes.tsx` and `apps/*/tinker/components/requests/` join the allowlist (Duke 2026-11-22 10:50, option A).
  - fast-code: bytecode back under budget in `core/hot-bytecode-back` (0.34.4, Duke 11:09, option B); the F9 name counts reset to Core 412, React 38 (Duke 22:58 UTC, option A).
    Proof: `pnpm validate` on Node v26.13.1: all 22 deterministic lanes PASS, exit 0; `node scripts/check-fast-code.mjs` slots actual Core 412, React 38.

- **cli/graph-rule** — done 2026-11-22 (ADR 0167). `tinker.json` takes `graph.rules`: a cell pattern, the operation that makes the check, and `except` operations with a reason. The `graph` stage of `tinker check` reports `tinker/graph-rule` for each operation that writes a matching cell but does not reach that operation in its calls; a `?` on the way is a finding too. The operation skill says how to read the graph before a check, and how to write a rule.
  Proof: 18 fixture tests in `packages/cli/tests/graph-rules.test.ts`, red without the code. On the landed tip: `vp check` 0 errors, `vp run -r test` exit 0 (2,394 tests), `vp run prose` exit 0, `vp run skills` exit 0; strict census: no new hit. cli mutation, changed files, on `ce7d05d0` (clean; main's later commits change only `packages/cli/package.json`'s version): 861 killed, 195 timeout, 17 survived at load 10-19; the 195 timeouts re-run at 60 s, concurrency 2, and merged: 992 killed, 1 timeout, 80 survived, 5 no cover. Kills alone 992/1,078, 92.02 %. Opus convention-review NOT READY (G1/S14 index read; nits T3, F11, C14, L4), one fix round by the lead.

- **core/hot-bytecode-back** — done 2026-11-22 (Duke 2026-11-22 11:09, option B). `runOnce`, `runHookChain` and `resolveDep` are back under their bytecode budget, with no change in behavior. The capsule checks moved out of the hot path; A16c, A16d and A16e pin them: an op held in a tag slot raises `CapsuleMissing` before any work, before its run hook, and on an `ns` call after close. The fast-code baseline moved to Node 26.13.1.
  Proof: Node 26.13.1 bytecode `runOnce` 527 -> 497, `runHookChain` 215 -> 169, `resolveDep` 247 -> 215; `node scripts/check-fast-code.mjs` bytecode, inlining (3/3), closures and client PASS (slots FAIL is the F9 count, `repo/validate-three-lanes-red`). Size 23,440 B without rpc (cap 23,441 B) and 33,971 B with rpc (cap 35,232 B); `node scripts/check-slots.mjs` exit 0. `benchctl ab`, 40 rounds x3 vs main: op b is faster x3 (-2.1/-4.6/-4.1%), run b is faster x3 (-2.4/-5.4/-2.8%), tagged and hooked no difference we can see x3. Core mutation on `70373525` (clean, `6f203c8c` after the rebase) 86.68, kills alone 85.77, exit 0. Opus convention-review NOT READY (A16e, TSDoc, the `openHookRun` name), one fix round. Released as 0.34.4.

- **bun/ws-early-stop** — done 2026-11-22 (found by the port review, project thread "Fix two remote stream bugs"). A ws watch and its stop in one frame: the stop came before the watch's controller was kept (after `await createSession`), so it was dropped and the server stream ran until the socket closed. Now the stop is kept before the first await, a 503 drops it, and a watch stopped while its session opened serves nothing (ADR 0090: an aborted signal starts no body). A watch now counts toward `maxWatches` from its arrival.
  Proof: three new tests in `packages/bun/tests/ws-server.test.ts` fail without the fix (one checks each call and watch closes its session); bun tests 126 green; `vp check` 0 errors; Opus convention-review NOT READY (line comments, 503 deleted a call's id, session passed to a helper), one fix round; bun mutation on `12c47e59` (clean) 87.05, kills alone 86.9, exit 0. Released as 0.34.3.

- **core/closed-follows-first-cause** — done 2026-11-22 (ADR 0165 d2 amend; ADR 0028 notes it). `closed` now follows the first cause, as `settled` does (Duke 2026-11-21 14:58 UTC, option A): `close()` first, then a start error, gives both cancelled, and the late error is not in `teardownErrors`. A later error after a start timeout is also left out of `teardownErrors`. Fix `5ac894d3`. Released as 0.34.1.
  Proof: scope-life spec on main breaks only ClosedFollowsFirstCause (131 states); after the fix 13 rules, 127 states, 0 breaks. Path test and the timeout-first test red on main, green; the old pinning tests now name the new rule. `scripts/ticket.sh --check-only --no-mutation` exit 0; size 23,413 B / 33,945 B (caps 23,441 / 35,232); `node scripts/check-slots.mjs` exit 0; `pnpm validate` fails only the 3 lanes that fail on main (`repo/validate-three-lanes-red`). Core mutation on `e1c078ef` (clean) 86.84, kills alone 85.7, exit 0. Opus convention-review NOT READY (the timeout-first drop was unstated; the fix commit was red alone), one fix round by a second Opus writer (the first one's agent was closed).

- **core/stop-signal-then-later-event** — done 2026-11-21 (ADR 0165, amends ADR 0134 d2). Bug 3: a stop signal during start, then a start error, a timeout or a `close()`, made `ready` report the later event. Now the first cause wins: `ready` rejects with it, and the new `scope.settled` (a promise that never rejects: success with the handle, cancelled with the reason, or failed with the error) names the same cause; a later error is dropped. The handle's `settled()` is renamed `idle()`, same behavior. Fix `aa79955b`. Released as 0.34.0.
  Proof: scope-life spec on main 12 rules, 199 states, 5 breaks (all bug 3); after the fix 12 rules, 131 states, 0 breaks. Path tests `tests/statechart/scope-life-paths.test.ts` red on main (4 of 5), green; success and close-first shape tests added in review. `scripts/ticket.sh --check-only --no-mutation` exit 0. First landed as `f49fdb40`: CI's slot gate put `settleRun` at V8 slot 256, so it was reverted (`ed9b97f0`); the two new consts moved to the end block (`8db2c22f`). Size 23,441 B without rpc (cap 23,441 B: Duke 2026-11-21 14:27 and 23:19 UTC, option A both times) and 33,972 B with rpc. `node scripts/check-slots.mjs` exit 0 (headroom 0); `pnpm validate`: 3 lanes fail, the same 3 on main without this card (`ce428e0e`): see `repo/validate-three-lanes-red`. Core mutation on `27c506b6` (clean) 87.94, kills alone 85.2, exit 0 (a first run at load 18 was 84.9 on kills alone, from 246 timeouts). Opus convention-review NOT READY (no success-shape test; a README bullet), one fix round.

- **core/rpc-split** — dropped 2026-11-21 (ADR 0166; Duke 11:12: "Drop the split"). Step 4 of Fable's reconstruction B. Built on box branches `core/rpc-split` (both sides lazy) and `core/rpc-split-c` (server side lazy); all gates green on both; not landed.
  Proof: ws page start set, gzip: main 34,616 B; both sides lazy 34,232 B plus one more fetch; server side lazy 33,575 B (server set +1,069 B). Hedl start set: 259,044 / 258,592 / 257,967 B. Start cost: no difference we can see (`benchctl ab`). The ADR's "Result" section holds the numbers.

- **flight-trial/fixture-parse-per-scope** — done 2026-11-21 (ADR 0100). Each supplier scope read, gunzipped and zod-parsed the 7 MB fixture. Now a test file that starts several suppliers parses it once in `beforeAll` and presets the exported `flightFixture` resource into each supplier scope; the app keeps one scope per process, so it parses once. A module-level cache was the first design; review caught that ADR 0100 bans a module-level cache, so the test owns the parse. The real factory still runs in `protocol`, `requests`, `service-observation` and `entries`.
  Proof: bench queue (`benchctl ab`, 4 supplier scopes, base `0509b59d`): median 2,194 ms to 1,444 ms, verdict b is faster (-34.2%). 30 runs of the flight-trial tests at load 12.2-16.5: 30/30 passed, 0 timeouts (the box did not reach load 30). The first supplier test is back to the 5 s default (0.72-1.71 s over the 30 runs). Gate EXIT 0. flight-trial mutation on `811c4553` (clean; same `tools/flight-trial` as landed) 90.99, kills alone 85.7, exit 0. Opus convention-review READY with the ADR 0100 question; one fix round (preset, not cache).

- **flight-trial/mutation-lane-dist** — done 2026-11-21. The flight-trial mutation lane failed its first test run on main: "the supplier entry serves its settings and closes cleanly on SIGTERM" gave `Unexpected end of JSON input`. Both entry tests' child mode spawns `../dist/index.mjs`, but `stryker.config.json` left `dist` out of the sandbox, so the child printed nothing (the payment one never ran: the runner stops at the first failure). Broken since `8ffbb857` (2026-10-07), when the child moved to `dist`. Now `dist` is copied (built, not mutated). Found while landing `flight-trial/fixture-parse-per-scope`.
  Proof: lane on `0509b59d` (main) with the old config: dry run fails, exit 1; with this config: 88.79, kills alone 86.8 (1,540 / 1,775), exit 0. The lane needs a fresh `vp run -r build` first, as every gate does. Opus convention-review READY, no fix round (3 card nits applied).

- **core/rpc-sweep** — done 2026-11-21. Steps 0-2 of Fable's reconstruction B for the rpc chunk: 0 rewrite `build/private-fields.json`; 1 drop unread step keys and share small steps in rpc, rpc-lifecycle and remote-data; 2 remove the config-parameter keyed board and `fill` (Duke 2026-11-20 14:13: "During that journey, we'll clean outdate, old deadcode"; ADR 0135 amended). Released as 0.33.0 (it removes the public `config` and `fill` options and shrinks `transport.lifecycle`'s type).
  Step 3 (remoteData uses each cell spec's key rules) is parked until step 4's split, which may move the key rules anyway: Core's `holds` and `textsOf` are shortened private names, so a shared helper needs a public name or a +4 B core chunk (prototype: -58 B with rpc, core chunk 22,728 -> 22,732 B).
  Proof: size on main `0509b59d` 23,268 B without rpc and 35,218 B with rpc; branch 23,257 B and 33,787 B (-11 B, -1,431 B). `pnpm validate`: kept heap per stop 11 B for "a keyed part a reader joins, then leaves" (budget 64 B); it fails only the 3 lanes that fail on main (fast-code ratchets, graph, two hands; same text as main). Core mutation on `86dde4f8` 85.64 on kills alone (5831 killed, 103 timeout, 775 survived, 100 no cov), clean tree at start and end; the landed head's Core src and tests are byte-identical (main moved by `CLAUDE.md` only). `ticket.sh --check-only --no-mutation` exit 0 on the landed head. Opus convention-review READY after one fix round.
  Impact (`git grep` on `origin/main` for the removed pieces; `scripts/scip.sh refs` on the branch):
  - `remoteData(cells, { config })`, `board.<config key>` and `fill`: `bench/heap-stop.mjs` (its stop now joins and leaves a keyed part); core `remote-data-keyed` and `remote-data-held` tests and bun `remote-data-keyed` test (deleted; the unkeyed session-write test moved to `remote-data.test.ts`); the config cases of `remote-data-edges` and `remote-data-keyed-cell`.
  - `lifecycle.isOwn`, `lifecycle.parts`: no reader. `lifecycle` refs: `rpc.ts`, `rpc-transport.ts` (export), `rpc-lifecycle.test.ts` (`runHooks`), `exit-attribute.test.ts`.
  - `remoteData` refs left: core `main.ts` and 12 core test files; 4 bun test files (on the dist). No app, example or site code.
  - Docs: the Core README line (gone), ADR 0135 Status, ADR 0137 rule 5 (removal note), `docs/states/remote-part/README.md` (clause gone). History left as is: CHANGELOG 0.31.14, ADR 0136 line 30 (Hedl's old code).

- **core/follow-stop-after-open** — done 2026-11-21. In `remote-data.ts` `follow`, the abort listener on `part.stop.signal` was added after the stream opened; if the last reader left during the open, the signal had already aborted, the listener never fired, and the server stream stayed open until the root closed. Now `follow` checks the signal after it adds the listener. Fix `299db120`. Released as 0.32.5.
  Proof: `remote-data-keyed-cell.test.ts` "a reader that leaves while its part's stream opens ends the stream once it opens", red on main; ticket steps green; sizes 23,268 B / 35,218 B (caps 23,272 / 35,232); Core mutation on `f34160ee` (clean; same src and tests as landed) 86.25, kills alone 85.3, exit 0. Opus convention-review READY after one round.

- **bun/client-empty-tick** — done 2026-11-21. After `drop()` emptied `out`, the tick `post` had scheduled still ran with nothing to send and opened a new socket, which stayed open until the scope closed. Now a tick with an empty batch returns and opens no socket. Fix `a1b598ee`. Released as 0.32.4.
  Proof: step 5 of `statechart-rpc-call.test.ts` expects 1 socket, red on main (`sockets: 2`); bun, entry and site tests green; bun mutation on `bfa3e0ec` (clean; same src and tests as landed) 86.78 (kills alone 86.3) and 91.53, exit 0. Opus convention-review READY, no fix round.

- **react/run-hidden-no-render** — done 2026-11-21 (ADR 0032 d2). A test now pins the `RunOwner` promise: a run that ends while an Activity hides its view renders nothing, and the show renders the latest state. Test only, no `src` change. Released as 0.32.3.
  Proof: `use-run-owner.test.tsx` fails with `this.live = false` removed (`expected 3 to be 2`), passes with it; React gate EXIT 0; React mutation on `15932f0d` (clean; same src and tests as landed) 91.17, exit 0. Opus convention-review READY, one round (say why the hidden rerender is there).

- **core/failed-holder-blocks-close** — done 2026-11-20 (ADR 0063 d3/d4, ADR 0027). A failed build kept its instance, which still held its dependency, but lost its edges; a release of that dependency then waited for the failed holder, and `close()` never resolved. Now a failed instance keeps its edges, so the release ends it first, then the dependency. Fix `336a2885`. Released as 0.32.2.
  Proof: `instance-release.test.ts` close tests, red on main; ticket steps green; sizes 23,267 B / 35,212 B (caps 23,272 / 35,232); Core mutation on `0cf8a38a` (clean tree) 86.14, kills alone 85.3, exit 0. Opus convention-review READY after one round (throw a cause, T07).

- **core/keyed-wake-after-close** — done 2026-11-20 (ADR 0157 d5). On main no late build ran: a keyed entry parked on a source that settled after the scope closed woke, read the source, and threw `Disposed` into a promise nobody caught. Now a settle after the close wakes nothing (`BuiltEntry.park`). Fix `be11dbcc`. Released as 0.32.1.
  Proof: a `resource-keyed-life.test.ts` test (no build, no error), red on main; ticket steps green one task at a time; sizes 23,262 B / 35,207 B (caps 23,272 / 35,232); core mutation 86.55 on `7b85feda` by the lead, exit 0 (kills alone 85.0: 6,001/7,061; core source byte-identical to the landed head). Opus convention-review NOT READY (wrong bug name), one rename round, READY.

- **core/status-holds-part** — done 2026-11-20 (ADR 0164; Duke 2026-11-20 04:25: B). A watch of `board.status(read)` holds the read's part, as a reader of the part does; `get()` stays a peek; the first holder hears `pending`. Caps raised by Duke: rpc +96 B to 35,232 B (08:46), no-rpc +16 B to 23,272 B (09:45). Released as 0.32.0.
  Proof: 6 seam tests in `packages/core/tests/remote-data-status-holds.test.ts`, all red on main, green; Core 1473, Core on the built files 1717, React 139; `ticket.sh --check-only --no-mutation` exit 0; size 23,259 / 35,203 B (main 23,250 / 35,123 B); core mutation on `721cb812` 85.61 on kills alone (6039 killed, 181 timeout, 730 survived, 104 no cov), Core src and tests byte-identical on the landed head; muse-h-4 20/22 on main's dist, 22/22 on the branch's (`/home/paseo/cuj10/STATUS-HOLDS.md`, rescore in `/home/paseo/cuj10/status-holds/rescore/`). Opus convention-review READY after one fix round.

- **flight-trial/supplier-search-timeout** — done 2026-11-20. The first test of `supplier.test.ts` starts two suppliers, and each reads, gunzips and zod-parses the 7 MB flight fixture, then copies its offers: about 0.4 s each on a quiet box, up to 2 s each at load 30, plus a cold import inside the test. The app is now imported once at the top of the file, and that one test gets 20 s (peak 4.4 s at load 34), with the reason in a comment. Test-only, no release.
  Proof: at load about 32, 5 of 24 runs timed out before, 0 of 30 after; flight-trial 148 tests, `vp check` 80 warnings; Opus convention-review READY (the work is real; no honest test-only way to share the fixture).

- **react/starting-scope-disposed-flake** — done 2026-11-20. The unhandled `Disposed` came from the FIRST test of `starting-scope.test.tsx`: its `await using` scope closed while the tree was still mounted (`vitest-browser-react` unmounts in the next test's `beforeEach`), and `useData`'s subscribe from a Suspense-retry commit ran after the close; Vitest blamed the next test. The two tests that pass their own scope now unmount first. `src` stays loud on a late subscribe (ADR 0144 d3's rule). Test-only, no release.
  Proof: under load (6 busy loops, load 18-26) 3 failures in 60 runs before, 0 in 50 after; a probe that closes before the subscribe got `Disposed` 3 of 3; react 139, site 145, example-react 1, `vp check` 80 warnings; Opus convention-review READY (no other test has this race).

- **react/owned-scope-strict-replay** — done 2026-11-20 (ADR 0031 amended). A `ScopeProvider create` inside a `<Suspense>` keeps a root its children rendered with across StrictMode's replay on reveal (it closes one microtask after the cleanup); a root never rendered closes at once; a real unmount still closes it. Fix `bc6922d6`. Released as 0.31.17.
  Proof: `scope-provider.test.tsx` "under StrictMode inside Suspense, create mode keeps one root and one session once the data loads", red on main (stays on fallback), green; react 139, site 145, example-react 1, `vp check` 80 warnings; React lane on `f09686fc` (byte-identical): 90.35, kills alone 432/487 = 88.7%, exit 0. Opus convention-review READY.

- **core/invalidate-refused-returns-early** — done 2026-11-20 (bug 12, [remote-part](docs/states/remote-part/README.md); ADR 0147 d4; Duke 2026-11-19 option A; cap Duke 2026-11-20 07:23). `await invalidate` on a refused keyed part ends with the reopened stream's first value or fault, or when the part leaves. Fix `b036f396`. Released as 0.31.16.
  Proof: InvalidateAwaitsItsAsk (exact-one-ask check loosened to `>= 0`, Duke's option A) red on main, green; two tests that the await ends on a second refusal and on a leave, each red without its line; ticket steps green (one task at a time); sizes 23,250 B and 35,123 B (caps 23,256 / 35,136); core mutation 87.27 on `c0d82618` by the lead, exit 0 (kills alone 84.8: 172 timeouts under the box's load; core source byte-identical to the landed head). Opus convention-review READY; one small round (tests, docs).

- **core/session-handle-after-body** — done 2026-11-20 (bug 9, [session-life](docs/states/session-life/README.md) HandleDeadAfterBody; ADR 0071 d1; caps: Duke 2026-11-20 03:12 and 07:23, option A). A leaked session handle refuses `onClose`, `resolve` and `controller` with `Disposed` once its body ended, plain and hooked; owned work keeps running (ADR 0028). Fixes `f81d82b6`, `1e5f223d`. Released as 0.31.15.
  Proof: the HandleDeadAfterBody path test and its control in `packages/core/tests/statechart/session-life-paths.test.ts`, red on main; a plain-and-hooked resolve/controller test in `session-end.test.ts`, red on the first fix; the ticket steps green on the rebased head (run one task at a time under another session's load; site and React re-run once for Chromium connect and the known `Disposed` flake); sizes 23,249 B (cap 23,256) and 35,088 B (cap 35,136); core mutation 86.43 on `b81ded71` by the lead, exit 0 (kills alone 85.0: 5,989/7,046; core source byte-identical to the landed head). Opus convention-review NOT READY (hooked sessions; untested refusals), one fix round, READY.

- **core/refused-key-reopens** — done 2026-11-20 (bug 13, [remote-part](docs/states/remote-part/README.md) KeyStream; ADR 0140 and ADR 0137 amended; Duke 2026-11-19 13:59 option B; cap: Duke 2026-11-20 03:12 option A). Any fault but `link` ends asking for every key; `invalidate` takes plain keys (`{ notes: {} }`) and resolves on the new value or fault; an invalidate during an open is kept; the site's sign-in calls `invalidate`. Released as 0.31.14.
  Proof: the key-stream path test (renamed to the rule), plain-key and keyed invalidate tests, an invalidate-while-opening test red on the first fix, the site's sign-in test; `scripts/ticket.sh --check-only --no-mutation` exit 0; sizes 23,233 B (cap 23,256) and 35,071 B (cap 35,072); core mutation 87.11 on `f664ac30` by the lead, exit 0 (kills alone 84.7: 165 timeouts while another writer loaded the box; core source byte-identical to the landed head). Opus convention-review NOT READY (an invalidate during an open was lost; ADR wording), one fix round, READY.

- **react/mutation-floor** — done 2026-11-20. React's mutation lane clears 85 on kills alone: 417/471 = 88.5% on `e9b722cb` (clean tree; was 398/498 = 79.9%). Stryker uses `timeoutMS` 60000 and a Stryker-only Vitest config (`vite.stryker.config.ts`, an 8 s per-test timeout: caught mutants failed several 15 s tests in a row and ran past Stryker's limit). New behavior tests: `<Activity>` hide and show, late builds dropped by a refetch, a reset's new key, server renders, cell swaps, `NoProvider` for every hook. Dead scope checks removed (ADR 0144 keys each provider's subtree). Released as 0.31.13.
  Proof: logs `react-mutation-floor-final.txt` (88.5% kills alone, 90.23 score); react, site, example-react tests, `vp check` 80 warnings; Opus convention-review NOT READY (84.1%), one fix round, READY (no kill came from a test timeout). Survivors: equivalent or server-only, listed in the writer's report.

- **react/strict-session-suspense** — done 2026-11-19 ([session-provider](docs/states/session-provider/README.md), ReachesStable; ADR 0031; Duke 2026-11-19 13:59 option A). A session the children rendered with closes one microtask after the effect's cleanup, so StrictMode's replay on a Suspense reveal takes it back; a session never rendered closes at once; a real unmount still closes it. Fix `52afd886`. Released as 0.31.12.
  Proof: the path test moved with steps 7 to 11 cut and the end rule `creates <= 2, builds: 1, live: 1` (Duke's option A), red on main (`creates` 3), green; its control passes; react 127, site 145, example-react 1, `vp check` 80 warnings; React lane on `6a0980ae` (react source and tests byte-identical to the landed head): score 86.75, exit 0, kills alone 70.7% (main level about 72%; card `react/mutation-floor`). Opus convention-review NOT READY (names, TSDoc), one fix round, READY.

- **core/keyed-entry-dropped** — done 2026-11-19 (bug 1, [keyed-resource](docs/states/keyed-resource/README.md) cause A; ADR 0150 d5, ADR 0157 d4, d5; Duke 2026-11-19 13:59 option A). The entry still leaves the map with its last watcher; a watch of a dropped entry joins its key's live entry (or puts it back when the key has none), and a read of it goes to the live entry too. Fixes `ecc3be31`, `f2125284`. Released as 0.31.11.
  Proof: paths 1 (last expectation changed to Duke's rule) and 2 in `packages/core/tests/statechart/keyed-resource-paths.test.ts` and the two React path tests in `packages/react/tests/statechart/keyed-resource-react.test.tsx`, red on main, green; a held-read test, red on the first fix; `scripts/ticket.sh --check-only --no-mutation` exit 0 on the rebased head; size 23,232 B (the cap); core mutation 86.06 (kills alone 85.2) and React 86.99 on `0b91e55b` by the lead, exit 0 (sources byte-identical to the landed head). Opus convention-review NOT READY (a held read still built), one fix round, READY. Left open in the docs: a held core read with no live entry builds the dropped entry and does not put it back (React does not reach it).

- **react/use-run-hidden** — done 2026-11-19 (bugs 15 and 16, [react-run-resource](docs/states/react-run-resource/README.md) `UseRun`; ADR 0032 d2). `RunOwner.attach` keeps the latest state across a Suspense hide and show; `finish` fires the callbacks once per run, also while hidden or after unmount; React renders only while live. Two behavior changes, agreed by Duke (2026-11-19 13:59, "Agreed to all"): a StrictMode replay keeps the run; a provider switch (a remount, ADR 0144 d2) fires the old run's callbacks; an op change still drops them. Fix `495e2c29`. Released as 0.31.10.
  Proof: the 3 tests in `packages/react/tests/statechart/use-run-paths.test.tsx`, red on main, green; react, site, example-react tests; `vp check` 80 warnings; React lane (`vp run mutate`) on `ab4e4e9a` (react source and tests byte-identical to the landed head): score 86.99, exit 0, kills alone 70.4% (main with the same command: 88.11 / 71.97%; the kills-alone floor is card `react/mutation-floor`). Opus convention-review READY; nit round.

- **react/mutation-lane-no-tests** — done 2026-11-19. The React mutation lane runs again: `packages/react/vite.config.ts` aliases `@` to its own `src` (as core, cli, devtools and entry do), because Stryker's sandbox leaves `tsconfig.json` out and `tsconfigPaths` loaded the real `src` above it, so Vitest found no test of the mutated copy. Broken since `dfb872e0` (2026-10-12, `@/` imports). Landed `3b0371f4`; test config only, no release.
  Proof: on `3b0371f4` (main plus the fix), `vp run mutate` ran 119 tests in the dry run and killed mutants: Stryker score 88.11, exit 0; kills alone 339/471 = 71.97% (76 timeouts at the config's 15 s, 54 survived, 2 no coverage, all in `src/index.ts`). Build, `vp check` (80 warnings), react 120 tests: exit 0. Opus convention-review READY.
  Open: the kills-alone measure is under 85; a run with the old record's `--timeoutMS 60000` follows (see `react/mutation-floor`).

- **core/own-signal-stream-failed** — done 2026-11-19 (bug 14, [rpc-stream](docs/states/rpc-stream/README.md); ADR 0133 d1, ADR 0154 d2). A stream stopped by its own session (the caller's signal) ends clean on memory and ws; the watch hook gets the watch's own session signal (`memory.ts`, bun `tools.ts`), so an `AbortError` the caller did not cause still ends `failed` with a log. Fix `62b3364f`. Released as 0.31.9.
  Proof: OwnStopIsNotFailed in `packages/core/tests/statechart/rpc-stream-paths.test.ts`, red on main, green; a meta `AbortError` test and a ws own-stop test, red on the first fix; `memory.test.ts` tightened by one line; `scripts/ticket.sh --check-only --no-mutation` exit 0 on the rebased head; sizes 23,224 B and 34,960 B; core mutation 86.07 (kills alone 85.3) and bun 86.73 / `run.ts` 91.53 on `d43cedc6` by the lead, exit 0 (sources byte-identical to the landed head). Opus convention-review NOT READY (the first fix keyed on the error's name), one fix round, READY.

- **core/remote-parked-part-wakes** — done 2026-11-19 (bug 11, [remote-part](docs/states/remote-part/README.md); ADR 0139 d4, ADR 0141). A late answer leaves a parked part, and the parts that ride it, in their fault; so does an answer for a live part that holds it (`stand` skips them). A link fault is the one late answer that wakes it: it shows `link` and its stream reopens with back-off. Fixes `fb7679b4`, `ee58cbaa`. Released as 0.31.8.
  Proof: RefusedWaitsForTrigger and LinkFaultHeals in `packages/core/tests/statechart/remote-part-paths.test.ts`, red on main, green; `remote-data-keyed-parked.test.ts` (a rider; a shared live part) red on the first fix; `scripts/ticket.sh --check-only --no-mutation` exit 0 on the rebased head; size 23,222 B and 34,953 B with rpc; core mutation 86.19 on `0fbc3ce9` by the lead (kills alone 85.2; core source byte-identical to the landed head). Opus convention-review NOT READY (riders were not parked), one fix round, READY. RefusedWaitsForTrigger holds except one new step (refused to `link` on a link fault), which the spec must allow.

- **core/own-signal-leaves-closing** — done 2026-11-19 (bug 10, [run-life](docs/states/run-life/README.md); ADR 0104, ADR 0090). A call stopped by its own signal fires its closing signal (`beginClosing`), then aborts `ctx.signal`, so a resource that waits on `ctx.closing` lets the call end. Fix `890b720c`. Released as 0.31.7.
  Proof: ClosingFiresWhenStopped in `packages/core/tests/statechart/run-life-paths.test.ts`, red on main (`closing: false`, still pending), green 3 of 3; `scripts/ticket.sh --check-only --no-mutation` exit 0 on the rebased head; size 23,224 B within 23,232 B; core mutation 86.27 on `4ba150a8` by the lead (kills alone 85.3; core source byte-identical to the landed head). Opus convention-review READY (doc nits fixed at landing).

- **core/close-from-defer-skips-hooks** — done 2026-11-19 (bug 8, [session-life](docs/states/session-life/README.md); ADR 0104, ADR 0029 d1). The first root close always runs the capsule close hooks, also when a session's defer calls it; a later close joins the first, so its mode wins; a re-entrant call still gets an answer at once; the hooks' `next()` gets Core's real close. Fix `cdc2c742`. Released as 0.31.6.
  Proof: CloseHookRunsOnce and FirstModeWins in `packages/core/tests/statechart/session-life-paths.test.ts`, red on main, green; `closing.test.ts` had pinned the skipped hook (`calls: []`, kept by 90bb28cc, no ADR chose it) and now expects the hook; `scripts/ticket.sh --check-only --no-mutation` exit 0 on the rebased head; size 23,219 B within 23,232 B; core mutation 87.50 on `6de9ee37` by the lead, exit 0 (kills alone 84.7: 197 timeouts under the box's load; core source byte-identical to the landed head). Opus convention-review READY; one nit round (test names, one doc word).

- **core/resource-cycle-holds-close** — done 2026-11-18 (bug 7, [resource-life](docs/states/resource-life/README.md) `cycle.cfg`; ADR 0027, ADR 0011). A read of a resource still in its own sync build makes no hold (`needsHold`), so a cycle's `CircularResource` leaves no hold loop and `close()` resolves. Fix `e9242ca7`. Released as 0.31.5.
  Proof: path 3 in `packages/core/tests/statechart/resource-life-paths.test.ts`, red on main (still open after 500 ms), green; the `.txt` is gone; `scripts/ticket.sh --check-only --no-mutation` exit 0; size 23,231 B within 23,232 B; core mutation 86.57 on `f54a474b` by the lead (kills alone 85.1; core source byte-identical to the landed head). Opus convention-review READY.

- **core/resource-failed-stays** — done 2026-11-18 (bug 6, [resource-life](docs/states/resource-life/README.md); ADR 0063 d3, d6; ADR 0026 Q4). A good build after a failed sync build ends with the release or the close; each build's ends run with that build's end, and two failed builds keep their own errors. A failure wraps only its own hooks, once. The sync and the async close share one path (an async close runs sync ends in one job, same order). Fix `b9bec7b5`, fix round `2d0dfc60`. Released as 0.31.4.
  Proof: paths 1 and 2 in `packages/core/tests/statechart/resource-life-paths.test.ts`, red on main, green; a test that each failed build's hook runs once with its own failure, red on main; `scripts/ticket.sh --check-only --no-mutation` exit 0 on the rebased head; size 23,224 B within 23,232 B; core mutation 86.09 on `657d6aca` by the lead (kills alone 85.2; core source byte-identical to the landed head). Opus convention-review NOT READY (repeated failures cost O(k²): 5,000 took 3 s), one fix round, READY (20,000 failures 439 ms).

- **core/keyed-watch-after-close** — done 2026-11-18 (bug 2, [keyed-resource](docs/states/keyed-resource/README.md) cause B; ADR 0157 d5). A held keyed reader's `get()` and first `watch()` call `ensureOpen` before they build, so a read after the close throws `Disposed` and builds nothing. Fix `ff565316`. Released as 0.31.3.
  Proof: paths 3 and 4 moved to `packages/core/tests/statechart/keyed-resource-paths.test.ts`, red on main (`waiting: ["build 2"]`), green; a new `get()` test red without its guard; `scripts/ticket.sh --check-only --no-mutation` exit 0 on the branch and on it rebased onto the round-stuck fix (size 23,225 B within 23,232 B); core mutation 86.41 on `160629f2` by the lead (kills alone 85.05; core source byte-identical to the landed head). Opus convention-review NOT READY (size proof, two doc lines, a red log), one fix round, verified by the lead. No bench: no probe scenario reads a keyed resource; the review judged one `layer.closed` check per `get()` small next to the inputs `fresh()` already reads.

- **core/round-stuck-after-eq-throw** — done 2026-11-18 (bug 5, [round](docs/states/round/README.md); ADR 0152). A user `eq` that throws while a write tells its watchers ends the round, as a watcher's throw does; the round flag no longer sticks. Each cell keeps an internal guarded `tellEq` for the telling's compares (`flushOne`, `pendingNsWatchers`); `cell.eq` and the write's own compare stay bare, so a watcher that catches its write's `eq` keeps its round. Fix `0ebef947`. Released as 0.31.2.
  Proof: `tests/statechart/round-stuck.test.ts` red on main, green; `round-eq-throw.test.ts` (the reviewer's catch-then-write probe) red on the first design; `scripts/ticket.sh --check-only --no-mutation` exit 0 (the known `flight-trial` supplier 5 s timeout and one React browser test flaked under load and passed on re-run; both also pass alone; the supplier one also fails alone on main); size 23,229 B within 23,232 B; core mutation 86.07 on `4cc9853f` by the lead (kills alone 85.3; core source byte-identical to the landed head; the writer's run on `3f6fc3c3` was 87.22, kills alone 84.9). Queued bench vs main (N=61, paired sign test): design 1 (eq inside the watcher `try`) made `write` +1.1% slower (p=0.003) and was dropped; the landed design: `write` -0.8% (b is faster, p=0.0004), `writehook` and `writeunwatched` no difference we can see. Opus convention-review NOT READY (guard on every eq reordered a caught write), one fix round, READY.

- **devtools/capsule** — `@tinkered/devtools`: `devtools()` is a plain
  capsule; `snapshot()` and `moves(fn)` (ADR 0163). Landed 2026-11-18.
  Proof: gates exit 0; devtools 23 tests; size under its 2160 B cap;
  mutation 98.04 (floor 85).
  Left: its first npm publish is Duke's step (npm-first.yml).
  [Progress](docs/roadmap/devtools/PROGRESS.md).

- **release/npm-missing-red** — done 2026-11-23. `@tinkered/devtools` sat
  off npm for six releases (0.34.1 to 0.34.6): the npm job only warned.
  Now it publishes the rest, then fails and names the missing package;
  trunk-status opens the issue (ADR 0146 rule 6).
  Proof: release run of 0.34.6 shows the warning for devtools;
  `npm-tinkered-devtools-0.34.6.tgz` on the release names `@tinkered/core`
  by `^0.34.6`.

- **bun/client-drop-keeps-frames** — done 2026-11-18 (bug 4, [rpc-call](docs/states/rpc-call/README.md); ADR 0141). `drop()` in `packages/bun/src/client.ts` empties the frame buffer, so a call failed as `link, sent: false` is never sent. Fix `730d7e26`. Released as 0.31.1.
  Proof: the rpc-call path test moved to `packages/bun/tests/statechart-rpc-call.test.ts`; red without the fix (`ranB: true`), green with it; all bun tests in one `bun test` process 131 pass, 0 fail; build, `vp check` (80 warnings, as main), bun tests, exit 0; bun mutation on `eaa81256` (bun source and tests byte-identical to the landed head) 86.81 and `run.ts` 91.53, exit 0. Opus convention-review READY, one fix round (test name, one doc line); the land gate found the path test leaked its globals in one process, so `nextTick` reads `setImmediate` at each call (one extra call per frame; accepted for the path test's seam, review T2 question) and the test puts its globals back; delta review READY.

- **cli/graph** — done 2026-11-18 (ADR 0161, amended 2026-11-17: facts only). `tinker graph [root]` prints one line per operation: its exits, and what its `run` reads, writes and calls, by label; `?` where the graph could not see. `--write` writes `tinker.graph`; the `tinker check` stage `graph` gives a `tinker/graph` finding for each line that differs. `apps/site` commits its `tinker.graph`. Released as 0.31.0.
  Proof: Opus review READY after three fix rounds; cli 141 tests; gates on the landed tree (build, `vp check`, `vp run -r test`, skills, prose, site `tinker check: OK`); cli mutation lane on `d2655d42` in 4 parts, clean tree, 2702/3143 = 85.97 on kills alone; `graph.ts` 353/404 = 87.38 on kills alone on `94c2512d`.

- **cli/link-rule** — done 2026-11-18. `tinker check` rule `tinker/link`: a plain `<a href>` to an app page reloads the page, so it is a finding; a server path takes `rel="external"` (CUJ run 5: 3 of 10 writers, 13 journeys lost). Precedent: Next.js `no-html-link-for-pages`. Released as 0.31.0.
  Proof: Opus review READY on `5dea20a5`; `link.ts` 116/121 killed (95.9%) on kills alone, clean tree; `check.ts:164` (the one added line): 4 mutants timed out under box load, none survived, accepted (lead, option A).

- **cli/page-guard** — done 2026-11-16 (ADR 0160). `pageGuard()` from `@tinkered/cli/vite` refuses server code in a page build; `tinker check` has `tinker/barrel` for `src` and `cmds`; no skill teaches a feature door; `apps/site` has no barrel. Released as 0.30.1.
  Proof: cli 129 tests, site 145 tests and `tinker check: OK`; cli mutation by part on `5bcd25bc` (cli source byte-identical after the rebase): part C (the changed files and the small ones) 92.59, kills alone 71.97 (timeouts are slow `tsc` stage tests on a busy box); part A (`plain`, `closure`, `tree`) 89.82, kills alone 84.74; part B (`tools`, `main`) follows as confirmation.

- **core/session-id-exit** — done 2026-11-16 (ADR 0162; Duke 07:11 "session.id attribute, no span", 07:49 "Raise the cap by 64 B", 12:07 "Accept, land and release"). With a tap on, a span in a session carries `session.id`; `Scope.Handle.id` reads it; an operation span that ends ok carries `tinker.exit`. Landed `9a068df1`. Released as 0.30.0.
  Proof: core 1,430 tests; `scripts/ticket.sh --check-only --no-mutation` exit 0 on `9a068df1`; core mutation 86.09 on `bbeccf20` (core source and tests byte-identical to `9a068df1`); size 23,202 B within the new 23,232 B cap; `pnpm validate` fails only the 3 lanes that fail on main (fast-code engine, graph `bun`, two hands `bun`). Opus convention-review READY after one fix round. Queued bench vs main (N=61): `session`, `tagged`, `lifecycle` no difference; `op` no difference on a re-run (one run +0.8% at p=0.04, a main-vs-main control clean); tap on: `opobs` +1.2%, `opobssession` +2.0%, accepted (precedent: `opobs` +4%, 2026-09-30).

- **entry/cmd-server** — done 2026-11-16, release 0.29.2. `@tinkered/entry` holds `/cmd` and `/server`, moved from tinker-app d13daed.
  Proof: 58 tests pass on Bun; mutation 86.24 (main lane) and 87.50 (panics lane), on kills alone; reviewer NOT READY, then one fix round.
  No `exits` capsule: ADR 0159 is for apps; this package proves itself by its mutation floor.

- **core/g6-stale-plant** — done 2026-11-16. `build/private-fields.test.ts` G6 planted `"built"`, a runtime string since 0.27.0 (ADR 0157), so the guard refused it as "a string in the runtime" and G6's text never came. G6 now plants `"layer"`, as G60 and G61 do.
  Proof: `vp run core#test:dist` 1,662 passed (was 1 failed on `de83a2d9`).

- **cli/exit-gate** — done 2026-11-16 (ADR 0159; Duke 05:21 "Spans against the shape", 06:20 "Tests are a stage of the check", 06:59 the page store, 07:11 "we should release continuously"). `tinker.json` `tests` makes the tests a stage; a declared exit that no test reached is a `tinker/exit` finding; `exits` from `@tinkered/cli/test` writes a file (server) or `localStorage["tinker.exits"]` (page). Proof on the template (tinker-app branch `claude/project-thread-1la25p`, 6ab0823): the finding for `todo.remove.do` `gone`, then `tinker check: OK`; browser journeys alone reach 15 of 24 app exits. 122 cli tests. Owed on the box: the full cli mutation lane (about 3 hours). Released as 0.29.0.

- **cli/package, cli/gates, cli/check-loop, cli/skill-text, cli/skill** — done 2026-11-15 (ADR 0156; Duke 11:41 "move analyze to cli", 11:47 "agent first", 13:37 "In the skill, the tool reads it"). `@tinkered/cli`, bin `tinker`: `tinker check` runs the app's tsc and lint in stages types then rules, at most 5 findings, each with its skill's `Right:` text; `tinker skill list|load`; `@tinkered/cli/config` gates; base tsconfig. Reviews: Opus READY after one round; Fable READY after one round. Released as 0.26.0.
  Proof: cli 112 tests; `vp run -r test` green; `vp run skills` green; site `tinker check: OK` with the gates on `src/**`; mutation on f1cdef07: run stopped at 2352/2489 mutants by the 2 h job limit, 175 survived; with every untested mutant counted as survived the score is still 87.5 (floor 85).
- **core/keyed-resource** — done 2026-11-15 (ADR 0157; Duke 13:37 to 14:24). `derived` is gone: a `resource` with a `config` is keyed, follows its sources, makes a span per build, has `defer`, and an operation can read it. A build a source change set off may write a cell; a build a reader started may not (`WriteInRead`).
  Proof: Core 1,420 and React 120 tests; `tests/resource-keyed-life.test.ts` (span, defer at close, a reaction, a loop at the round limit).

- **core/keyed-set-only** — done 2026-11-16 (ADR 0158; Duke 03:14 "let's keep the set"). A keyed controller has no `update`; `set(member)` is the one way to change a member. `MissingMember` and `KeyChanged` are gone. Released as 0.28.0.
  Proof: Core 1,418, React 120, Bun 130 tests; `vp check` 0 errors; size 23,058 B (81 B less). CUJ eval run 3: 3 of 6 Sonnet runs wrote `set` where the golden had `update`.

- **skills/rpc-guard** — done 2026-11-15 (CUJ eval run 2). The `core/rpc` skill teaches a guard: `transport.hook.start`, `input.meta`, `input.refuse`, bound tags, `board.part(input)`. Released as 0.27.1.
  Proof: run 2 writer Sonnet 2 guessed the read hook's input and failed 9 of 14 journeys; `vp run skills` and `vp run prose` green.

- **analyze/keyed-prop-removed** — done 2026-11-15 (Duke 16:37 "A. Pass the member, drop the rule"). The rule `tinker/keyed-prop` is gone in 0.27.0; ADR 0155 is withdrawn; the React skill says a list passes the member.
  Proof: a 3-card browser test showed the same draws for a `memo` item with the member and an item that reads `of(key)`; analyze tests green.

- **analyze/keyed-prop** — done 2026-11-15 (ADR 0155; Duke 11:01 "B. Skill + analyze rule"). `tinker/keyed-prop`: a keyed part's list, or one member of it, passed as a JSX prop is a finding; the React skill says a list item reads its own member by key. Released as 0.25.1.
  Proof: 3 new tests; analyze 89 tests; CUJ eval rung A: template 0 findings, each of the 6 writer runs 1; Hedl 1 (tasks/views.tsx:248), tinker-app 0.

- **core/write-path** — done 2026-11-14 (Duke: "use fable to review performance ... improve that 10% slower"; Duke 04:41 kept the try, Vue and Preact style). A throwing watcher is caught at the watcher loop, not around each write; the WriteInDerived raise left the write. Released as 0.23.1.
  Proof: box, 4M writes, 32 merged profiles per side: 0.21.1 75 ns, 0.22 81 ns, now 80 ns; a build with no try 77 ns, so the try costs about 5 ns wherever it sits; `var` flags (no hole checks) made `write` slower, dropped; `write` faster than before (0.994); 3 new tests; Core 1,399; mutation 86.08 (kills only 85.33) on 788ed7d6.
- **core/slot-delivery** — done 2026-11-13 (ADR 0151, points 1-4; Duke 11:45: a list or record in one tag value stays as bound). A unit that depends on a slot tag gets what it would get from the unit in that slot: a resource built (async parks), a cell's value, an operation as a subflow; `.all` and `.optional` deliver each unit; `.controller` on a cell or op slot. `scope.resolve` and a start hook's config read the handle as bound. Released as 0.22.0.
  Proof: 17 slot tests (4 fail on the first build a6657bd1, one guards a plain value in a `.required` slot); Core 1,379, React 120, Bun 120, site 145; box bench vs 0.21.3: slot ops 3.5-6% faster, resource builds 2-3% faster, inline run 3.8% slower (accepted), opres 1.3% slower; mutation 85.75 (kills only 85.00) on 55620ddf; size core 22,834 B (cap 22,848, +320 B, Duke "can increase a little bit"). Gap: units in `.all` and `.optional` slots are not borrowed for an op run.
- **core/duplicate-address** — done 2026-11-13 (ADR 0153, Duke picked "A. Fail the start"). Two services with one address fail the start with `DuplicateAddress`, which names both units (a board gives its cell's label); `strict: false` is the old first-wins rule. Released as 0.21.3.
  Proof: a scratch test on 0.21.1 showed admin's client with the approvals rows, and the new test needs the fix; Core 1,362 tests, Bun 120, React 120, site 145; scoped mutation on the changed lines 21 of 22; size core 22,448 B, with rpc 34,289 B gzip; tinker-app, Hedl and the site have no clash.
- **core/rounds** — done 2026-11-13 (ADR 0152; ADR 0150 point 9). A write in a round waits for the round; `UpdateDepth` past depth 100; `WriteInDerived`; a derived slot may hold an operation. Released as 0.21.2.
  Proof: Core 1,360 tests, 11 of 19 new tests fail on 0.21.1; size core 22,448 / 22,528 B gzip; box bench vs 0.21.1 on e2f8d026: `write` and the standard ten no difference, `writeunwatched` +0.8%, 4M-write probe +9.3%, new frame `tellWrite` 1.3% (/home/paseo/plans/rounds/report.md, flamegraphs there); mutation on efdca167 85.84, 85.10 on kills alone, exit 0.
- **core/derived** — done 2026-11-13 (ADR 0150). `derived({ label, config, depends, factory })` in Core; `useData` reads it with no new hook. Released as 0.21.0, and 0.21.1 (tinker/plain reads a derived's depends and factory). Not built: the self-cycle check (review finding 7 of 7).
  Proof: 26 Core tests, 2 React tests; size core 22,104 / 22,528 B gzip (caps +1 KiB, Duke); mutation on the derived lines 90.86. acountee 48683cb (7 sites: 201 tests, browser smoke of /prs grouped, /approvals, /invoices, audit tab); Hedl d006070 (5 sites: `bun run check` green).
- **analyze/flow-files** — done 2026-11-12 (ADR 0148, issue #35, PR #36; Duke 15:47: "Go ahead"). In a `*.flow.ts` or `*.flow.server.ts` file, a workflow or step passes `tinker/plain`; only a flow function calls a flow function by name. Released as 0.20.1.
  Proof: `packages/analyze/tests/plain.test.ts` (3 flow tests) and `called.test.ts` (step called from a plain file is a finding; `start(nameFlow)` is not; the called test fails without the clause); analyze 85 tests; mutation 89.90, exit 0.

- **analyze/call-guard** — done 2026-11-12 (ADR 0149; Duke 15:17, on the card: "A. Build the guard"). A passing function that app code calls by name is a finding, unless it is a closure or an entry. The listener pass is gone; `cn` is an entry. Released as 0.20.0.
  Proof: `packages/analyze/tests/called.test.ts` (9 tests); analyze 81 tests; the site's `check:plain` prints no finding; analyze mutation 89.90 on e1725cd, clean tree, exit 0.

- **react/data-held-scope** — done 2026-11-12 (ADR 0144; Duke 05:04, on the card: "Yes, land A"). `useData` reads the scope from context in its first render only; each provider keys its subtree, so a new scope on `<ScopeProvider scope>` mounts the subtree again. No API change. Proof (cachegrind and Chromium, old tree against new, turn by turn; `benchd` does not run in a cloud session, so no row is a `bench/queued.sh` row): fan-out in Chromium 47.2 µs to 40.3 µs (three runs agree); 867.2k to 789.1k instructions; one update 142.3k to 135.9k. 3 new React tests, each fails without its line; React 118 tests; `vp check` green. The React mutation lane sees no mutant in browser tests, so the 3 mutants were made by hand. [Perf progress](docs/roadmap/perf/PROGRESS.md#perfpreact-gap-2026-11-12).

- **analyze/check** — done 2026-11-12 (ADR 0145). Duke: "we are able to deliver that (skill and tool for verification)"; he chose the package. `packages/analyze`: `tinker-analyze check [root]` holds the plain-function check and the page rules; each finding prints its rule id, and each broken rule its skill. The lint rules are `@tinkered/analyze/lint`. The site and the template run the package; their copies are gone. Proof seen: 66 package tests; mutation 90.54 on 1624a13 plus the shape tests (floor 85; `plain.ts` 88.27, up from 71); the site's `check:plain` prints `no findings in 79 files`; in the template a planted `useState` fails with `tinker/react-state` and its skill. Open, in ADR 0145: Hedl's gap markers, SARIF out. The command file has a `node` shebang, so a job that blocks node calls `bun --bun tinker-analyze check`.

- **skills/template-wire** — done 2026-11-12 (ADR 0143 decision 2), tinker-app b76fb65 (0.24.8). Intent is a dev dependency, `package.json#intent.skills` allows the Tinker packages, and `AGENTS.md` holds the `intent-skills` block and the check loop. Proof seen: `bunx intent list` shows 2 packages and 7 skills at 0.17.10; a planted `useState` in `src/` fails `bun run check:plain` with `tinker/react-state` and its skill.

- **skills/core-react** — done 2026-11-12 (ADR 0143). Duke: "learn from tanstack and how they are delivering the skill/ instruction to work with library". Skills ship in the package and TanStack Intent carries them: 6 skills in `packages/core/skills/core/` (entry, operation, data, capsule, rpc, testing) and 1 in `packages/react/skills/react/`; `vp run skills` (`intent validate`) is a CI step; `scripts/bump.mjs` stamps `library_version`; 8 rule ids (`tinker/<name>`). Proof: `intent validate` passes 7 files and fails a planted fence at `SKILL.md:193: TS2353`; the Core pack holds the 6 files with `types` `./dist/index.d.mts`; a scratch app with that pack lists 6 skills and loads `@tinkered/core#core/operation`; each runtime claim was run against the built 0.17.8.

- **site/sea-late-join** — done 2026-11-12. Duke: "when joining the new room will repeat the whole waves of new room, is that a bug or an desired feature?" A bug. Measured on the live site: a tab that joined 20 s after a drag started 4 old waves at once. Cause: the tide told a wave's age from the room's newest wave, not from now, and an idle room keeps its last waves. Fix: the room's waves are state with a start time. The tab asks the server's clock once (`clock.now`; Cristian's algorithm, as Firebase's `serverTimeOffset`) and lands each wave at its real age; `ocean.land` takes `age` and drops a wave past its life. Proof: 3 tests that fail on the old code; local browser check: joined 20 s late, 0 waves; joined 300 ms late, 13 waves mid-flight that end on time.

- **site/play-tabs-phone** — done 2026-11-12. Duke: "the tab bar to navigate code file makes the ui scrolling on mobile". The panes' one column was `1fr`, which cannot go under its content, so nine file tabs made the page 855 px wide on a 390 px phone. Now `minmax(0, 1fr)`: the tab row scrolls by itself (as Material's scrollable tabs). Proof: `tests/browser/play-phone.test.tsx` fails on the old styles (581, not 390) and passes now; the live page measured 390.

- **site/ocean-view** — done 2026-11-12. Duke asked if a capsule that exports its React component makes the code nicer. Tried in the real code (ADR 0125): `ocean` exports its page as `View`; `main.tsx` and `cmds/sea.tsx` render `<water.View />` from the binding and import no component. Proof: site 169 tests, `/play` compiles the starter, `/live` syncs two tabs.

- **core/run-event-is** — done 2026-11-11 (ADR 0142). A run hook asks its event which op it wraps: `event.is(op)` gives `op`, `call`, `input` and `next()` that op's types; `event.input` is the input the body gets (a raw call is parsed at the read). Asked by the site's tide capsule; Duke 16:30: "I follow ur rec". Proof: 5 Core tests at the public seam and 1 type test; `vp check`, `vp run -r test`, Core tests on the built files (1,551) and the size gate green; scoped mutation on the new lines 100 (14 of 14 killed). The full Core mutation lane was stopped by the sandbox's 1 hour limit at 55%, so it did not finish here. Size: Core with rpc 32,829 B; the cap went from 32,768 B to 33,792 B. The tide hook (`apps/site/src/sea/tide.ts`) has no cast and no raw hand-over; site: 168 tests.

- **perf/request-path** — done 2026-11-11 ([track](docs/roadmap/perf/PROGRESS.md), [learnings](research/learnings/2026-11-11-request-path.md)). No release from 0.12.0 to 0.17.7 made Core or React slower; the bench page timed a span with each mount. Changes, with no API change: React holds the scope and the namespace in one context; the rpc client sends its frame in the next task with no timer, and a call takes its abort listener off; `routes` reads a fixed path from a Map; a socket hook reads `op` before `log`; trace ids come from a table. Proof (cachegrind, Chromium, and CPU for each thread, old tree against new, turn by turn; `benchd` does not run in a cloud session, so no row is a `bench/queued.sh` row): one rpc call Bun to Bun 1,362 µs to 108 µs; `GET /api/health` 40.9 µs to 29.7 µs of server CPU; a traced request on Node 22,489 to 17,975 instructions; bench mount row 200 µs to 94 µs. Tests: a listener count on the scope's signal, a param row before a fixed row, a closed socket stops its request, and four fault cases (bytes to a missing address, to a refusing server, to a server that is down; a watch that loses its socket after a push). Core 1,302 tests, bun 117, React 115, site 148; size 32,767 of 32,768 B with rpc. Mutation: bun 84.05 on the full lane, then 85.12 (595 of 699) with the four tests and a re-run of the client files; the changed Core lines have no live mutant. Released as 0.17.8.

- **core/data-keyed** — keyed data k01, done 2026-11-11 ([track](docs/roadmap/keyed-data/PROGRESS.md)). `data({ mode: "keyed", key, parse })`, the keyed controller, `of` and `where`. Proof: 23 Core tests, scoped mutation 91.15, size cap now 21,504 B.

- **react/data-keyed-read** — keyed data k02, done 2026-11-11. `useData(tasks.where(part))` and `useData(tasks.of(key))`. Proof: 3 browser tests (one panel renders per write; 1,000 keys leave no part).

- **core/keyed-ask** — keyed data k03, done 2026-11-11. `remoteData` serves a keyed cell: a stream per part, an ask per part, the guard at each ask. Proof: 6 Core tests, 8 Bun tests (memory and WebSocket), size cap with rpc now 31,744 B.

- **core/keyed-invalidate** — keyed data k04, done 2026-11-11. `board.invalidate` on both sides; a set on a served cell signals its member; one pass, one signal per reader. Proof: 15 Core tests; scoped mutation on k03 and k04 lines 85.30.

- **core/keyed-load** — keyed data k05, done 2026-11-11. A board takes a `load` per keyed cell; the server keeps no member; a part with fewer fields is refused before the guard. Proof: the six cases of ADR 0137 as tests; guide `docs/keyed-projector.md`; size cap with rpc now 32,768 B.

- **core/keyed-guard-part** — done 2026-11-11 (a01ada1; released 0.17.4). `board.part(call)` gives a guard its typed part (ADR 0139 decision 5; patch 0002 from the issue board). Proof: a test reads `part.project` with no cast and its type check fails on a wrong type; S12 count 0; Core 1,290 tests.

- **core/clear-exits** — done 2026-11-11 (released 0.17.6). ADR 0141 (Duke 07:23): a backend's `send` and `open` end with a value; a throw is a bug (logged, failed/local, never link); memory: one server per transport, a closing server ends its watches. Proof: tests per exit; Core 1,300, bun 111, react 115; scoped mutation 85.05.

- **core/fault-from** — done 2026-11-11 (released 0.17.5). ADR 0141: each fault has `from` (server or local) and a local one `sent`; an unknown address is `missing`, not `link`. Proof: the missing-part test fails with `link`; Core 1,295, bun 111, react 115; scoped mutation 85.71; size 32,623 B with rpc. The shape (a field, or the kind alone) waits on Duke.

- **core/backend-kit** — done 2026-11-14. ADR 0140 step 1: one kit of 6 cases, repo only (`packages/core/tests/kit/backend.ts`), run on `memory` (Core) and `ws` (Bun, a real socket). Proof: 6 + 6 tests green.

- **core/keyed-refetch** — done 2026-11-14 (released 0.24.0). ADR 0139 step 4: `refetchInterval` per keyed cell. Proof: 5 Core tests, 3 fail without the clock.

- **core/keyed-window** — done 2026-11-14 (released 0.23.0). ADR 0139 step 3: `where(part, window)`; the store sorts and cuts. Proof: 11 Core tests (tests/remote-data-keyed-window.test.ts); size 23,027 B and 35,004 B under caps Duke raised.

- **core/keyed-part-state** — done 2026-11-11 (released 0.17.4). ADR 0139 step 1: `board.status(read)` gives pending, ready or fault per part; a refused or invalid part waits for `invalidate`; a link fault heals. Proof: 4 new Core tests (the wait test fails with no wait); Core 1,294 tests, bun 109, react 115; scoped mutation 85.79; size 32,526 B with rpc.

- **template/todo-keyed** — keyed data k06, done 2026-11-11. tinker-app 0.24.0 (e5049cf) on Core 0.17.1: the todo list is a keyed cell; each row reads `of({ id })` and rides the list's stream. Proof: 1,000 todos, the list is 85,009 B on the wire, one toggle 352 B; a browser test shows a toggle draws one row; `bun run check` exits 0.

- **core/start-sees-stop** — ADR 0134: after a stop, a start hook's `next()` rejects, so `serve` never listens; a stop signal during start ends the start.
  Owner: thread lead (Hedl thread's finding, 2026-11-10 05:27; test N2c). Duke accepted 2026-11-10 08:42; released in 0.16.2.
  Proof: gate 132 (Core 1214, dist 1458, bun 101, size 19,350 B); scoped mutation 90.65 on the changed lines; review READY; 4 Core tests and 1 `@tinkered/bun` run test fail on main.

- **core/own-signal-cancel** — ADR 0133, released as 0.16.1. A call stopped by its own `signal` is cancelled for its caller, not a panic; rpc and keyed `remoteData` make no `AbortSignal.any` over a long-lived signal.
  Owner: thread lead (Duke "agree", 2026-11-10 04:25).
  Proof: on befce4f, Core 1,208 tests and 1,452 on the built files pass; the three new tests fail on 78ce3fa; `bench/heap-stop.mjs` exits 0 on Node 22 (7, 6, 5 B; 0.16.0: 4,011, 183, 3,846 B and a failed close). Mutation on the changed lines only: the rule's lines all killed. Full Core lane after the push, on 18b9f5c (with ADR 0134): 85.25 (4,734 killed and 40 timeouts of 5,607; 728 survived, 98 not covered), floor 85. The margin is 0.25: `remote-data.ts` is at 71.46.

- **bun/mutation-bun-runner** — `@tinkered/bun` mutation runs its tests in `bun test`, with per-test coverage (`@hughescr/stryker-bun-runner`). A `bunfig.toml` preload maps the `vite-plus/test` imports to `bun:test`. `run.ts` runs only in spawned hosts, so it has its own lane: the command runner, `bun test --bail tests/run.test.ts`.
  Owner: thread lead (Duke picked "Go straight to bun runner", 2026-11-10 03:05).
  Proof: on 78ce3fa plus this change, lane 1 85.76 (568 killed and 4 timeouts of 667, 10 min 34 s), lane 2 91.53 (54 of 59, 8 min 6 s); package 86.23. Before (command runner): ws.ts alone took 729 s with bail; per-test took 301 s, same score.

- **bun/mutation-85** — `@tinkered/bun` (was `@tinker/ws`, 64.15) holds `serve`, `ws.server`, `ws.client`, `bunSql` and `bunSqlite`. Label, close-path, host, exit-code and driver tests.
  Owner: thread lead.
  Proof: stryker 86.54 on 6519e3d, exit 0 (508 killed, 77 timed out, 91 survived). On kills alone: 75.1. Each timeout drops a send or a reply, so the suite hangs past Stryker's limit. Next: a fail-fast test run, so a hang counts as a kill.

- **core/slot-check** — The V8 slot lane reads the shared chunk again, and hot names fit one-byte slots.
  Owner: thread lead (Duke's "Yes" 2026-11-09 13:09).
  Proof: the fixed lane fails on main (`resolveHeld` slot 256) and passes here (last hot slot 253, headroom 2); gate 131 (Core 1078, dist 1322, size 19,094 B, mutation 86.26); review READY. Notes: `docs/roadmap/perf/PROGRESS.md`.

- **core/rpc** — ADR 0130: rpc, remoteData and `transport` in Core's main export; memory in `@tinkered/core/testing`; `@tinkered/bun` package (`serve`, `ws.server`, `bunSql`, `bunSqlite`; `ws.client` at `@tinkered/bun/client`); release 0.15.0.
  Owner: thread lead (Duke's go 2026-11-09 08:56).
  Proof: Core 1152 tests, dist 1396, size 19,246 B without rpc (an app with no rpc: 18,716 B gzip, esbuild and Bun); ws 28 tests on Bun; tinker-app 181 and Hedl 1472 tests on the local build. Core mutation 85.27 on be3f62c. Found and fixed: the field rename changed wire key `side`; `bytes()` failed inside `z.object`.

- **core/unit-tags** — ADR 0129 S3. `operation`, `resource`, `data` take `tags`; the handle keeps them; non-secret tags go on the span; an inline op has `tags` undefined (it has no identity).
  Owner: thread lead (Duke's go 2026-11-09 08:56).
  Proof: `scripts/ticket.sh --check-only 130` green: Core 1078, size 19,094 B, mutation 86.26; `tests/unit-tags.test.ts` (5).

- **core/handle-shapes** — Handles are classes, not `Object.create` over a fresh handle: the starting face, hooked sessions, and the extended root.
  Owner: thread lead (Duke's pick 2026-11-09 07:19: "Also fix root start first").
  Proof: gate 129 green (Core 1073, React 112, size 19,065 B, mutation 86.21); review READY after 2 rounds; cachegrind per call vs 0.12: hooked session -56%, session on face -51%, root start -32%. Notes: `research/learnings/2026-11-09-handle-shapes.md`.

- **core/starting-typestate** — ADR 0128: `createScope({ capsules })` returns `Scope.Starting` (every call a promise); `ready` gives the sync handle; React's provider waits on it.
  Owner: thread lead (Duke's go 2026-11-08 16:42).
  Proof: Core 1069, React 110, flight-trial 148, playground 69; 13 unawaited test calls found by the lint and fixed.

- **core/start-gate-test-capsule** — ADR 0127: an outside call waits for start; `await using`; `testCapsule` in `@tinkered/core/testing`.
  Owner: thread lead (Duke's go 2026-11-08 14:19).
  Proof: `scripts/ticket.sh --check-only 127` exit 0: Core 1067, dist 1311, size 18,873 B (cap 20,480), mutation 86.17 (floor 85). Review: NOT READY, one fix round, READY.

- **core/edge-at-scope** — `cell.atScope.controller` and `cell.atNamespace.controller` place a write at the root (ADR 0126); `tinker/cell-write` flags both on another capsule's raw cell.
  Proof: `scripts/ticket.sh --check-only --no-mutation` exit 0 (Core 1054, dist 1298, React 108, blueprint 119, flight-trial 148; core gzip 18.36 kB); `tests/edge-placement.test.ts` P1-P6; lint test fails on the old rule.
  Mutation on changed lines: 95.45% (21/22; the survivor `placed("")` acts as `"namespace"`, equivalent). Opus review: READY; nits kept (edge shape; a fresh atScope controller per run, a cold path); added P6 (a kept controller past its call).

- **core/foreign-export** — a capsule exports a foreign value as is (ADR 0125); `Render` goes.
  Proof: `scripts/ticket.sh --check-only` exit 0 (Core 1048, dist 1292, React 108, size 18,417 B of 20,480); Bun: Core 1048, React 108.
  Mutation on changed lines: 100% (7/7). Opus review: one fix round (edges refused as foreign).

- **react/render** — `Render` draws a renderable resource (ADR 0124). Replaced by `core/foreign-export` before release.
  Proof: vp check 0; React 113/113 on Node and on Bun; Core 1043/1043; build 0.
  Opus review: one fix round (identity test re-renders Render; no size number).
  Mutation: the React runner sees no mutant in browser tests (open React mutation card).

- **repo/start-sunset** — Start leaves main (ADR 0122): `packages/start`, `apps/start-min`, `apps/start-scaffold`, the `tinker` CLI, the registry, their tracks, benches, and the writer trial's Flight suite; the code is in tag `start-archive`; old `start-v*` releases stay.
  Checks that used a Start app now use a kept one: `vp run lazy` reads the examples and React; F13 builds the playground.
  The same branch, `sunset-start`, also holds:
  - release: Core and React only, tag `vX.Y.Z`, version from `packages/core/package.json`, notes from root `CHANGELOG.md`; first `v0.10.1` (`scripts/release.mjs`, `release-check.mjs`, `proof-github-release.mjs`, `bump.mjs`, `release.yml`);
  - Bun first: `bun >=1.4` in Core and React `engines`, Bun-first install lines, CI job `bun` (Core and React tests on Bun 1.4, then a dist smoke); CI job `gates` stays on Node 22.
    Owner: W1 and W2 writers; the lead lands it.
    Proof: `/home/paseo/plans/tinkered-sunset/gates.sh` at the branch head, every lane exit 0: `/home/paseo/plans/tinkered-sunset/w1/fix/gates/gates.exit` (it names the HEAD it ran on).

- **start/join-index** (Start 1) — items join the app by role file names under `src/items/<NN-item>/`; prepare reads only file names and writes `.tinker/app.ts` and `.tinker/app.server.ts`; lists run in numeric folder order, then the user's seam; the user's single names win; two item owners fail prepare and doctor once (ADR 0116). Also fixes the `scripts/ticket.sh` Start size gate: Start has no size task. Helper folders such as `2fa` stay out of item order; a seam with no list no longer fails tsc. Gates green; Start mutation above the 75 floor. Proof: [docs/roadmap/start-base/PROGRESS.md](https://github.com/lagz0ne/tinkered/blob/start-archive/docs/roadmap/start-base/PROGRESS.md#startjoin-index).

- **core/size-guard-cast-iterable** (Core 55) — for-of targets over a cast iterable now flag in both loop forms (12 plants red on main, green on head); typed controls clean; 244 guard tests, budget 1023/1024 kept; gates green, dist byte-identical, A/B no difference we can see. Proof: [docs/roadmap/core-v1/PROGRESS.md](docs/roadmap/core-v1/PROGRESS.md#coresize-guard-cast-iterable).

- **jev/recalibrate-after-key** — one test call (no 402), then `calibrate.mjs --judge` for the 4 judges with labels since the last calibrate (d17c1559): 648 calls. Every run exited 0; `calibration.json` committed (81b6e4a9). All 4 stay provisional (too few true cases):
  - `stateOutsideCell`: true 3, false 414, sep 33%, ordered 97%.
  - `awaitsSyncWork`: true 4, false 56, sep 20%, ordered 81%.
  - `waitsOnSideWork`: true 1, false 61, sep 15%, ordered 98%.
  - `shapeGrowsPerCall`: true 1, false 108, sep -4%, ordered 36%.
    Verify: calibrate exits 0; `calibration.json` committed.

- **core/size-guard-directive-skip-lines** (Core 54) — directive hides the first non-blank, non-// line below it across LF/CRLF/CR/U+2028/U+2029 (t54); 5 plants red on c09a6393, green on the landed head; dist byte-identical; ab: no difference we can see. Proof: [docs/roadmap/core-v1/PROGRESS.md](docs/roadmap/core-v1/PROGRESS.md#coresize-guard-directive-skip-lines).
  Verify: the blank-line and comment-line plants fail the build; a directive followed by code keeps today's verdict.

- **core/size-guard-forof-gaps** (Core 53) — a for-of assignment target is checked like the const form, and a name bound through it is a cast for later reads. 14 plants red on main; 186 guard tests green. Budget unchanged (1023 clean, 1024 flags, both trees). Build A/B (`benchctl ab`, 10 rounds): no difference we can see. Dist byte-identical; `private-fields.json` unchanged (55). Jev label (`stateOutsideCell` ← `forOfTarget`) calibrated in jev/recalibrate-after-key. Proof: [docs/roadmap/core-v1/PROGRESS.md](docs/roadmap/core-v1/PROGRESS.md#coresize-guard-forof-gaps).
  Verify: a plant for the assignment form fails the build; the const form still flags.

- **core/size-guard-settle-memo** (Core 52) — settle each type once per walk: one promised-values memo and one finished-reach memo per for-of. Whole probe (`benchctl run`): 100 thenables 8294 → 1222 ms; 300 thenables 109768 → 1665 ms. G110 (300, guard step under 2 s) red on main, green on head. Budget unchanged (1023 clean, 1024 flags). Build A/B (`benchctl ab`, 10 rounds): no difference we can see. Dist byte-identical; `private-fields.json` unchanged (55). Jev label (`stateOutsideCell` ← `expandOnce`) calibrated in jev/recalibrate-after-key. Proof: [docs/roadmap/core-v1/PROGRESS.md](docs/roadmap/core-v1/PROGRESS.md#coresize-guard-settle-memo).
  Verify: a 300-thenable union finishes under 2 s; dist and private-fields.json unchanged.

- **scaffold/registry-after-rule-14** — registry:build rerun after the rule 14 blank-line change; the registry index matches source again and pnpm validate passes all 21 lanes.
  Note: a change merged on GitHub skips the local pre-commit registry hook, so the registry lane in `pnpm validate` is the guard there.

- **core/size-guard-iterable-fallbacks** (Core 51) — array fast path only for real arrays and tuples with lib iterators; the guard reads iterator overrides, the async-to-sync fallback and a local `Promise` class. 11 plants red on main, 166 guard tests green. Build A/B (`benchctl ab`, 10 rounds): no difference we can see. Dist byte-identical. Proof: [docs/roadmap/core-v1/PROGRESS.md](docs/roadmap/core-v1/PROGRESS.md#coresize-guard-iterable-fallbacks).
  Verify: each probe flags.

- **style/import-paths** — ADR 0112: `@/` paths, no `../`, sorted imports; one internal scaffold backend barrel. Merged in #5.
  Verify: `vp check` green; build, tests and scaffold registry lanes green.

- **style/body-steps** — ADR 0111: a body reads as steps; rule 14, `tinker/body-steps`, `curly`. Merged in #4.
  Verify: `vp check` green; each changed file kept its AST; tests green.

- **scaffold/registry-hook-test-trim** — `test:registry-hook` trimmed to the staged checks: case f, the 10/96 pin, old-commit matching and `REGISTRY_HOOK_*` gone; hooks folder made inside the `try`. 13/13 on HEAD; `d333d23f`'s hook fails the format race and delete-only cases. 59 s → 33 s (wall clock, one run). Proof: [PROGRESS](https://github.com/lagz0ne/tinkered/blob/start-archive/docs/roadmap/start-scaffold/PROGRESS.md#scaffoldregistry-hook-test-trim).
  Verify: `test:registry-hook` still fails on `d333d23f`'s two gaps, passes on HEAD, runs faster.

- **core/size-guard-overload-intersection** — the guard joins every iterator overload a zero-argument call can use, every `next()` result, and every `then` and callback overload. The settle budget adds `any` on overflow, and a test pins it. 11 new plants fail on main; all guard tests pass. 15 known false flags, all safe-side. Dist files identical. Build A/B: no difference we can see. Proof: [docs/roadmap/core-v1/PROGRESS.md](docs/roadmap/core-v1/PROGRESS.md#coresize-guard-overload-intersection).
  Verify: the guard never says clean where `for (const …)` gives `any` on the overload probes: S1, void param, tuple rest, async subtype, overloaded callback, `then` overloads, budget overflow. It may flag more. Array-index and async-to-sync fallback reads belong to core/size-guard-iterable-fallbacks.

- **scaffold/registry-hook** — pre-commit checks the staged registry after formatting. Stale staged index (also format race and delete-only input): exit 1 with the repair line. No input touched: skip. `test:registry-hook` 14/14 (landing gate for hook changes). Proof: [docs/roadmap/start-scaffold/PROGRESS.md](https://github.com/lagz0ne/tinkered/blob/start-archive/docs/roadmap/start-scaffold/PROGRESS.md#scaffoldregistry-hook).
  Verify: a commit with a stale staged index fails the hook; a commit that touches no registry input skips it.

- **core/held-resolve-ns-test** (Core 50) — a test pins `resolve(cell, { ns })` in a session hook window. Verify: the test fails with `const chain = layer.ns;` at index.ts:4627 ([4,4,4] vs [3,4,4]). Mutation 86.8%. [Proof](docs/roadmap/core-v1/PROGRESS.md#coreheld-resolve-ns-test).

- **core/closed-read-stale** — a closed layer reads the cells at and above it, never a memo; hook-window `resolve` too. 4 tests fail on `eff48797`; each half of the fix pinned. Mutation 86.8% (kills alone). Timing N=61: no row B slower (taggedres p 0.02). Size 16006 → 16030 B. Slots 338. Jev preflight 402. [Proof](docs/roadmap/core-v1/PROGRESS.md#coreclosed-read-stale).

- **scaffold/registry-drift** — regenerated `registry.json` and `starter.json`, fixing 6 stale copies (`SKILL.md` and `README.md` from `2750f383`, 4 tests from `a450ea18`). `pnpm validate` now runs `test:registry` as lane 21. Proof: [docs/roadmap/start-scaffold/PROGRESS.md](https://github.com/lagz0ne/tinkered/blob/start-archive/docs/roadmap/start-scaffold/PROGRESS.md).

- **core/size-guard-forof-cost** — `checkForOf` skips the walk unless the target is an object or array literal; `settled` walks one layer at a time, each type id once. Landed 2026-10-11. Haiku writer; Opus review NOT READY once (1 s deadline, PROGRESS overclaim), READY after. 120 guard tests; G90–G91 time out on `6251a860` (main about 22 s); G91 pins the dedupe; the skip changes no answer (parity G72–G91 in both forms). Dist byte-identical; 55 names. Mutation skipped (src unchanged). Jev preflight 402. [Proof](docs/roadmap/core-v1/PROGRESS.md#coresize-guard-forof-cost).

- **docs/vertical** — round 2 landed 2026-10-11 (this commit). core-v1 PROGRESS order tables are lists (24 rows, every cell kept). 3 long start-scaffold fences broken; TS tokens unchanged; the URL is the same argument. `--wide` 0 of 229 files (was 3); `vp run prose` 0 hits. Reviewer READY.

- **docs/closed-read-contract** — landed 2026-10-11 (this commit). README :490, :492, :955 and ADR 0069: after close a held controller no longer reads its own write; it reads the initial value or an ancestor's, which can be out of date (probe; card core/closed-read-stale). Reviewer NOT READY once (the ancestor rule was false), READY after the fix round.

- **core/size-guard-iterable-edges** — the guard reads every iterator, `next()` overload and promise layer; a nested target reads each possible source type, deduped by type id. Landed 2026-10-11. Haiku first pass NOT READY (logic bugs); Sol took over; NOT READY once more (type list grew without limit), READY after the dedupe. 118 guard tests; G78–G85, G87 fail on `807c388b`; G85–G87 fail on the Haiku head (G86 is a regression test); G88–G89 time out without the dedupe. Dist byte-identical; 55 names. Mutation skipped (src unchanged). Jev preflight 402. Open: `core/size-guard-overload-intersection`, `core/size-guard-forof-cost`. [Proof](docs/roadmap/core-v1/PROGRESS.md#coresize-guard-iterable-edges).

- **core/held-controller-pins-value** — a held data controller keeps its last write alive after close, on every close path; its reads still return the initial value. Documented in the README and ADR 0069. Landed 2026-10-11. Reviewer: NOT READY (test missed the slow close; path reasons; README/ADR), READY after one fix round. Pinned by `held-controller-retention.test.ts`: fast, watcher, slow, swept-session and hooked-session closes, plus a no-held control. A fast-close walk freed it but made `lifecycle` B slower (+8.8%, 53/61, N=61 vs `807c388b`), so it was not built. No src change; mutation 86.2% on kills alone. Jev promises 402. [Proof](docs/roadmap/core-v1/PROGRESS.md#coreheld-controller-pins-value).

- **perf/s4-probe-depth** — s4_warm_ctl now uses its read (never-equal sentinel); the old body skipped the lastController load (V8 opt code). Landed 2026-10-11. Reviewer: READY. Main 1.4 ns vs empty loop 0.1. Memo base 16ed271b 12.2 → 1.4 ns, 61/61, sign p 8.7e-19. Gates exit 0; mutation not run (src unchanged); Jev preflight 402. [Proof](docs/roadmap/perf/PROGRESS.md#s4-probe-depth-2026-10-11).

- **core/size-guard-iterable-assign** — a for-of assignment over a non-array iterable now reads its element through the iterator; `for await` awaits promise elements. Landed 2026-10-11. Reviewer: READY first pass. 105 guard tests; G72–G77 fail on `85f7f55d`. Dist byte-identical; 55 names. Mutation skipped (src unchanged). Jev preflight 402. Open: `core/size-guard-iterable-edges`. [Proof](docs/roadmap/core-v1/PROGRESS.md#coresize-guard-iterable-assign).

- **core/fastclose-free-data** — a fast close frees its store; a held controller reads the initial value, as the slow close does. Landed 2026-10-11. Reviewer: READY. GC probe: parent close without child hook ALIVE → freed. 4 tests fail on `19921aba`. No row B slower (N=61; closest `inline` p 0.0135). Core 16006 B after rebase. Core mutation 85.85% on kills alone. [Proof](docs/roadmap/core-v1/PROGRESS.md#corefastclose-free-data).

- **core/private-fields-regen** — write mode rewrote the list: 48 → 55 names (7 added, none removed). Core 16026 → 15988 B gzip. Proof: new dist test fails on main, passes on head; test:dist 978; React 98; validate 20/20; vp check 0 errors, 27 warnings. src unchanged, so no mutation run. Jev tests/promises not run (key budget). [Proof](docs/roadmap/core-v1/PROGRESS.md#coreprivate-fields-regen).

- **core/size-guard-real-types** — the outside-read rule asks the TypeScript 7 checker if a read is `any` (the typescript-eslint no-unsafe-member-access method). Landed 2026-10-11. Haiku first pass NOT READY (lost nested destructuring assignments); Sol took over; READY after one fix round (spread target R7). 94 guard tests; G52–G71 fail on main, R1–R7 fail on the Haiku head. Dist byte-identical. Build 4.4 s → 6.2 s. Core mutation 85.79% (src unchanged). Open: `core/size-guard-iterable-assign`. [Proof](docs/roadmap/core-v1/PROGRESS.md#coresize-guard-real-types).

- **perf/warm-ctl-trade** — no source change: the controller memo from perf/handle-verbs-ctl (`e1476f06`, landed in `63e48732`) won back the loss. benchd N=61 vs `b451fbb1`: `warm` 16.8 → 9.2 ns (61/61), `s4_warm_ctl` 10.3 → 0.7 (61/61); all 16 rows B faster (p < 0.01), tagged-close wins kept (`tagged` 2591.6 → 193.2, `session` −75%). Core mutation 86.57; validate 20/20; size 16026 B. [Proof](docs/roadmap/perf/PROGRESS.md#warm-ctl-trade-2026-10-11).

- **perf/handle-verbs-ctl** — a repeat controller read on the same handle hits a memo.
  Landed 2026-10-11. Haiku two rounds (second NOT READY); Sol took over. Reviewer: READY.
  `s4_warm_ctl` 10.70 → 0.70 ns vs `0ca40d05`. `session` and `lifecycle` B faster; no row B slower.
  Core 16026 B. Core mutation 86.13% on kills alone. Follow-up: `core/fastclose-free-data`.
  [Proof](docs/roadmap/perf/PROGRESS.md#handle-verbs-ctl-sol-takeover-2026-10-11).

- **core/size-guard-bypasses** — the size guard closes the bypasses the reviewer confirmed.
  Landed 2026-10-11. Haiku first pass NOT READY; Sol took over, with one fix round.
  61 guard tests; G45–G51 fail on `d52feb99`. Dist byte-identical.
  Core mutation 85.96% on kills alone. Open gaps: `core/size-guard-real-types`.
  [Proof](docs/roadmap/core-v1/PROGRESS.md#coresize-guard-bypasses--sol-takeover).

- **core/size-build-guard** — the size guard closes the 4 gaps the second review found.
  Landed 2026-10-10. Reviewer: READY. Haiku first pass NOT READY; Sol took over.
  23 guard tests; 13 new ones fail on `4edd71c7`. Dist byte-identical.
  Core mutation 85.94% on kills alone. Open bypasses: `core/size-guard-bypasses`.
  [Proof](docs/roadmap/core-v1/PROGRESS.md#coresize-build-guard--sol-takeover).

- **start/mutation-floor** — Start mutation is above the 75 floor; 12 tests pin the sync wheel's survivors.
  Landed 2026-10-10. Reviewer: READY. Full Start lane 4094/4801 = 85.27% kills alone.
  The ~73% figure ran with `build-output.test.mjs` left out; main was already at 85% or more.
  [Proof](https://github.com/lagz0ne/tinkered/blob/start-archive/docs/roadmap/start-base/PROGRESS.md#startmutation-floor).

- **tools/ticket-pkg-name** — `ticket.sh` now fails on an unknown package name
  (`vp run --fail-if-no-match -F <pkg>`) and on a non-number NN.
  `f85bfb60`, landed 2026-10-10. Reviewer: READY. Proof: `scripts/ticket.test.mjs`.

- **tools/ticket-mutation-exit** — `ticket.sh` now runs only `<pkg>#mutate` and stops on failure.
  `addf88e5`, landed 2026-10-10. Reviewer: READY. Proof: `scripts/ticket.test.mjs`.

- **core/preset-whole-node** — a preset replaces the whole node; Core builds none of its deps (ADR 0109).
  Landed 2026-10-10. Reviewer: READY. Five preset tests fail on the old Core and pass now.
  Core mutation 86.3% on kills alone; `runOnce`, `runHookBody`, and slot ceilings unchanged.
  Timing: 61 pairs, `inline`/`run`/`tagged`/`hooked` b is faster, no row slower.
  [Proof](docs/roadmap/core-v1/PROGRESS.md#corepreset-whole-node--sol-takeover).

- **start/sync-400** — the sync endpoint answers 400 only for `openSync`'s own input failure.
  Landed 2026-10-10. Proof: a dep's parse failure fails the reply, not a 400; gates green.
  [Proof](https://github.com/lagz0ne/tinkered/blob/start-archive/docs/roadmap/start-base/PROGRESS.md#startsync-400).

- **start/mutation-lane-fix** — the Start mutation lane runs again with no `--testFiles` filter.
  `2ac7a388`, landed 2026-10-10. Reviewer: READY. The split rule finds the body chunk by its own full path.
  Mutation: `lib/build-output.mjs` 81.48%; changed lines 5 of 5 killed. Nit: `join()` path, no Windows match.
  [Proof](https://github.com/lagz0ne/tinkered/blob/start-archive/docs/roadmap/start-base/PROGRESS.md#startmutation-lane-fix).

- **start/sync-push-revocations** — sign-out reaches open streams as a notice (ADR 0110).
  `84cd02ea`..`2d00fcb8`, landed 2026-10-10. Review round 2: one fix (registry ships the drop_session_wake migration).
  A save makes no account read (fails on main); sync1k 379.3 → 15.5 ms per save, b is faster.
  Start mutation 72.6% on a filtered lane; changed lines 93.9%. Full lane 85.27%: see start/mutation-floor.
  [Proof](https://github.com/lagz0ne/tinkered/blob/start-archive/docs/roadmap/start-base/PROGRESS.md#startsync-push-revocations).

- **scaffold/checker-reflect-bind** — the lazy-modules checker catches `Reflect.apply` and bound `scope.run` names.
  `c2423e12`, landed 2026-10-10. Reviewer: READY.
  Bind tracking only matters when strict mode is off; `Reflect.apply` is the real new catch.

- **scaffold/stored-data-error** — a corrupt stored event raises `StoredDataInvalid`, not `BadInput`.
  `0f75d8b8`..`23933f7b`. The checker also catches `scope.run.apply` with an inline unit.
  Proof: both new tests fail on main; the `apply` plant passes main's checker and fails the new one.
  Gates exit 0; `pnpm validate` 19 lanes PASS. No package code changed: no mutation lane.

- **board/review-truth** — the Review lane held ten cards already landed on main; checked 2026-10-10.
  `core/rules-batch-A`: `96bd2c72`..`21ff6d17`; N=61 no difference, mutation 85.06 ([proof](docs/roadmap/perf/PROGRESS.md#core-rules-batch-a-2026-10-08)).
  `start/server-lane`: `7bf2e80d`..`0f4152f5`; mutation 84.48 ([proof](docs/roadmap/perf/PROGRESS.md#start-server-lane--2026-10-08)).
  `start/telemetry-lane`: `d6f8a263`..`0ff097b2`; b is faster, mutation 83.53 ([proof](docs/roadmap/perf/PROGRESS.md#starttelemetry-lane)).
  `scaffold/app-rules`: `f360f870`; 3 tests fail on main ([proof](docs/roadmap/perf/PROGRESS.md#scaffoldapp-rules-2026-10-08)).
  `react/rules-lane`: `c75e9f28`..`418c4329`; b is faster, mutation 85.51 ([proof](docs/roadmap/perf/PROGRESS.md#reactrules-lane)).
  `start/sync-lane`: `e64843da`..`9c4ac4d8`; mutation 84.15 ([proof](docs/roadmap/perf/PROGRESS.md#start-sync-lane-shared-frames)).
  `core/handle-proto`: `610925dd`..`557e9482`; ticket gate 0, mutation 85.07 ([proof](docs/roadmap/perf/PROGRESS.md#corehandle-proto)).
  `start/rules-batch-1`: `3e961174`..`20674426`; Start mutation 85.36 ([proof](docs/roadmap/perf/PROGRESS.md#start-batch-1)).
  `react/rules-batch-1`: `dce9029e`..`d30fd4ee`; React mutation 85.64 ([proof](docs/roadmap/perf/PROGRESS.md#react-rules-batch-1)).
  `core/testing-entry`: `5b6bc0f3`; 56 release checks, mutation 85.62; handle-proto's ticket gate ran on top ([proof](docs/roadmap/core-v1/PROGRESS.md#coretesting-entry)).
  Their full cards are below: perf/rules-lanes, core/handle-proto, perf/rules-batch-1.

- **perf/rules-lanes** — every case-study ticket ran; closed 2026-10-09 ([plan](docs/roadmap/perf/CASE-STUDY.md)).
  Core B (`9c826567`): kept hook-run-lean 190.1 -> 182.9 ns; dropped borrow-lazy, brand-kind (slower); mutation 85.06.
  Core C (`5d8925aa`): kept dep-ctl-memo 81.6 -> 63.8 ns, write-hook split 62.8 -> 61.9 ns.
  Core C dropped shared Set callbacks and write-skip-unwatched (slower); mutation 85.19.
  Core D: deps-plan, tagged-frame-shape, track-async-stack all dropped (slower in N=61); mutation 85.22.
  Core D also broke the promise limit, promise identity, and a bytecode limit (track-async-stack); no code change kept.
  The five lanes and Core A landed earlier (see below). Push revocations stay a Ready card.
  [Proof](docs/roadmap/perf/PROGRESS.md#core-rules-batch-d-2026-10-09).

- **bench/probe-core** — probes keep the CPU the queue gives them; landed 2026-10-09 as `feb5e5f8`.
  No `CORE`: `ab.sh` uses the job's one CPU, or the last CPU of a longer list; an explicit `CORE` wins.
  `queued.sh` passes `CORE` only when the caller set it.
  `bash bench/affinity.test.sh` exit 0 on CPUs `0-2,4-6`; exit 1 with main's `ab.sh`.
  Gates exit 0: build, check, prose, tests (1,793 passed, 1 skipped). No mutation or timing run.
  [Proof](docs/roadmap/bench/PROGRESS.md#benchprobe-core).

- **start/build-chunk-cycle** — keep body deps in the forced server chunk; landed 2026-10-09 as `a9c8deb6`.
  `includeDependenciesRecursively: true`: the body and Start chunks no longer import each other.
  `vp run @tinker-start-scaffold#check` exits 0 on main again; the new test fails on the old setting.
  Owned chunks stay at most 255 slots; `pnpm validate` exit 0, but it does not check Start chunks.
  [Proof](https://github.com/lagz0ne/tinkered/blob/start-archive/docs/roadmap/start-base/PROGRESS.md#startbuild-chunk-cycle).

- **scaffold/proof-app-imports** — drop unused imports in the proof copy; landed 2026-10-09 as `e84ee76c`.
  Main's three `TS6133` errors are gone; the full app check exits 0 with `start/build-chunk-cycle`.
  [Proof](https://github.com/lagz0ne/tinkered/blob/start-archive/docs/roadmap/start-scaffold/PROGRESS.md#scaffoldproof-app-imports).

- **scaffold/lazy-modules** — the scaffold follows ADR 0107; landed 2026-10-09.
  Units drop every `import()`; 8 backend lazy modules and 1 frontend; Drizzle helpers from `drizzleOrm`.
  `vp run lazy` proves 125 plants, then checks the base and the app; stored rows use `safeParse` and managed errors.
  Reviewer READY at `93fc5e90` (Opus `b1891d6c`); no app mutation lane.
  [Proof](https://github.com/lagz0ne/tinkered/blob/start-archive/docs/roadmap/start-scaffold/PROGRESS.md#scaffoldlazy-modules).

- **start/lazy-modules** — the base and the checker for ADR 0107; landed 2026-10-09.
  `scripts/check-lazy-modules.mjs` checks rules 7–10; `--prove` 90 cases; `vp run lazy` covers `packages/start/src`.
  The base takes Drizzle and TanStack from lazy modules; `drizzleOrm` is public; the sync endpoint passes `rawInput`.
  Reviewer READY at `cbbd2834` (Opus `8b68d523`); start mutation 83.42% at `c8d51075` (floor 75).
  [Proof](https://github.com/lagz0ne/tinkered/blob/start-archive/docs/roadmap/start-base/PROGRESS.md#startlazy-modules).

- **perf/rules-lanes, five lanes and Core batch A** — landed 2026-10-08/09.
  Scaffold: sign-up, reset, and profile save answer before mail sends (3 tests fail on main).
  Server: Start promises per page 73.6 -> 34.0; static hits read no file (b is faster); page no difference; mutation 84.48.
  React: useRun 9 -> 3 and useResource 6 -> 3 hook slots; about 1,190 -> 107 B per render; render bench b is faster (about -20%); mutation 85.51.
  Sync: one frame encode per cursor; tab frames plain (5 -> 3 promises); one shared clock (heap per stream 15.9 -> 11.7 KB); mutation 84.15.
  Telemetry: encode once (b is faster, -42.8%); full batches sent at once; mutation 83.53.
  Core A: hook fields set at birth, slot order (wide reads 19 -> 5); V9 and run-budget dropped (slower); N=61 all no difference; mutation 85.06.

- **core/handle-proto** — scope handles share their verbs from one class (ADR 0108: a handle is passed, not copied).
  Heap gate 2,924 -> 2,123 B per request; N=61: session and lifecycle b is faster, op and run no difference.
  Core 15,724 -> 15,805 B gzip; mutation 85.07 on kills alone (valid mutants); 3 of 4 new tests fail on main.

- **perf/rules-batch-1** — the case study's six smallest tickets ([plan](docs/roadmap/perf/CASE-STUDY.md)).
  `react/run-callback-errors` (bug): callback errors are reported; runAsync keeps the operation's value. Tests fail on main.
  `react/run-sync-first` (bug): a sync click renders once (2 -> 1 renders and commits). Test fails on main.
  `react/data-zero-alloc`: raw render 89.5 -> 0.3 B, board write 8,222.8 -> 0.3 B; 2 -> 0 varying-shape sites; ab: no difference we can see. React mutation 85.64.
  `scaffold/auth-scope`: one better-auth per process. `start/abort-reasons`: 17 shared reasons, page aborts 1 -> 0.
  `start/compress-stream`: compressed HTML streams early; first byte: b is faster. Start mutation 85.36.

- **playground/storm-layers** — the storm draws only the walls that face the viewer, and the arrow lives in the flat top.
  Compositor layers 873 -> 585 (arrow layers 144 -> 0); DOM nodes 1,241 -> 1,097; wall pixels unchanged at 4 angles.
  Median blocking time 2,199 -> 1,032 ms over a 10 s storm at load under 4; more board updates fit in the same time. No fps or memory claim (buffer estimate 20.9 -> 26.4 MiB).

- **repo/fast-code-rules** and **jev/fast-code-judges** — the fast-code rules are house style ([docs/fast-code.md](docs/fast-code.md)).
  Ratchets in `pnpm validate`: Core slots 341, hot bytecode sizes, OperationCtx inlined (Maglev on), closures in hot functions, no zod in the client.
  Jev preflight judges: madeEveryCall (proven), awaitsSyncWork, waitsOnSideWork, recomputesSameValue, shapeGrowsPerCall (provisional).
  Census: P05 (unit made inside a function), P06 (unused `.then`).
  Case study: [docs/roadmap/perf/CASE-STUDY.md](docs/roadmap/perf/CASE-STUDY.md).

- **start/sync-test-warm** — one warm PGlite per test file; each scope gets and closes its own copy.
  Loaded median test time about 1.5 s to 0.7 s; Stryker's first pass passed 3 times in a row; no timeout raised; mutation 85.42 on kills.

- **perf fixes 2026-10-07** — the study's proven fixes, landed (study: `/home/paseo/perf/index.html`).
  Owner: lead (Claude, Start scaffold session); Sol writers.
  `playground/vendor-chunks`: a fresh build shows 144 tiles again.
  `start/telemetry-fast`: records sized once (b is faster, -54.8%); browser bodies capped at 32,000 B; zod off the client (494 -> 401 KB).
  `start/ssr-telemetry-root`: one telemetry root per process; no page waits on a telemetry send (b is faster, -29.8%).
  `start/serve-fast`: file set read once, compression, compile hint (file misses 956 -> 132 ms, b is faster).
  `start/sync-fast`: one shared read per wake (2,000 -> 1 reads); stalled clients closed by lease and sign-out; one snapshot on `/` (b is faster, -33% at 100 streams, -42.6% at 1,000).
  `core/op-fast`: OperationCtx inlined under Maglev, no per-op closures, one-turn close, shared abort reason.
  N=61: op 64.2 -> 57.7 ns, run 75.5 -> 71.7, tagged 208.6 -> 179.6 (b is faster); session, lifecycle no difference. Core 15,367 -> 15,724 B gzip.

- **release start-v0.7.0** — the first public release (user's go, 2026-10-07).
  [Release](https://github.com/lagz0ne/tinkered/releases/tag/start-v0.7.0): Core, React, and Start 0.7.0 tarballs; sha256 match the manifest.
  Registry: `https://raw.githubusercontent.com/lagz0ne/tinkered/start-v0.7.0/apps/start-scaffold/public/r/app.json`.
  Proof from the real URLs: empty folder, one `shadcn add`, `npm install`, `vp build` EXIT 0, doctor all pass, `GET /` 200 "Hello, world.".

- **repo/no-import-extensions** — no TypeScript import names a `.ts`, `.tsx`, or `.mts` ending, anywhere (user 2026-10-07).
  Owner: lead (Claude, Start scaffold session); Sol writer. No mutation run (user).
  2,453 import paths and 781 paths in strings changed by `scripts/strip-import-extensions.mjs` (rerunnable).
  `allowImportingTsExtensions` gone from 21 tsconfigs; bundler resolution; `tsc` rejects a `.ts` import.
  Kept out by: the coding convention and style census, the contributor brief, trial guidelines,
  doctor (it names the file and line), and `scripts/check-import-extensions.mjs` in `pnpm validate`.

- **start/registry-no-overwrite** — example items add only their own files; nothing needs `--overwrite`.
  Owner: lead (Claude, Start scaffold session); Sol writer.
  Each item names its parts and seam exports; doctor prints the exact switch and export line to add.
  The registry build rejects an item that lists a protected app file (11 targets).
  Proof: nine fresh apps, nine adds, edited files byte for byte the same; mutation 86.39 on kills.

- **start/github-release** — Core, React, and Start ship as one set, 0.7.0, tag `start-v0.7.0` (ADR 0106).
  Owner: lead (Claude, Start scaffold session); Sol writer.
  `node scripts/release.mjs <v> --dry` packs the three tarballs and the registry with release URLs; it has no publish mode.
  `tinker upgrade <v>` writes the three URLs; it stops on edited base bytes.
  Proof: a local stand-in for GitHub; empty folder to `GET /` 200. Steps: [RELEASE.md](https://github.com/lagz0ne/tinkered/blob/start-archive/docs/roadmap/start-base/RELEASE.md).

- **trial/base-image** — the Flight trial image installs packed Start, Core, and React; the gate runs `tinker doctor`.
  Owner: lead (Claude, Start scaffold session); Sol writer.
  Image `tinker-writer-flight:20261007.base.1` (keeper and tar saved; old images kept).
  Doctor check 2 replaces the scaffold hashes; a planted base edit is named and blocked.
  Round 1 on the fixed reference: `machine-pass`, three browser cases; no model writer ran.
  [Proof](https://github.com/lagz0ne/tinkered/blob/start-archive/docs/roadmap/start-base/proof/19-trial-base-image.txt).

- **start/shadcn-registry** — one `shadcn add <registry>/app.json` turns an empty folder into an app on the base.
  Owner: lead (Claude, Start scaffold session); Sol writer.
  10 items, 142 files built from source; `app` written once; examples by `shadcn add --diff`; base by `tinker upgrade`.
  Proof (local registry at 127.0.0.1; nothing published): empty folder to `GET /` 200; every example builds and passes doctor.
  [PROOF section V](https://github.com/lagz0ne/tinkered/blob/start-archive/docs/roadmap/start-base/PROOF.md). Publishing waits for the user's go and a domain.

- **start/scaffold-on-base** — `apps/start-scaffold` runs on the base: `tinker({ auth: true, sync: true })`.
  Owner: lead (Claude, Start scaffold session); Sol writers. Landed in two steps on main.
  Step 1 fc276a61: `src/scaffold/` gone; first real proof of auth and sync (better-auth, Postgres, two tabs).
  Step 2 (this landing): seam and boundary checks moved into doctor 5, 6, 10; eight named app checks;
  one command runs them all: `vp run @tinker-start-scaffold#check`.
  Registry: 9 items, 77 files; the runtime item installs `@tinker/start`; nothing published.
  Tests 1,840; mutation 87.30 on kills. Proof: [PROOF sections T and U](https://github.com/lagz0ne/tinkered/blob/start-archive/docs/roadmap/start-base/PROOF.md).

- **start/base-parts** — telemetry, auth, and sync are base parts, each set in `tinker({ ... })` (ADR 0106).
  Owner: lead (Claude, Start scaffold session); Opus writer. Landed in four steps on main.
  telemetry (on by default) a7b2d685; auth 3af9018b; sync server 5cc843fb; sync client (this landing).
  Each part mounts its routes only while on; doctor names a missing seam name or a refused env key.
  Tests 358; 18 of 18 new breaks caught (full run at 3a: 198 of 198); mutation 87.36 on kills alone.
  Proof: [PROOF sections P to S](https://github.com/lagz0ne/tinkered/blob/start-archive/docs/roadmap/start-base/PROOF.md#p-the-telemetry-part-030).
  Floor for `@tinker/start` is now 75 (user 2026-10-06).

- **start/base-package** — `@tinker/start` in `packages/start`, the smallest app in `apps/start-min` (ADR 0106).
  Owner: lead (Claude, Start scaffold session); Opus writer, Opus review (two fix rounds).
  `poc/` is gone, history kept. `doctor` reads `extends` as tsc does: `.json` added, chains followed.
  Tests 23 files, 171; 148 of 148 planted breaks caught; mutation 88.21 (88.07 on kills alone).
  `apps/start-min` builds, serves `/`, `/api/health`, `/tinker`; doctor passes.
  [Proof](https://github.com/lagz0ne/tinkered/blob/start-archive/docs/roadmap/start-base/PROOF.md#0-the-package).

- **start/base** — the Start base is a package, glued by one plugin (ADR 0106, accepted).
  Owner: lead (Claude, Start scaffold session); Opus designer, four Opus stress agents, Opus writer and review.
  POC, now `packages/start` (`@tinker/start` 0.2.0) and `apps/start-min` (two files in `src/`, one glue line each config).
  Stress test: 84 checks, 46 → 79 work, 0 need a change, 5 not supported (listed in the ADR).
  Every known mistake fails the build or `tinker doctor` names file and line; 11 checks.
  Tests: 129 plain unit tests of the glue and scope seams, no wrappers; 140 of 140 planted breaks caught.
  [Proof](https://github.com/lagz0ne/tinkered/blob/start-archive/docs/roadmap/start-base/PROOF.md).

- **core/extension-slot** — the trial shares its HTTP stack as a session resource; Core unchanged (ADR 0105).
  Owner: lead (Claude, Start scaffold session); Opus designer, Sol writer, Opus review (one fix round).
  Asked by: `trial/flight-services` and `trial/services-routing`.
  The hand call `httpRequests.hooks!.start!` is gone; repeated resolves in one service session register once.
  Wire differences zero over 2,160 calls; 148 trial tests; mutation 88.71 (86.90 from kills alone).
  Held: an extension that includes another, if a shared piece needs a hook other than `start`.

- **core/size-build** — a build step renames 48 private fields: Core 15,683 → 15,367 B gzip (−316 B).
  Owner: lead (Claude, Start scaffold session); Opus writer, Opus review (one fix round).
  A guard stops the build on public names, user-visible keys, gone names, and reads from outside Core.
  Core tests also run on the built files (`core#test:dist`, in validate and ticket.sh).
  Types and exports match main; speed N=61, ten scenarios, no difference; mutation 86.00.
  [Track](docs/roadmap/core-v1/PROGRESS.md#coresize-build).

- **core/size-research** — two rounds of Opus research on Core's size (goal was 13 KiB).
  Owner: lead (Claude, Start scaffold session); eight Opus researchers.
  Landed from it: `core/size-safe` (16,084 → 15,683 B); `core/size-build` next.
  User 2026-10-06: good for now; no more trimming. Plan and patches kept for later.
  [Plan](docs/roadmap/core-v1/PROGRESS.md#coresize-safe).

- **core/size-safe** — round 1's code-only cuts: Core 16,084 → 15,683 B gzip (−401 B), same behavior.
  Owner: lead (Claude, Start scaffold session); Opus writer, Opus review.
  Cuts: close paths 131 B, hot paths 198 B, surface 66 B, error helpers 6 B.
  Public `.d.mts` identical; 856 tests; validate green; promises 0/5/2; mutation 85.92.
  Speed: 13 scenarios at N=61, none B slower; 6 B faster (`taggeddefer` 360 → 237 ns).
  Dropped: span ids at open (275 B): `opobs` B slower (211 → 955 ns).
  [Track](docs/roadmap/core-v1/PROGRESS.md#coresize-safe).

- **core/extension-slot** — the trial shares its HTTP stack as a session resource; Core unchanged (ADR 0105).
  Owner: lead (Claude, Start scaffold session); Opus designer, Sol writer, Opus review (one fix round).
  Asked by: `trial/flight-services` and `trial/services-routing`.
  The hand call `httpRequests.hooks!.start!` is gone; repeated resolves in one service session register once.
  Wire differences zero over 2,160 calls; 123 trial tests; mutation 91.42.
  Held: an extension that includes another, if a shared piece needs a hook other than `start`.

- **core/size-room** — Core runtime 16,379 → 16,084 B gzip: 300 B free, no change in behavior.
  Owner: lead (Claude, Start scaffold session); Astra writer (after a Sol outage), Opus review.
  Cuts: private names 255 B, cold and duplicate code 26 B, shared empty stores 12 B, symbol text 11 B.
  Public types identical to main; 854 tests; validate green; promises 0/5/2; hot names end at slot 249.
  Speed: none of ten scenarios B slower at N=61; `inline` B faster (N=183, both orders).
  [Gate receipt](docs/roadmap/core-v1/size-room/GATES.json).

- **core/graceful-writes** — running work keeps state usable during a graceful close.
  Owner: lead (Claude, Start scaffold session); Sol writer, Sol fix writer, Opus review (two fix rounds).
  Asked by: Harness and Tinkerer live entries.
  A running call and its helper calls finish their writes; new outside calls get `Disposed`.
  A forced parent close still seals a child mid-drain.
  854 Core tests; mutation 85.94 (changed lines 92.31); promises 0/5/2.
  Size: 16,379 of 16,384 B gzip (5 B left): the next Core card must cut bytes first.
  [Gates](docs/roadmap/core-v1/graceful-writes-logs/GATES.json).

- **flight-trial/entries-flake** — entry startup waits now allow a busy box.
  Owner: lead (Claude, Start scaffold session); Sol writer, Opus review.
  Both startup polls wait up to 15 s; what they check is unchanged.
  Proof: 10 straight passes under full-test load (review: 10 more);
  a wrong-port copy still fails at 15 s. 120 flight tests pass.
  [Proof](docs/roadmap/flight-trial/PROGRESS.md#flight-trialentries-flake).

- **trial/services-closing** — the flight services stop owned work on `ctx.closing` (ADR 0104).
  Owner: lead (Claude, Start scaffold session); Sol writer, Opus review (one fix round).
  The payment close hook and the HTTP client's `close()` are gone.
  Review caught a release cleanup hang; fixed with tests for supplier and payment.
  A graceful close refuses new connections and lets running requests finish.
  120 flight tests; mutation 91.17; wire diff zero over 2,160 calls.
  [Proof](docs/roadmap/flight-trial/services-closing/GATES.json).

- **trial/deepseek-03** — DeepSeek on the round-lessons image, next to trials 1 and 2.
  Owner: lead (Claude, Start scaffold session).
  Baseline 2 (trials 1 and 2: 0). All 5 rounds pass in 7 tries, $1.56, 2 h 32 min
  (trial 1: 7 tries, $1.96, 3 h 38 min; trial 2: 6 tries, $2.87, 4 h 52 min).
  Failures were real bugs: a Hold button in the Seats cell, and the double-pay race.
  [Comparison](docs/roadmap/flight-trial/PROGRESS.md#trials-1-2-and-3).

- **start/http-closing** — the scaffold `http` resource stops pending sends on `ctx.closing` (ADR 0104).
  Owner: lead (Claude, Start scaffold session); Sol writer, Opus review (one fix round).
  A direct graceful close with a hung backend now settles (red test proven).
  A closing abort is `HttpRequestFailed`; a caller cancel stays `cancelled`.
  `backendStop` and `requestStop` stay, each covered by a test; 27 HTTP tests.
  ADR 0102 notes the refinement; the core-feedback rows are closed.
  [Proof](https://github.com/lagz0ne/tinkered/blob/start-archive/docs/roadmap/start-scaffold/PROGRESS.md#http-closing-starthttp-closing).

- **trial/round-lessons** — clearer notices, smaller writer rules, fixed skill import path.
  Owner: lead (Claude, Start scaffold session); Sol writer, Opus review (one fix round).
  GUIDELINES 21.6% smaller; image `tinker-writer-flight:20261005.round-lessons.1`.
  Round 1 rerun (`flight-deepseek-03`): pass first try, 3 of 3, $0.35 in 38 minutes
  (trial 2's first try: fail, $1.37, 58 minutes).
  [Notes](docs/roadmap/flight-trial/PROGRESS.md#round-1-rerun-2026-10-05).

- **trial/deepseek-02** — DeepSeek on the ADR 0102/0103 images, next to trial 1.
  Owner: lead (Claude, Start scaffold session).
  Baseline 0 (same as trial 1). With one teacher note a round: all 5 rounds pass in 6 tries
  (trial 1: 7). Cost $2.87 (trial 1: $1.96); $1.37 of it was round 1 try 1 chasing its own
  leftover servers. [Comparison](docs/roadmap/flight-trial/PROGRESS.md#trial-1-and-trial-2).

- **core/close-hook-scope** — a layer's closing signal fires when closing begins, before the drain (ADR 0104).
  Owner: lead (Claude, Start scaffold session); Sol writer, Sol fix round, Opus review (one fix round).
  `ctx.closing` and `event.closing` abort on graceful or forced close; a child follows every ancestor;
  the close hook event carries `event.scope`; made only on first read (promises 0/5/2).
  Review caught a re-entrant first root close that left `closed` pending; fixed with a red test.
  Core 814 tests, mutation 85.88, size 16,257 B (+101 B, cap 16,384), validate green.
  Known: a re-entrant first root close still runs its close hooks 0 times, as on main.
  [Proof](docs/roadmap/core-v1/close-hook-scope-logs/README.md).

- **start/serve-native-response** — the starter's `scripts/serve.mjs` keeps the native `Response`.
  Owner: lead (Claude, Start scaffold session); Sol writer; lead review.
  `overrideGlobalObjects: false`, as the reference has; `prepare.mjs --app-only` rebuilds just the writer image.
  Proof: a `Response.json` route went from HTTP 500 to 200 (red then green); copied starter; round 1
  passes on the new writer image `bb97e63c`; all gates.

- **trial/reference-0102** — the flight reference passes today's gate; new images; the next trial can run.
  Owner: lead (Claude, Start scaffold session); Sol writer; Opus reviewer READY. Folds in `trial/images-0102`.
  Supplier and payment calls run `httpRequest` and map replies to values or managed errors;
  the webhook route picks its status; search streams over SSE (user's choice); `src/scaffold/` matches the scaffold.
  Proof: plain check 32 findings to 0, S24 10 hits to 0; rounds 1-5 twice and each planted break
  on the new images (writer `a46805a4`, services `1be10fb5`, vite-plus 1.0); isolation; all gates.

- **docs/http-0102-0103** — docs and fix texts say exactly what the HTTP and protocol code does.
  Owner: lead (Claude, Start scaffold session); Sol writer; Opus reviewer READY after one fix round.
  ADR 0102 and 0103, the glossary, README, and skills match the code: two spans per request,
  the stop tags and the graceful-close limit, the full ban list; S24's fix line compiles.
  Proof: the S24 snippet typechecks (red on the old text); 148 Jev tests; prose.

- **start/protocol-reply** — the scaffold's own operations stop speaking HTTP (ADR 0103).
  Owner: lead (Claude, Start scaffold session); Sol writers; Opus reviewer READY after three rounds.
  Telemetry ingest takes a batch and sync open takes a cursor; their routes own origin, headers, limits,
  statuses, and SSE headers. Auth is a mounted handler; raw headers never reach app code.
  `check:plain` fails an operation that takes a `Request` or returns a `Response`, any app use of the
  global `Response`, and the destructuring, constant-key, and dynamic-import escapes.
  Proof: wire pinned before the move; 177 planted cases; 68 app tests; copied starter; all gates.
  Left: the telemetry route keeps one `.then` to stay under the complexity limit (plain-function cap is full).

- **start/http-graceful** — a server shutdown never hangs on an outgoing HTTP request.
  Owner: lead (Claude, Start scaffold session); Sol writer; Opus reviewer READY after one fix round.
  `http` stops through the inherited `backendStop` and `requestStop` tags, so every child session Core makes is covered;
  a stopped request is refused before sending; no Core method is replaced.
  Proof: 7 red-then-green tests incl. the server-function `settle(op, { signal })` shape; 60 app tests; all gates.
  The direct graceful close limit was removed by `start/http-closing` (ADR 0104).

- **repo/vite-plus-1** — `vite-plus` 0.3.1 → 1.0.0 (Vitest 4 → 5).
  Owner: lead (Claude, tinkered-2f). `vp migrate`, plus literal 1.0.0 pins in the examples, the starter, and writer-trial.
  Migrate review: 0 blockers; 58 notes, tests pass (3 unawaited notes are awaited later).
  Proof: tests 1,235 passed as on main; check 0 errors; example:check; test:registry; validate 16/16.
  Mutation: core 85.70%, blueprint 86.04%, flight-trial 92.77%, react 92.75%.
  After pull: `vp install`.

- **trial/services-http** — the services' webhook sender goes through a request operation (ADR 0102).
  Owner: lead (Claude, Start scaffold session); Sol writer; Opus reviewer READY.
  `services/http-client.ts` holds the three HTTP units; each webhook copy is an `http POST` span;
  replies map to delivered, rejected, or unreachable; a graceful close aborts sends in flight; a fetch ban guards the services.
  Proof: 6 red-then-green tests; wire diff 0 over 2,160 calls; mutation 92.83%; all gates.
  Found: the scaffold's `http` resource hangs a graceful close (card `start/http-graceful`).

- **start/http-polish** — close the low gaps left by `start/http-resource`.
  Owner: lead (Claude, Start scaffold session); Sol writer; Opus reviewer READY.
  Bans `http2`, `ws`, `ofetch`, raw `net`/`tls`/`dgram`, `XMLHttpRequest`, and `sendBeacon` outside the scaffold;
  `import type` passes; error causes keep name and code, abort included. WebSocket and EventSource stay allowed (ADR 0048).
  Proof: 21 changes red then green; 134 planted cases; 51 app tests; copied starter; all gates.

- **trial/s24-on** — Jev rule S24 bans bare fetch again in every suite, naming `httpRequest`.
  Owner: lead (Claude, Start scaffold session); Sol writer; Opus reviewer READY.
  S24's fix line names `httpRequest.controller`; only the scaffold's `http-backend.ts` may call fetch;
  the flight skip is gone, so a flight gate on a bare-fetch app blocks.
  Proof: 4 new tests, each red on the old code; 147 Jev tests; 91 harness tests; check; prose.
  Known gap: S24 matches calls only (aliases pass it); `check:plain` catches them in Start apps.

- **trial/services-protocol** — service operations speak domain; Hono owns the wire both ways (ADR 0103).
  Owner: lead (Claude, Start scaffold session); Sol writer; Opus reviewer READY.
  Operations take params, return plain values, raise managed errors; one error map per service.
  `reply`, `reject`, `rejectPayment` are gone: plain functions 6 to 3.
  Proof: old-vs-new wire diff, 2,160 calls and 30 error codes, zero differences;
  `check-protocol` fails on an unmapped error kind; mutation 87.13%; all gates.

- **start/http-resource** — outgoing HTTP is a resource over built-in fetch (ADR 0102).
  Owner: lead (Claude, Start scaffold session); Sol writer; Opus reviewer READY after two fix rounds.
  `httpBackend` wraps built-in fetch; `http` owns requests in flight; `httpRequest` is one child span per call.
  `check:plain` bans built-in fetch by type (alias, `window`, `self`, tag default), the raw resource,
  the backend tag, and 11 other HTTP clients outside the scaffold; errors keep method, path, and cause code.
  Proof: 113 planted cases; every fix red then green; 48 app tests; copied starter; all gates.
  Open (low): `node:http2` and `ws` imports pass; `import type` from `node:http` fails; abort causes drop their code.

- **trial/deepseek-baseline** — DeepSeek builds the flight app, round by round.
  Owner: lead (Claude, Start scaffold session).
  Trial `flight-deepseek-01`; writer `pi/writer-gateway/deepseek/deepseek-v4.1-flash`, high.
  Baseline **0** (round 1 failed first try). With one teacher note a round,
  all 5 rounds pass in 7 tries (hidden checks 3, 6, 10, 17, 21); about $1.96.
  [Proof](docs/roadmap/flight-trial/PROGRESS.md#deepseek-baseline-2026-10-03).

- **trial/jev-link** — a trial never depends on the checkout that made it.
  Owner: lead (Claude, Start scaffold session); Sol writer; Opus reviewer READY.
  Found in DeepSeek round 1: the frozen Jev linked its packages into a removed worktree.
  `create` now copies Jev's packages (about 32 MB) and proves every broker module loads.
  A failed create removes its `frozen/`; at `check`, an unloadable Jev is "unavailable", never a pass.
  Proof: 7 new tests, each red on the old code; 91 harness tests; build, check, validate.

- **start/starter-casts** — starter files ship no code that Jev blocks.
  Owner: lead (Claude, Start scaffold session); Sol writer; Opus reviewer READY.
  Found by DeepSeek round 1: it edited `src/server.ts` and Jev blocked two casts it did not write.
  The casts are gone with real types; `inputValidator` is now `validator`.
  Proof: app gate blockers in starter files 6 to 0; plain, seam, registry, 40 app tests;
  build, check, all tests, validate after rebase. Open: a missing router `close` raises
  `StartScopeMissing` (wrong name; never reached); two HTML previews still show `inputValidator`.

- **lead/flight-explore** — a retried model can go past its first failure without changing its score.
  Owner: lead (Claude, Start scaffold session). Needed for the DeepSeek retries (user 2026-10-03).
  `workers.mjs stage <trial> <round> --explore` stages once every earlier round's latest try passed.
  Proof: the new stage test fails without the change, passes now; 81 harness tests; check; prose.

- **trial/flight-integration** — rounds and harness joined on main; the whole trial proven.
  Owner: lead (Claude, Start scaffold session); Sol writer, then Astra (Sol at capacity); Opus reviewer.
  Also closes `trial/flight-rounds` (READY `10ff6e72`) and `trial/flight-harness` (READY `6a2209ea`).
  The writer's network gives the host no address; teacher files are pinned by hash at create.
  Proof: the reference passes rounds 1-5 twice, then once on the Hono services and new Core image;
  one planted break per round fails it by name; the reviewer scanned all ports on the gateway.
  Found and fixed on the way: `start/tab-defer`, `core/uuid-fallback`.
  [Gates](docs/roadmap/flight-trial/INTEGRATION-GATES.md).

- **trial/services-routing** — the trial services route through Hono, not Tinker (ADR 0101).
  Owner: lead (Claude, Start scaffold session); Sol writer, Astra fix writer; Opus reviewer.
  Each handler reads its params and runs one operation; the dispatch operations are gone.
  The shared Hono stack and control routes live once, in `services/http.ts`.
  Proof: 78 old-versus-new HTTP calls match (reviewer); 96 tests; four-process proof;
  expiry rewind fails on `e55ddac2`, passes now; mutation 91.89% (91.11% counting timeouts as misses).
  [Proof](docs/roadmap/flight-trial/PROGRESS.md).

- **core/uuid-fallback** — `ctx.random.uuid()` works on plain-http browser pages.
  Owner: lead (Claude, Start scaffold session). Found by `trial/flight-integration`; user asked for the fix.
  Browsers give `crypto.randomUUID` to secure pages only, so the system source threw there.
  It now builds a v4 id from `crypto.getRandomValues` when `randomUUID` is missing.
  Proof: the new `random.test.ts` case fails with `crypto.randomUUID is not a function`
  on the old source and passes now; a native-path case kills the rest.
  Gates: check, 799 Core tests, all tests, validate, prose; changed lines mutation 100%.

- **start/tab-defer** — the tab close watcher no longer defers after its factory ends.
  Owner: lead (Claude, Start scaffold session). Found by `trial/flight-integration`.
  `bind` called `ctx.defer` late, so Core threw `Disposed` and the page stayed blank.
  The listener now starts in the factory; the page comes in through the `pageEvents` tag.
  Proof: `tests/tab-lifetime.test.ts` fails with `Disposed` on the old shape, passes now;
  plain check, registry, build, `vp check`, all tests, prose green.

- **trial/flight-services** — payment and three suppliers as Tinker apps behind HTTP (ADR 0098).
  Owner: lead (Claude, Start scaffold session); Sol writer; Opus reviewer.
  Duffel-shaped suppliers A, B, C and a Stripe-shaped payment, each its own process.
  Each has a service API and a token-guarded control API with a call log.
  Proof: tests use only HTTP; four-process proof; strict forms (ADR 0099, 0100);
  build, check, tests, prose green (lead rerun); mutation 85.76%.
  Next: routing moves to Hono in `trial/services-routing` (ADR 0101).
  [Proof](docs/roadmap/flight-trial/PROGRESS.md).

- **start/strict-forms** — the scaffold enforces ADR 0099 and 0100.
  Owner: lead (Claude, Start scaffold session); Sol writer; Opus reviewer READY at `6a840ac8`.
  Ships `check:plain` and `PLAIN.md`: no classes, no Core handles or IO in plain params,
  at most three params, two callers, `createScope` only in entries; cap 17 plain functions.
  Plain functions 45 to 17; the skills teach the rule with a real example.
  Proof: 81 planted cases fail by name; 37 app tests; a clean consumer passes;
  run from another folder fails before `a282fb82` and passes after; validate passes.
  Open signal: no Core form for a private resource procedure (repeated inline steps).

- **trial/flight-data** — real routes, extended by a fixed seed (ADR 0097).
  Owner: lead (Claude, Start scaffold session); Sol writer; Opus reviewer READY at `0b278b73`.
  `tools/flight-trial/data/`: 60 OpenFlights airports, 149 airlines, 4,058 routes, credited (ODbL).
  A seeded generator makes 10,996 flights over three overlapping suppliers.
  Proof: same seed, same JSON hash; another seed differs; pinned hashes match;
  31 tests; mutation 94.72% (lead rerun, alone); validate passes.
  [Proof](docs/roadmap/flight-trial/PROGRESS.md).

- **start/refine** — the scaffold keeps only what a new project needs, plus its skills.
  Owner: lead (Claude, Start scaffold session); Sol writer; Opus reviewer READY at `67324417`.
  Stream checks login once per change; sign-in and redirect load data once.
  Proof mode left the app; dev runs on compose (Postgres, Mailpit, Victoria).
  Ships tests, test scripts, project checks, `AGENTS.md`, and five skills.
  Proof: waste tests fail on old code and pass now; 35 app tests;
  a clean shadcn project installs, builds, and passes 35 tests from tarballs;
  compose sign-up, saved todo, and Mailpit mail pass; validate passes.
  [Proof](https://github.com/lagz0ne/tinkered/blob/start-archive/docs/roadmap/start-scaffold/REFINE-PROOF.md).

- **start/seam** — the fixed scaffold reaches user code only through two seams.
  Owner: lead (Claude, Start scaffold session); Sol writer; Opus reviewer READY at `2bc502be`.
  Values go through `@/lib/tinker` and `@/lib/tinker.server`; types through `Register`.
  Proof: build, check, 30 app tests, all workspace tests, and validate pass.
  Seam check refuses 13 planted import forms; a note-only fixture type-checks the scaffold.
  shadcn rewrites seams under `@/app-lib`; a `runtime` update keeps both seams.
  `test:schema` fails on the old duplicate tables and passes now.
  Two-tab browser sync, sign-out, SSE, and telemetry pass; 0 page errors.
  Open: deep `lib` aliases and the mail assumption in setup.
  [Proof](https://github.com/lagz0ne/tinkered/blob/start-archive/docs/roadmap/start-scaffold/SEAM-PROOF.md).

- **start/primitive-registry** — keep the four-form Start registry.
  Owner: lead (Codex, Start scaffold session); Sol source-registry writer.
  Proof: build, check, all kept tests, and real copy/update pass in main.
  Three items copy 82 exact files, including portable authoring rules.
  New code outside the four forms must give a TSDoc reason.
  All 14 old catalog addresses return 404; kept payloads match source.
  [Proof](https://github.com/lagz0ne/tinkered/blob/start-archive/docs/roadmap/start-scaffold/PROGRESS.md#keep-the-plain-start-registry).

- **start/owned-source** — copied integrations, native SSE, and Victoria storage.
  Owner: lead (Codex, Start scaffold session); Astra SSE writer;
  Sol Victoria writer and Sol source-registry writer.
  Proof: build, check, all kept workspace tests, and 30 app seams pass.
  Both real registry installs/updates preserve feature files.
  Browser sync, stored traces/logs from all three sides, and idle SSE shutdown pass.
  Only Core and React libraries remain; old app and nine dependent examples are removed.
  Source files and 95 integration/tool test files stay owned and runnable.
  [Proof](https://github.com/lagz0ne/tinkered/blob/start-archive/docs/roadmap/start-scaffold/PROGRESS.md#observed-main-proof).

- **start/public-private-sync** — public and private pages use one sync and mutation model.
  Owner: lead (Codex, Start scaffold session); Astra writer.
  Saved: `a8102d62`; reviewed app copied into main.
  Proof: build 25 tasks; check 0 errors and 28 existing warnings; all 32 test tasks pass.
  Nineteen app seams, native middleware, import guards, two-tab auth/sync, and Node exit pass.
  Real registry copies 67 files; dry run changes none; setup update keeps an edited feature.
  Installed consumer build/types and exact highlighted source preview pass.
  Only two approved proof-preset census exceptions; all other strict rows are zero.
  OTEL export, live network services, and full live graph inspection are outside this proof.
  [Proof](https://github.com/lagz0ne/tinkered/blob/start-archive/docs/roadmap/start-scaffold/PROGRESS.md#public-and-private-sync-proof).

- **start/sync-result-design** — one update path and results for the required work.
  Owner: lead (Codex, Start scaffold session).
  Proof: reviewed graph and result shape; partial keeps the saved profile usable.
  Prose has 0 hits in 176 tracked docs and all five touched docs.
  Three track docs have no wide rows or code lines; diff check passes.
  Design only; runtime seam and browser proof remain pending.
  [Track](https://github.com/lagz0ne/tinkered/blob/start-archive/docs/roadmap/start-scaffold/PROGRESS.md#shared-state-and-execution-results).

- **authoring/state-exit-proof** — ask state-owned work to stop; ignore late replies.
  Owner: lead (Codex, UI state model session).
  Proof: the old call gets cancelled and its late reply writes nothing;
  a new state instance publishes; all probe assertions pass, exit 0.
  Glossary and rule saved; prose has 0 hits; diff check passes.
  No Core source or public API changed.
  [Track](docs/roadmap/authoring-model/PROGRESS.md#ui-state-exit-2026-10-02).

- **start/failure-input** — infer the failure context from its input reader.
  Owner: lead (Codex, Start scaffold session); Astra writer.
  Saved: `4dde3c8c`; the reviewed todo view is copied into the main workspace.
  Proof: build 25 tasks; check 0 errors and 28 existing warnings;
  all 32 test tasks pass, including eleven app tests; census and TSDoc pass.
  Failure text, retry, Core span, browser Pino, and exact source tabs pass.
  The error reader returns a string; ctx has no type annotation.
  [Track](https://github.com/lagz0ne/tinkered/blob/start-archive/docs/roadmap/start-scaffold/PROGRESS.md).

- **start/lazy-libraries** — load service libraries only when their unit runs.
  Owner: lead (Codex, Start scaffold session); Astra writer.
  Saved: `a667de7d`; thirteen reviewed files copied into the main workspace.
  Proof: cold import fails before and passes after; build 25 tasks;
  check 0 errors and 28 existing warnings; all 32 test tasks pass, including
  eleven app tests; native middleware, import guard, census, and TSDoc pass.
  Browser Pino, saving and retry, private lists, account switch, and reload pass.
  Seven exact source tabs and the linked graph pass on a phone.
  [Track](https://github.com/lagz0ne/tinkered/blob/start-archive/docs/roadmap/start-scaffold/PROGRESS.md).

- **start/database-userland** — show the app-owned database resource.
  Owner: lead (Codex, Start scaffold session).
  Proof: seven exact source tabs, phone width, colors, and no page errors pass.
  The database box links to its source; its arrow is bound to backend actions.
  Existing box positions and links are kept; prose and authored census pass.
  The preview reveals existing code; no app TypeScript changed.
  [Track](https://github.com/lagz0ne/tinkered/blob/start-archive/docs/roadmap/start-scaffold/PROGRESS.md).

- **start/input-states** — inferred todo input and named flow states.
  Owner: lead (Codex, Start scaffold session); Astra writer.
  Saved: `1a14da25`; reviewed and copied into the main workspace.
  Proof: build 25 tasks; check 0 errors and 28 existing warnings;
  all 32 test tasks pass, including eleven app tests; TSDoc, census, and prose pass.
  Saving disables controls; failure clears on retry; failed Core span and reload pass.
  Private account CRUD, account switch, and six exact source tabs pass.
  The write infers input from its reader and takes the owner from a resource.
  The browser flow is one idle, saving, or failed Core data object.
  [Track](https://github.com/lagz0ne/tinkered/blob/start-archive/docs/roadmap/start-scaffold/PROGRESS.md).

- **start/input-user** — Core input reads and a current-user resource.
  Owner: lead (Codex, Start scaffold session); Astra writer.
  Saved: `0ef74c28`; reviewed and copied into the main workspace.
  Proof: the old input read fails the browser span check; the fix passes;
  build 25 tasks; check 0 errors and 28 existing warnings;
  all 32 package test tasks pass one at a time, including eleven app tests;
  middleware, import guard, TSDoc, census, and prose pass;
  phone CRUD, account switch, input retry, and six source tabs pass.
  [Track](https://github.com/lagz0ne/tinkered/blob/start-archive/docs/roadmap/start-scaffold/PROGRESS.md).

- **start/todos** — one private todo list per account.
  Owner: lead (Codex, Start scaffold session); Astra writer.
  Saved: `85a93399`; copied and reviewed in the main workspace.
  Proof: build 25 tasks; check 0 errors, 28 existing warnings;
  all 32 package test tasks pass one at a time; eleven app tests;
  native middleware, import guard, TSDoc, strict census, and prose pass;
  phone CRUD, reload, account switch, and blank-title retry pass.
  The code preview shows six highlighted feature files and the editable graph.
  [Track](https://github.com/lagz0ne/tinkered/blob/start-archive/docs/roadmap/start-scaffold/PROGRESS.md).

- **start/poc** — native Start scope bridge and runnable Core/React proof.
  Owner: lead (Codex, Start scaffold session); Astra writer.
  Better Auth, Drizzle, mail, Pino, and shadcn are wired.
  Proof: build 25 tasks; check 0 errors, 28 existing warnings;
  all 32 test tasks pass when run one at a time; eight app tests;
  unbound bridge, native dedupe, concurrent SSR, and import guard pass;
  phone auth/save/spans pass; prose, TSDoc, and strict census pass.
  The source preview embeds the editable graph and highlights one file at a time.
  Native live inspection and cross-side trace work remain open.
  [Track](https://github.com/lagz0ne/tinkered/blob/start-archive/docs/roadmap/start-scaffold/PROGRESS.md).

- **stack/t16 generator** — `vp create stack-app` (`@tinker/create-app`, registered in the root `vite.config.ts`) writes a full app into `apps/<name>` on `workspace:*`: server, migrate step and first migration, static store, a synced cell, live updates over NATS, a job and a cron row, mail with a React Email template, auth (sign-up, sign-in, verify, reset), a server-rendered list page, the trace sink, and the dev host; settings read at the root with a `.env.example`; each piece one row. Its tests generate an app in a temp place, then build, check, and test it (28 starter tests, a real browser test) and remove it. Proof: gate EXIT 0 (generator 12, tracker 128; 0 errors, 28 warnings), changed-file mutation 87.27% (48/0/7), validate 56/56. Lead review. Sol writer 04639f26. [track](docs/roadmap/stack-v1/PROGRESS.md).

- **stack/t15 server-pages** — the tracker's pages render on the server with TanStack Router 1.170.40 (pinned) under one Hono route: `@tinker/stack`'s `pages()` piece reads the page's cells in the request's session, renders, and streams the HTML through Hono's `stream`, so the session stays open until the stream ends and commits then (ADR 0084); the browser boots from those values, then the SSE wire takes over; 404 pages stay server pages; the dev host renders pages through Vite and an edit shows on reload. Proof: gate EXIT 0 (stack 152, hono 93, tracker 128; 0 errors, 28 warnings), browser proof 4/4, changed-file mutation stack 86.02% (203/2/31), tracker 85.83% (327/3/51), validate 54/54. Lead review. Sol writer 3dc1eaaa. [track](docs/roadmap/stack-v1/PROGRESS.md).

- **authoring/package-roles** — all 16 package roles checked.
  Removed unused `utils`; Drizzle and React entries name their roles.
  Opus high review READY; build, check, full tests, and 54 release checks pass.
  Current-main checks pass; all six docs pass prose and phone checks.
  [Track](docs/roadmap/authoring-model/PACKAGE-ROLES.md).

- **stack/start-log-cleanup** — the stack pieces log through their hook's logger now that core/start-log landed: hono's boot logger resource and its `hono.errors` span are gone; `readExitCode(result, log, phase)` takes a logger instead of `observe` plus `clock`; the server, live, migrate, nats, and jobs pieces drop their direct sink writes (the trace sink keeps its warnings local so they never feed its own queue). Log lines add `extension`. Proof: gate EXIT 0 (all 31 test tasks; 0 errors, 28 warnings), changed-file mutation hono 86.87% (397/0/60), jobs 85.33% (128/5/17), stack 87.25% (267/0/39), validate 54/54. Lead review. Sol writer 4f788859.

- **process/role** — settled as app entry support.
  CLI host adapter; graph modules and helper libraries have clear roles.
  Proof: public API and callers reviewed; 48 Process tests pass;
  prose has 0 hits; all five touched docs pass the phone-width check.
  [Track](docs/roadmap/authoring-model/PROGRESS.md#process-is-app-entry-support).

- **stack/t14 dev-host** — `vp run dev` is one process, the dev host (`@tinker/stack/dev`): it keeps the HTTP listener, one PGlite, a local `nats-server`, and Vite (client HMR) for the whole session; a server edit re-imports the app, stops the old root through its signal, and starts a new one with the lent handles (`runServer(env, stop, host?)`; the store takes `{ kind: "borrow", client }`). Old requests finish; a failed edit keeps the host up and answers the error until the next good edit; SIGTERM closes everything. Only the dev host binds defaults: the tracker in prod now needs `PORT`, `HOST`, `DATA_PATH`, and `NATS_URL` (its no-NATS local mode is gone). `benchctl ab`: a reload beats a restart, 20,882 → 7,288 ms (−65%). Proof: gate EXIT 0 (stack 135, nats 36, drizzle 43, tracker 87; 0 errors, 28 warnings), changed-file mutation stack 85.75% (319/1/52), nats 88.10% (111/0/15), validate 54/54. Lead review of the prod path. Sol writer c4f5f4d3. [track](docs/roadmap/stack-v1/PROGRESS.md).

- **process/thin-entry** — native command and service ownership.
  Object calls, static shells, caller-owned output, and guarded main entries.
  All callers moved; Opus high review READY.
  Proof: full build, check, 31 test tasks; Process 48; strict census and prose.
  Fresh fault scores: Process 86.00, Blueprint 86.23, Tinkerer 91.82.
  Release checks 54/54; three outside-repo example copies pass.
  [Track](docs/roadmap/authoring-model/PROCESS.md).

- **process/model-review** — basic jobs and extra layers reviewed.
  Proof: build, check, 50 tests, and strict style census pass.
  Real probes show lost pipe output, ignored cleanup, and a loader stop gap.
  Smaller command and service cases are proposed; no runtime code changed.
  [Review](docs/roadmap/authoring-model/PROCESS-REVIEW.md).

- **stack/t11 auth-mails** — sign-up sends a verify mail and a reset request sends a reset mail, both through `sendMail` (React Email templates in `@tinker/auth`; an app can pass its own); links use `BETTER_AUTH_URL`, the sender comes from mail; mail stays optional. The mail job is added after Better Auth commits, so PGlite's one connection takes turns; if that insert fails the account stays and the mail is lost (the README says so). Six HTTP tests: verify link marks the email verified, reset link sets the new password, a duplicate sign-up sends nothing. Proof: gate EXIT 0 (auth 25, mail 13, jobs 26; 0 errors, 28 warnings), changed-file mutation 88.03% (103/0/14), validate 54/54. Lead review. Sol writer bcb8d8e0. [track](docs/roadmap/stack-v1/PROGRESS.md).

- **core/start-log** — a log written in an extension's event-form `start` or `close` hook now reaches the scope's sink, with the level filter and clock, named by the extension, no span (on main both printed `[]`; five askers: stack t02, t05, t07, t08, t13). The logger is built once per extension on first use; logging off stays a no-op. Proof: gate EXIT 0 (core 796, all repo tests; 0 errors, 28 warnings), slots headroom 4, size 16,350 B (cap 16,384), N=31 timing all "no difference we can see", changed-line mutation 85.71% (6/0/1), validate 54/54. Lead review. Sol writer c3f272c1. The stack pieces' workarounds can go now (a follow-up card).

- **stack/t09 mail** — `@tinker/mail` on Upyo 0.6.0 and React Email (pinned): the app's operation calls `sendMail` (template + props + to/subject), which adds a mail job through the request's transaction, so a rolled-back request sends nothing; the job renders HTML and text and sends; a retryable failure retries, a permanent one fails once via `failJob(cause)` (new in `@tinker/jobs`); `MAIL_URL` (`smtp://`, login optional so Mailpit works) checked in start; a log backend for dev and Upyo's mock for tests. Proof: gate EXIT 0 (mail 13, jobs 26, stack 114; 0 errors, 28 warnings), mail mutation 89.09% (98/0/12), release checks 54/54. Lead review (one fix: optional SMTP login). Sol writer daf6d3a7. [track](docs/roadmap/stack-v1/PROGRESS.md).

- **authoring/main-entries** — static exports and guarded app entries.
  Proof: READY review; build, check, all 30 test tasks, and prose pass.
  All ten fresh example copies and 52 release lanes pass.
  Thirty imports start nothing; stop probes keep the finished reply.
  Cleanup, strict style census, and TSDoc checks pass.
  [Proof](docs/roadmap/authoring-model/ENTRIES.md).

- **authoring/drizzle-pglite** — static PGlite units and a migration action.
  Tracker and example use namespace config and session transactions.
  Proof: Opus review READY; build/check, 28 test tasks,
  browser-helper 7, 48 release checks, Drizzle faults 87.97 >= 85.
  All 336 inputs match; all 14 package fault scores pass.
  [Track](docs/roadmap/authoring-model/PGLITE.md).

- **stack/t08 jobs** — `@tinker/jobs` runs pg-boss 12.35.0 (pinned) as a driver: each job's operation runs in its own session, success commits, a throw rolls back and retries, after the limit one `job failed` line; an operation adds a job through the request's transaction, so a rolled-back request (including a mapped 4xx, ADR 0084) adds none; cron rows through pg-boss; a queue no row lists raises `UnknownQueue` before touching the database; a restart applies changed rows; Drizzle migrates before pg-boss starts in its own `pgboss` schema; PGlite borrows the store's client, Postgres needs `JOBS_URL` (checked in start). Event-form hooks and the static store resource (ADRs 0093, 0094). Proof: gate EXIT 0 (jobs 25, stack 114, auth 19, tracker 79; 0 errors, 28 warnings), jobs mutation 87.10% (135/0/20), stack 85.87% (553/2/89), validate 52/52. Reviewer READY (b372d629) before the resume; Sol rebase writer 04d6e604; the lead rebased onto stack/t10 and landed. [track](docs/roadmap/stack-v1/PROGRESS.md).

- **stack/t10 auth-signin** — `@tinker/auth`: Better Auth 1.7.6 (pinned exact, with its Drizzle adapter and the `auth` CLI) for email and password sign-up and sign-in, mounted at `/api/auth/*` through the hono wiring; its tables live in `pgSchema("auth")` in the app's one migration history (the app's `schemaFilter` is `public` and `auth`, never `pgboss`) with an auth drift check; the signed-in user is read from the cookies BEFORE the request's transaction opens (hono tags may return a promise; a graceful close drains accepted reads and answers 503 meanwhile; 499 after a forced close or a client abort). Review fixes: the refreshed session cookie now reaches every reply (users were signed out after 7 days), including raw `Response` answers. ADR 0084 holds with async tags. Event-form hooks and static database resources (ADRs 0093, 0094). Proof: gate EXIT 0 (auth 19, hono 93, stack 114, tracker 79; 0 errors, 28 warnings), browser proof, auth mutation 86.00% (86/0/14), hono 86.38% (406/0/62), validate 50/50. Reviewer 06eab677 (two rounds; the lead checked round 2). Sol writer cfabd9f8. [track](docs/roadmap/stack-v1/PROGRESS.md).

- **authoring/hooks** — one event hook form; native static Drizzle resources.
  Owner: lead (authoring session); Astra writers, xhigh, one package each.
  Next: complete; namespace instances and session transactions are explicit.
  Verify: build/check, 28 test tasks, 48 release lanes, and 207 event calls pass;
  all 14 fault scores >= 85; fresh Drizzle 96.77, Hono 93.01, Stack 85.91.
  [Track](docs/roadmap/authoring-model/HOOKS.md).

- **stack/t18 roots-signal** — `@tinker/stack` drops `runUntilStop` for `readExitCode(result, observe, phase)` over a plain `Result` (ADR 0085 §6: failed or any teardown error answers 1, else 0, `cancelled` included); the tracker's server root passes its stop signal to `createScope({ signal })`, takes the phase from which way `scope.ready` settled, and awaits `scope.closed`. A failed boot keeps its teardown errors in the log line; a failed telemetry boot is covered. SIGTERM exits 0; a bad `PORT` exits 1 with one "boot failed" line and no database touched. No `runUntilStop` left; the lifetime lint (S19, S27–S29) prints no row. Proof: gate EXIT 0 (stack 114, tracker 79; 0 errors, 28 warnings), browser proof, stack mutation 85.63% (548/3/89), validate 48/48. Review: the first reviewer (5d41ea28) stopped in the 05:53 restart after one fix round; the lead reviewed the final diff. Sol rebase writer f63d5891. [track](docs/roadmap/stack-v1/PROGRESS.md).

- **examples/standalone** — all eleven examples run on their own.
  Owner: lead (Codex); Astra writers; Opus 5.5 READY.
  Proof: every exported copy passed install, check, tests, and run.
  Full build, check, package tests, prose, and strict census passed.
  All 48 release checks passed; Jev calibration is saved.
  [Track](docs/roadmap/examples-v1/PROGRESS.md).

- **stack/t17 hono-commit** — a request commits before it answers: a close that is not clean (failed commit, failed hook, any teardown error) answers a fresh 500 and logs one `RequestCloseFailed` line; any raised error (mapped 4xx, body builder, unmapped, plain Error, HTTPException) rolls the request back and its answer is unchanged; a returned (not raised) 4xx commits; a stream commits at its end and errors on a failed commit (ADR 0084, user 2026-09-29). The server piece shuts its port when close starts and keeps per-start state (`PieceInUse` on a second live root). Rebased onto the authoring-model main (kept its abort and stream-start cleanup, call ownership, trace reads). The new tests fail on main in 9 places. Proof: gate EXIT 0 (hono 86, drizzle 25, stack 111, tracker 79; 0 errors, 28 warnings), browser proof 4/4 uncached, hono mutation 86.85% (370/0/56), stack mutation 85.71% (552/3/89), validate 48/48. Reviewer READY (839f6123) before the resume; Sol rebase writer 4783edd2; landed by the lead. [track](docs/roadmap/stack-v1/PROGRESS.md).

- **authoring/packages** — checked all 14 packages and all three apps.
  Owner: lead (authoring session); source: `46bf1f74`.
  Fixed owner, namespace, setup, and steering gaps with public tests.
  Core call signals stop one action and leave its parent alive.
  Trace is a reusable extension with its own telemetry scope.
  Added the two-service Harness example and the authoring guide.
  Proof: build/check, all 18 test tasks, prose, and 48 release lanes pass.
  All 14 package fault scores pass the floor of 85; Stack is 85.95.
  Main's fresh install and checks pass; all 374 checked inputs match.
  Core is 16,384 bytes gzip at the approved 16 KiB cap.
  Checkpoint tag: `core/tauthoring-packages`.
  [Track](docs/roadmap/authoring-model/PACKAGES.md).

- **process/early-abort** — startup abort stops before the command runs.
  Owner: lead (authoring session); source: `5b7a0cd5`.
  Proof: the public regression failed before the fix and now returns 130.
  Process 50 tests pass; code check has 0 errors; fault score 94.61.
  Root completion uses a signal and waits for `closed`.
  [Track](docs/roadmap/authoring-model/PACKAGES.md).

- **react/namespaces** — reset and refetch keep sibling project stores.
  Owner: lead (Codex); source: `878ca7ba`, Playground: `a8f131ff`.
  Pushed to main; [live Sessions lab](https://playground.tini.works).
  Proof: two red checks before the fix; React 83 and Playground 64 tests pass.
  Full build/check/tests, 48 release lanes, and React fault score 93.10 pass.
  The live image is healthy and its files match the checked build.
  Live resets, route return, caches, and source navigation pass at three widths.
  [Track](docs/roadmap/react-v1/PROGRESS.md).

- **playground/awwwards** — refined sea, Code, and Benchmark are live.
  Proof: source `c55801d3`; build/check, 17 test tasks, 48 release lanes pass.
  Paired storm verdict: b is faster; 25.5% less time in the headless check.
  Deployment done, healthy image, matching live files, desktop and phone checks pass.
  [Track](docs/roadmap/playground-v2/PROGRESS.md).

- **authoring/model** — lazy object hooks and all five module fixes.
  Landed and pushed at `dfaad530`; tag `core/tauthoring-model`.
  Core: 16,373 bytes gzip under the approved 16 KiB cap.
  Proof: build/check, all 17 test tasks, 48 release lanes, and prose passed.
  All 14 package fault scores meet the floor of 85.
  The eight task checkouts and branches were removed.
  [Track](docs/roadmap/authoring-model/PROGRESS.md).

- **migrate/root-lifetime** — Astra writer + Opus review (one fix round); tag `migrate/root-lifetime`; ADR 0085. Every root outside core and stack stops closing itself after a rejected `ready`: the tracker's test fixtures and `src/client/main.tsx`, the examples, and the sync tests (each ran its close hooks twice since core/root-lifetime; a tracker test now counts one close). `examples/mcp/serve.ts` is the model entry: `createScope({ …, signal: AbortSignal.any([stop, ended.signal]) })`, `await scope.closed`, exit code failed → 1, teardown errors → 1, else 0. S29 rows left: only stack's `runUntilStop` (stack/t18). Tracker 79 tests, browser 7, sync mutation 86.60 (398 killed, 9 timeout, 61 survived, 2 no cover), validate 48 PASS. Jev: 2 `inputDefaultMasks` labels; calibrated (proven, sep 54%, ordered 95%).

- **stack/t13 trace-sink** — the stack's trace sink sends spans and logs as OTLP/JSON to `OTEL_EXPORTER_OTLP_ENDPOINT` (our own writer, no dependency, ~10 KB): spans queue by reference and encode at flush (the sink adds ~5 µs per request over local JSON logs); bounded queue; a dead or slow collector never fails a request, a forced close aborts in 4 ms, a graceful close flushes within 1 s; ok spans UNSET, failed spans code 2; logs carry severity and their span's ids; `OTEL_EXPORTER_OTLP_ENDPOINT` and `OTEL_SERVICE_NAME` checked in start. NATS publish carries `traceparent`; a subscriber joins the trace; tracing off sends no header. Payload checked against the official OTLP proto code. Proof: gate EXIT 0 (stack 92, nats 24, tracker 79), stack mutation 85.61% (465/5/76), nats mutation 92.74% (166/0/10), validate 48/48. Reviewer READY (52f8099b). [track](docs/roadmap/stack-v1/PROGRESS.md).

- **jev/lifetime-rules** — Astra writer + Opus review (one fix round); tag `jev/lifetime-rules`; ADR 0085 §7. S19 (a helper that takes a scope, controller, or session) now also runs in the repo lint for `apps/*/src`, `examples/`, and `packages/stack/src`, and sees `Scope.RootHandle`. New S29, a root's lifetime written by hand: S29.ready (a `try` that only awaits a root's `ready` and whose `catch` closes that same root, or `ready.catch`/`.then(_, fail)` that does) and S29.stop (a graceful close after a hand-written wait on an abort). The lint reads test files for S29 only. Repo rows today: S19 at `packages/stack/src/stop.ts`, S29.ready at 12 spots that migrate/root-lifetime and stack/t18 remove. Jev tests 144, writer-trial tests 60.

- **core/root-lifetime** — Astra writer + Opus review (one docs fix round); tag `core/root-lifetime`; ADR 0085. `createScope({ signal })` returns a `Scope.RootHandle`: an abort closes the root gracefully once `ready` resolved, and `closed` holds core's one close `Result` (signal roots only, a plain property). `ready` now rejects only after the forced close ended, and core's own closes (a failed start, the signal) go through the handle's `close`, so every close hook runs (they were skipped on a failed start). Two tests failed on main first. Core 750 tests, mutation 85.66 (2742 killed, 29 timeout, 436 survived, 28 no cover), validate 48 PASS, slots end at 254, size 14,981 B, benchd N=61: `create` +0.8% (32/61), `lifecycle` −0.5% (30/61), `cold` +0.5% (35/61), `cold2` +0.7% (36/61), `s1_getctl` −0.6% (24/61), `s2_data` −0.2% (31/61), `s3_doubled` −0.3% (23/61), `session` −0.5% (28/61): all no difference we can see. Known until the migrations land: roots that still catch a failed `ready` and close by hand run each close hook twice (every hook is safe to); a close wrapper that waits before core's close can still see a second close (core/close-hook-scope).

- **stack/t06 migrate-step** — the tracker's tables come from Drizzle migration files: the stack's migrate step (listed right after the server piece) takes a Postgres advisory lock, brings an old hand-migrated database level (a baseline that keeps every row, from any point of its history), runs the migrations, and releases the lock before the port opens; `@tinker/drizzle` runs the folder and gives a drift check (`SchemaDrift` with drizzle-kit's answer); the stack's test helper migrates once and hands each test a PGlite `clone()`. Never `push`. The lock is proven only on PGlite (one connection, never contended). Proof: gate EXIT 0 (drizzle 25, stack 63, tracker 79), browser proof, config test 3/3, drizzle mutation 93.86% (107/0/7), stack mutation 88.89% (253/3/32), validate 48/48. Reviewer READY (49d197f1). [track](docs/roadmap/stack-v1/PROGRESS.md).

- **stack/t04 trace-id** — core: every observed span carries a W3C trace id and span id (lazy hex, private id stream: observation never moves a seeded `ctx.random`, ADR 0086); a session can join a remote trace; hono reads `traceparent`, http sends it; core imports no OTel; nothing draws at import (Workers-safe). Cost: `opobs` +8 ns (+4%, N=61), accepted by the user. Proof: gate EXIT 0 (core 731, hono 71, http 86), slots headroom 1, impact 0, mutation core 85.38% at 60 s (2687/29/437; killed 85.22% of decided) / hono 86.09% (291/0/45) / http 89.70% (446/7/45), validate 48/48, N=61: no other row slower. Reviewer READY (43da66df). [track](docs/roadmap/stack-v1/PROGRESS.md).

- **stack/t12 live-across** — a save on one server reaches tabs on another: after a commit the stack's live piece sends one empty signal per app over NATS, and every server (the sender too) re-reads from the database; no signal on a GET, a rolled-back save, or a failed commit; a handled 4xx that saved still signals. Reviewer probes: a burst of 10 saves ends on the final list everywhere. Later: send the signal whenever the commit works, not only when the sender's own re-read works. Proof: gate EXIT 0 (stack 58, nats 19, tracker 69), browser proof, stack mutation 89.47% (238/0/28; the stack lane now waits 60 s per mutant: at the default limit it gave 226/15/25 and its timed-out mutants left `/tmp/tinker-nats-*` stores), validate 48/48. Reviewer READY (0420f317). [track](docs/roadmap/stack-v1/PROGRESS.md).

- **stack/t07 nats** — `@tinker/nats` on the NATS v3 client (pinned): the extension checks `NATS_URL` in start and connects at boot even with no subscriptions (fail fast on an unreachable server, a deliberate reading of ADR 0081 §4); publish is an operation; a subscription row runs its operation in its own session per message, a failure logs one line and the next message runs; close drains then closes; a second live start of one piece fails `PieceInUse`. Tests run a real `nats-server` v2.15.0, SHA-256 checked, cached. Proof: gate EXIT 0 (nats 19), nats mutation 91.43% (224/0/15 at 60 s; the lane's 10 s limit gave 193/31/15, same score), validate 48/48. Reviewer READY (f9c360e0). [track](docs/roadmap/stack-v1/PROGRESS.md).

- **stack/t02 hono-errors** — a managed error becomes its HTTP answer through `@tinker/hono`: an error table maps a kind to a status, or a status plus a body from the payload (Rails `rescue_responses`); an unmapped error logs one line through the scope's sink and answers 500; `HTTPException` keeps its response. The tracker declares its table; every answer is byte-for-byte the same (reviewer probed each kind). Proof: gate EXIT 0 (hono 68, tracker 69), browser proof, hono mutation 85.27% (249/0/41), validate 46/46. Reviewer READY (f0f42868). [track](docs/roadmap/stack-v1/PROGRESS.md).

- **stack/t03 drizzle-rc** — the repo runs on one exact Drizzle 1.0 RC: `drizzle-orm` and `drizzle-kit` `1.0.0-rc.4` pinned in the catalog (ADR 0079); `@tinker/drizzle` accepts `^0.45.2 || ^1.0.0-rc.4` (reviewer proved 0.45.2 still works: the package never imports drizzle-orm); the tracker builds its client the 1.0 way. Proof: gate EXIT 0 (drizzle 13, tracker 69), browser proof, drizzle mutation 88.14% (killed 52 / timeout 0 / survived 7; the lane's default 5 s limit starves on this box: 39 / 20 / 0 twice, main 34 / 24 / 1, so the proof run used `--timeoutMS 60000 --concurrency 2`), validate 46/46. Reviewer READY (de555b1a). [track](docs/roadmap/stack-v1/PROGRESS.md).

- **stack/t01 sync-sse** — `@tinker/sync/sse` ships the SSE transport, both halves: `createSseServer(write, signal)` over a plain chunk writer (sync imports no Hono) and `createSseClient({ open, onState, onRetry })`; the tracker and the sync example dropped their copies. Reviewer ran 20,000 random event sequences old vs new: 0 differences. Proof: gate EXIT 0 (sync 69, tracker 69), browser proof 4/4 uncached, sync mutation 86.81%, validate 46/46. Reviewer READY (e9e3562c). [track](docs/roadmap/stack-v1/PROGRESS.md).

- **stack/t05 stack-server** — `@tinker/stack` exists: the server stack piece checks `PORT`/`HOST` in its start (one `BadListenSettings` names every bad key), opens the port after every other start, serves the built client; `runUntilStop` answers the exit code; `jsonLines` writes the logs. The tracker's entry uses it; its root is still one function (ADR 0078). Proof: gate EXIT 0 (stack 38 tests, tracker 69), browser proof (7 tests), stack mutation 87.68%, validate 46/46. Reviewer READY (c2cdb8c8). [track](docs/roadmap/stack-v1/PROGRESS.md).

- **entries/follow-suit** — Astra writer + Opus review (one fix round); tag `entries/follow-suit`; ADR 0078. Every backend entry and example root now follows ADR 0078; the S27/S28 lint prints no row over apps, examples, and package source (6 rows on main before). Guarded: `packages/blueprint/src/main.ts`, `examples/mcp/cli.ts`, `examples/process-cli/main.ts`; `examples/mcp/serve.ts` became one root function (stops on SIGINT, SIGTERM, or stdin end; review fix: a closed stdin crashed it with exit 13). `boot()` left `examples/sync/hono.ts`; the sync test builds its own root `[web, src]`. The hono, mcp, and sync tours close a rejected `ready`. The `packages/mcp/README.md` entry snippet is guarded. Browser roots stay out of scope. validate 44 PASS, blueprint mutation 86.27, sync mutation 86.49.

- **perf/tagged-100** — a tagged call copies its bindings into a one-item list first, not an empty list that grows; reads match `readMany` exactly (list iterator once, no caller methods, no re-read). Fable writer (`5234b4b` + fix `5ecc245`); Astra cross-review READY (8 differences fixed; 820 + 627 checks MATCH); tag `perf/tagged-100`. benchd N=61 vs `2148e48`: `tagged` 188.3 → 171.3 ns (−9.0%, 5/61), `taggeddefer` 346.8 → 329.3 (−5.0%); no row B slower in all 23, `warm` no difference we can see. Core mutation 85.59; 715 tests; promises tagged 2; validate 44 PASS. New rule: `tagged` ≤ 200 ns. With every rule kept the floor is about 145–150 ns; 100 needs ADR 0038 dropped for tagged calls and a tag API that allocates nothing; the user chose to stop (2026-09-29) ([budgets](docs/roadmap/core-v1/budgets.md)).

- **perf/lazy-log-obs** — a body's `log` and `obs` tools are built on first read (getters on the ctx prototype; no API change; ADR 0073); retained ctx fields written once. Astra writer, Fable review (9-case behavior probe, gate), lead READY; tag `perf/lazy-log-obs`. benchd N=61 vs `a4baeb0`: `opsink` 251.9 → 72.0 ns (−71.4%, 0/61), `opobs` 248.9 → 208.4 (−16.3%), `op` −18.9%, `run` −15.7%, `tagged` 198.3 → 188.8 (−4.8%); `oplog` no difference we can see; no row B slower in all 23. Core mutation 85.44; 715 tests; promises tagged 2; validate 44 PASS ([budgets](docs/roadmap/core-v1/budgets.md)).

- **perf/tagged-close** — fp3/fable stack + Astra's lazy tagged child session + mutation lift + warm fix (`nodeState` inline again); reviewed by Opus (code), Astra (758 cases vs main: only ADR 0071/0072 outcomes), Fable (62 lazy-session boundary cases; lift READY); tag `perf/tagged-close`. ADR 0071 (an idle session ends in place) and ADR 0072 (a tagged call that ended in place returns its value). benchd N=61 vs `917ee14`: `tagged` 2150.3 → 198.0 ns (−90.8%, 0/61), `session` 1684.9 → 572.8 (−66.0%), `taggeddefer` −83.8%, `taggedres` −22.1%, `create` −36.6%, `op` −15.7%; `warm` no difference we can see; exception (user): `s4_warm_ctl` 10.6 → 10.9 (+2.8%, 53/61), follow-up perf/warm-ctl-trade. Promises tagged 17 → 2; core mutation 85.33; 710 tests; validate 44 PASS. New rules: `tagged` ≤ 250 ns, `promises_tagged` = 2 ([budgets](docs/roadmap/core-v1/budgets.md)).
