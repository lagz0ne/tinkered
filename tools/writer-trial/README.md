# Writer trial

Tools to run model writers on a task, in isolation, and score them.
Writers use only core and React from Tinker.
Suites share one repeatable flow:

- **Booking** — grows over rounds 1-5.
- **Stock** — one fresh round.
- **Plan** — one fresh round with course prerequisites.

## What workers can see

- Built `@tinkered/core` and `@tinkered/react` packages.
- Their public type declarations.
- A blank Vite project, React, TypeScript, and Playwright.
- Rules and task packets through the current round.
- Their own code from earlier rounds.

No `examples/`, `apps/`, tracker code, source maps,
repo history, package tests, or worked examples are copied.
No teacher checks or other submissions are mounted.
The host checkout is absent from the container.
Network access is off.

Pi runs through Paseo on the host.
Its only active tools are `work_shell` and `jev`.
Other tools are blocked even if requested by name.
The worker shell runs in a container as an unprivileged user.
The image is read-only; `/work` and temporary files are writable.
The Docker socket and gateway key never enter the container.

Jev reads a chosen source file through the container.
A teacher-owned copy of the question bank judges that text.
It does not import or execute the submitted source on the host.
Findings are advice unless the gate marks them blocking.
Missing output is not a pass.

## Prepare

From the repo root:

```bash
vp install
pnpm --filter @tinkered/core run build
pnpm --filter @tinkered/react run build
node tools/writer-trial/prepare.mjs --models --build
node tools/writer-trial/workers.mjs \
  create trial-02 --suite stock
node tools/writer-trial/workers.mjs \
  stage trial-02 1
```

`create` freezes one suite into the trial:
task, full rules, tool copies, limits, and the Jev copy.
It records hashes and refuses a silent refresh.
The frozen Jev owns copies of its installed packages and their dependencies.
Package links stay inside the frozen Jev folder.
Create imports `lib.mjs`, `bank.mjs`, `extract.mjs`, and `shape.mjs` in a fresh process.
It proves their packages load before saving the manifest.
Check repeats that import before running own and teacher checks.
A failed import is unavailable, never a pass.
Own and teacher checks still run when Jev is unavailable.
Check records the Jev failure and `machine-fail` beside their exits.
If freezing fails, create removes its unfinished `frozen/` folder so it can retry.
Existing frozen trials still refuse a silent refresh.

- **Booking** — the default suite.
  Stages rounds 1-5 from frozen packets.
  Old trials without frozen files still stage rounds 1-4.
- **Stock** — needs `--suite stock`.
  Stage 1 loads `stock/01-stock-moves.md`.
- **Plan** — needs `--suite plan`.
  Stage 1 loads `plan/01-learning-plan.md`.
- **Loans** — needs `--suite loans`.
  Stage 1 loads `loans/01-tool-library.md`.
- **Ballot** — needs `--suite ballot`.
  Stage 1 loads `ballot/01-team-poll.md`.
- **Kitchen** — needs `--suite kitchen`.
  Stage 1 loads `kitchen/01-kitchen-queue.md`.
- **Locker** — needs `--suite locker`.
  Stage 1 loads `locker/01-parcel-locker.md`.
- **Cinema** — needs `--suite cinema`.
  Stage 1 loads `cinema/01-seat-map.md`.
- **Gym** — needs `--suite gym`.
  Stage 1 loads `gym/01-class-waitlist.md`.

The first command that registers models adds only the
`writer-gateway` provider to Pi's model file.
It uses a command to read the existing token file at request time.
No token value is saved in this repo or the worker setup.

The image installs tools beneath `/home/pwuser/toolchain`.
Its `node_modules` is read-only, so Vite's cache folders
(`node_modules/.vite`, `.vite-temp`) link to `/tmp`.
A writer can run `npm run dev` or add a `vite.config.ts`.
The host keeps setup and results beneath
`~/.local/share/tinker-writer-trial/`.
Each trial manifest records its exact image ID and source commit.
Keep the same image for all rounds and writers.
The host deletes images no container uses, so one idle
container keeps the trial image:

```bash
docker run -d --name tinker-writer-trial-keep \
  --restart unless-stopped --network none \
  --read-only --memory 64m \
  tinker-writer-trial:20260925.1
```

A copy sits in
`~/.local/share/tinker-writer-trial/image-20260925.1/`
(`image.tar.gz`); `docker load` restores the same ID.
Do not rebuild halfway through a comparison.

Create adds a Paseo project and workspace for each configured model.
It trusts only their teacher-owned extension folders in Pi.
Workers cannot write those host folders through their tools.
Staging copies only the current and earlier packets.
Neither command starts an agent.

## Launch through Paseo

Use the workspace IDs in the trial's `manifest.json`.
Start one fresh agent per model per round.
The writer is `pi/writer-gateway/deepseek/deepseek-v4.1-flash`
(`models` in `config.json`). MiMo Flash, MiMo Pro, and GLM Flash
ran in trials up to locker-01; they were dropped for cost on
2026-09-25.

Use thinking `high`, as in readiness checks.
Send this prompt:

> Read TASK.md and GUIDELINES.md through work_shell.
> Restate the rules briefly, then finish this round.
> Use only the current task and allowed tools.
> Run check, test, and build; use Jev on changed source and tests.
> Fix every finding under gate.blocking before you report done.
> Fix or explain other findings. Report actual results, then stop.

Record the returned agent ID in the manifest.
Let Paseo report completion; do not poll running agents.
Do not send future packets or teacher test bodies.

## Limits

Teacher controls live in `config.json`.
`limits.disabled` is now `true`: trial stops are off,
because the user asked to finish testing before comparing budgets.
The stored thresholds below apply only when it is `false`:

- 45 minutes.
- 160 tool calls and 80 model turns.
- 300,000 reported tokens, including cached tokens.
- $3 estimated writer cost.
- 60 Jev requests, counted separately.
- Each shell command has at most 120 seconds.

When enabled:

- Token and cost stops apply after completed model responses.
  One response may cross the limit; these are not billing caps.
- The wall-clock stop aborts the agent and stops its container.
  A stopped container keeps its `/work` volume for the next round.

Costs use gateway catalog rates and are estimates.
The current adapter records Jev usage and cost as unknown.
Its call limit still applies.

Teacher can change the enabled judge IDs in `config.json`.
Record any change to that file as a new trial phase.
Response and context allowances use the live gateway model catalog.
A provider can still cut off a response; resume unfinished work
rather than counting that cutoff as a completed attempt.
Calibration and labels remain teacher-owned.

## Save, check, and retry

No command here launches a model.
Launch stays through Paseo tools.
The finish callback names the saved files.

```bash
node tools/writer-trial/review.mjs save trial-02 1 1 \
  --session <pi-session.jsonl> --report <report.md>
node tools/writer-trial/review.mjs check trial-02 1 1
node tools/writer-trial/review.mjs feedback trial-02 1 1 \
  --teacher <teacher-notes.md>
```

- **`save`** — stops the container, then saves one attempt:
  source archive, native session copy, report copy,
  event copy, and per-file hashes. It refuses overwrite.
- **`check`** — runs the worker's own check, test, and build
  in a fresh pinned container, then the suite checker
  in a second one, then the Jev gate on the saved files.
  It writes named `check-N` folders with
  checker hashes and the image ID beside exit codes.
  Repeats never reuse a folder.
- **`feedback`** — copies only teacher text, restages frozen
  task, rules, tools, and limits, and starts a fresh
  event log. Saved tries are kept.

Machine pass or fail is recorded apart from lead review.
Lead review stays pending until the lead sets it.
A missing checker fails unavailable, never passes.
The Jev gate reads `src/` and `tests/` from the archive
with the frozen Jev copy; it never runs them.
A shape finding or a hit on a `proven` judge blocks.
Other hits are advice. An unavailable gate fails.
`machine-pass` needs own, teacher, and gate to pass.
Trials without `frozen/` record `jev: not-frozen`.

## Gate a repo folder

The same Jev gate runs over any folder, such as an app:

```bash
node tools/writer-trial/app-gate.mjs \
  apps/issue-tracker --json /tmp/gate.json
```

- It reads `src/` and `tests/` `.ts(x)` files; it never runs them.
- It uses the repo's live `tools/jev` calibration and bank,
  not a trial's frozen copy.
- The judges are the ones `config.json` names.
- Plain rules run in writer mode: S17-S19 and S25 are on,
  S20 and S22-S24 read the whole file;
  S21 reads unit bodies only.
- It prints, per file, blocking items, then advice,
  then every unavailable check.
- `--json` writes the full report.
- Exit 0: nothing blocks. 1: something blocks.
  2: a check is unavailable, or the call is wrong.

## Clean up

Stop writers before exporting or deleting their projects.
Keep each round's source archive and events before moving on.
Exports use a separate folder per round and refuse to overwrite it.
Staging the next round requires an export of the previous round.

```bash
node tools/writer-trial/workers.mjs export trial-01
node tools/writer-trial/workers.mjs cleanup trial-01
```

Cleanup refuses to run before export.
For frozen trials it also needs every worker's
current attempt saved through `review.mjs save`.
It archives each workspace, deletes its Paseo project,
removes its container and named volume, removes its trust entry,
and deletes only its recorded worker folder.
Results stay outside those folders.
The shared image and model routes stay ready for later trials.

## Readiness checks

Create a fresh trial for checks, then run:

```bash
node tools/writer-trial/workers.mjs create readiness-02
export TRIAL_NAME=readiness-02
node tools/writer-trial/readiness.mjs
node --test tools/writer-trial/limits-check.mjs
```

- `readiness.mjs` checks all four containers, real browser clicks,
  package imports, tool versions, writable Vite cache folders,
  timeout, network isolation,
  missing host files, absent keys, and the Jev path boundary.
- `limits-check.mjs` proves tool blocking and stops for time and usage.

Live model probes also check each route through Paseo,
its shell tool, and its real Jev tool.
Readiness uses a tiny disposable file, never the app task.

## Which checker runs

- Booking 1-3: `evaluate.mjs <archive> <round> <image>`.
- Booking 4: `acceptance.mjs <archive> repair <image>`.
- Booking 5: `acceptance.mjs <archive> transfer <image>`.
- Stock 1: `stock-acceptance.mjs <archive> <image>`.
- Plan 1: `plan-acceptance.mjs <archive> <image>`.

Own check, test, and build always run apart.
Submitted code runs in Docker only.

## Teacher checks

Export the round first. Keep writers stopped while exporting.
Run `evaluate.mjs` with the archive path, round number,
and image ID from the trial manifest.
For example, with those values in shell variables:

```bash
node tools/writer-trial/evaluate.mjs \
  "$snapshot" 1 "$image_id"
```

It creates a separate container with no network or host mounts.
It restores the archive and adds the private teacher checks there.
Core checks run first, then real browser checks.
The container is removed on success or failure.
Never run submitted code through `teacher/check.mjs` on the host.

Checks stop at the first failure.
Later checks are not run; do not count them as failures or passes.
These checks sample the task rules; they do not cover every rule.
The empty starter was rejected by the isolated runner.
Accepted learning apps pass repair 29/29 and transfer 43/43.

## Saved answer and check promises

The harness also promises these checked rules.
S17 names the plain rule for type assertions.
T08 names the test rule for error checks inside assertions.

- gives the teacher the writer's answer for the same file bytes.
- keeps the writer's last answer for the same bytes.
- never reuses a report with a unit Jev did not judge.
- skips lines that are not complete Jev events.
- cleanup waits for the pending retry save on the active round.
- claims once, fails busy, releases.
- is unavailable with exit 2 for a link that leaves the folder.
- is unavailable with exit 2 when the folder has nothing to judge.
- passes a proven judge answer below its threshold.
- is unavailable when a file could not be judged.
- lets one unavailable file outrank a blocking file.
- is unavailable when no file was judged.
- names the first line of the unit a Jev hit is on.
- tells the writer how to clear a plain rule break with its message.
- blocks on a type assertion in writer source (S17).
- blocks bare fetch in every suite (S24).
- blocks on isError inside expect in a test file (T08).
- sends each test as title, causes, asserts, narrows, and body.
- uses the median of three asks for a proven judge within the margin.
- covers every reference app there is.
- keeps booking clauses out of the default rules.
- stages the frozen gate beside the broker so the worker broker loads.
- gives nothing once the file bytes changed.
- blocks on a shape finding with exit 1 and names its rule, line, and fix.
- passes a clean folder with exit 0.
- tells the writer how to clear a blocking Jev hit with the judge's fix line.
- frozen Jev still loads after deleting the source checkout and its package link.
- frozen Jev loads after deleting an owned source copy of its packages.
- create refuses an unavailable frozen Jev before publishing a trial.
- create refuses a missing shape-only package even when lib loads.
- create refuses a missing parser native binding even when lib loads.
- create refuses an unavailable question bank even when lib loads.
- failed package copy removes frozen so create can retry.
- failed module load removes frozen so create can retry.
- check records unavailable Jev and still runs own and teacher with broken package link.
- check records unavailable Jev and still runs own and teacher with missing shape-only package.
