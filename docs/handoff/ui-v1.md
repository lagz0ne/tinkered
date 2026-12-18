# Handoff: ui-v1

Written 2026-12-09 by paseo-b47849a.
Updated 2026-12-18.
Repo: `/home/lagz0ne/dev/tinkered`.
Mission page: `docs/missions/ui-v1.md`.
Current lead: `mission status tinkered/ui-v1`.

## Goal

Ship reusable UI primitives in `@tinkered/ui`.
Prove each part against real tasks.
The issue editor stays an app example.

## Done

- Research and two proofs, 2026-12-09:
  `docs/roadmap/ui-v1/`.
- Three rows dated 2026-12-09 at the top of
  `docs/roadmap/core-feedback.md`.
- The mission page has Duke's yes
  (2026-12-12 10:22 UTC).
- ADR 0200 is accepted (Duke, same time),
  with five glossary rows.
- ADR 0200 took Duke's word of 2026-12-12:
  one way for each kind of change, and no
  class from the app on a part.
- The private package has two notes entries.
  Both build against the new Core.
  The eight tests include the guard and
  the trace of a refused call.
- On Core 0.43.0 the notes build gave 33
  errors TS2883.
  The new Core entry names all 12 transport
  types that TypeScript could not name.
  The consumer test in
  `scripts/check-core-entries.mjs` failed
  without the exports and passed with them.

- Core and the private notes package passed CI.
  The first notes mutation run missed import errors.
  The command runner passed at 95.35.
- The stylesheet passed CI and mutation.
  Six browser tests cover both hosts and two themes.
- Duke approved the upload fix on 2026-12-12.
  `bytes()` keeps the limits at run time.
  Both exports now build their types.
  CI and mutation passed.
  The old ledger check can pass without this.
  Use the consumer test in
  `scripts/check-core-entries.mjs`.

- Duke accepted the two tasks on 2026-12-15.
  The private [trial](../roadmap/ui-v1/proof/README.md)
  passed requests and repair with the same UI.
  See "Two tasks with one UI" in PROGRESS.md.

## In flight

Use `../tinkered-ui-v1` for the UI branch.
Both private proofs and the three Core cards are on main.
The private worklist is on main.
The packed check uses Tinker 0.48.1 in all three apps.
The worklist passed CI and mutation.
The UI job now uses the test files and config in its cache key.
Run the workspace build before the packed check.
Running both together once gave incomplete types.
Duke asked how well the kit fits viewless state.
See [the checks](../roadmap/ui-v1/discovery/README.md).
The board still holds some choices in React.
Keep the package private and the public names open.
The [retry trial](../roadmap/ui-v1/retry/README.md)
keeps the result after the user closes a row.
Run it on a fresh copy before testing another view.
The remaining limit is a message with no dismiss button.
Duke wants the UI to help an agent work faster.
See the [screen read](../roadmap/ui-v1/screen/README.md).
The caller chooses the view. Public names are still open.
The same page records the marker trial.
The CLI writes the facts today.
The extra field checks ran only in a scratch copy.
Read [Tasks in clouds](../roadmap/ui-v1/PROGRESS.md#tasks-in-clouds).
See the clouds leg for the runnable archive.
A slash in an action key exposed a wrong-target bug in the draft.
The [worklist trial](../roadmap/ui-v1/nested/README.md)
fixes this with a row id and an action.
The [package check](../roadmap/ui-v1/packed/README.md)
installs a local tarball.
Only the names of two results differ from the trial.
Use `alreadyPending` on a second press.
Use `fieldShown` for a visible correction.
The three apps share one package.
Only the cloud app draws its own view.
Duke accepted ADR 0210 on 2026-12-15.
Keep the package private and the public API open.
Review the disconnect and read timeout limits before release.
The UI branch includes the split proof.
See [the view swap](../roadmap/ui-v1/swap/README.md).
The register lives in the two test apps only.
Keep the same app rules and the same tests.
Duke requires a read of the controls without a browser
for each bundled view (2026-12-15).
The agent read includes Open and the choice to keep a draft
on a newer version. Both views check each button.
The bundled view uses Base UI Input for text and numbers.
The register keeps native inputs. Both use a native select.
An app using the bundled view installs `@base-ui/react`.
An agent using just the reads needs no view packages.
Keep the package private while checking the next view.
Check the ledger for any new push hold.
See the ledger for checks still running.

In the ledger:

```bash
mission ledger tinkered/ui-v1 --verify
mission road tinkered/ui-v1
```

## Next steps

1. Finish the open checks in the ledger.
   Keep the UI package private.
2. Read the package plan in
   `docs/roadmap/ui-v1/PROGRESS.md`.
   Duke corrected the scope on 2026-12-13.
   The issue editor is an app example.
   Its code and storage stay out of the package.
   The editor writer stopped before package code.
   Duke chose to try bindings first on 2026-12-15.
   Later that day Duke asked for whole capsules.
   Form, collection and action work together.
   Prove the parts alone before freezing exports.
   Keep Retry reachable after a row closes.
   Keep the shared filter when swapping views.
   Read "Capsule scope with Fable" in the package plan.
   The checked app replaces the first demo.
   The first demo missed the plain function rule.
   It did not prove two separate package APIs.
   Hold proposed ADR 0208.
   Keep the editor model as an example only.
   Keep template changes on the local trial branch.
3. Use Tinker 0.49.0 for the private template trial.

## Service checks

Duke chose [ADR 0214](../decisions/0214-check-services-on-a-socket.md)
on 2026-12-16.
Use one app capsule to check local installs.
Test the real server command in each app.
Keep the browser check for the tab.
The [proof](../roadmap/ui-v1/wiring/README.md#check-the-server-command)
shows why a test of the shared host alone can pass.
Defer the CLI setting `serviceLinks`.

## Waiting on the human

ADR 0209 describes only the example.
Duke approved the two tasks.
The trial does not settle the public API.
Keep field and action inside the trial for now.
Duke wants more discovery on classes.
See the [three runs](../roadmap/ui-v1/parts/README.md).
Check a stable part name across views before
settling how the app supplies classes.
Duke ruled out publishing this trial.
Duke said yes to the page, to ADR 0200 and
to the Core names on 2026-12-12 10:22 UTC.

## Traps

- Duke wants no list of options.
  Make the choice, and say why.
- Duke's test for a choice: what is easiest
  to maintain and to grow. One way only.
- The local checkout now has `vp`.
  The old offload scripts do not apply.
- Use the Node version in
  `scripts/fast-code-baseline.json` for
  `pnpm validate`.
- The main checkout is shared with other
  leads. Work in the worktree, and push with
  `git push origin HEAD:main`.
- A push to main cancels a bump's `ci` run.
  Check `gh run list` first.
- Run the CLI on the UI package too.
  Only the two old notes install functions have
  entries for work before a scope exists.
  The worklist has no exception.
  A packed app loses two names in its graph.
  The packed check pins those lines.
- A rebase changes the branch's shas.
  Name a commit by its subject.
- The two scratch proofs are in `~/work/tmp`,
  dated 2026-12-09. `work gc` may remove them.
  The repo's PROOFS.md holds the results.

## How

Build and install the private package in the sample apps.
Run the agent and browser checks.

```sh
bash docs/roadmap/ui-v1/packed/check.sh --browser
cd packages/ui
node ../cli/dist/cli.mjs check
```

Set `run` to the folder the packed check printed.
From the root, check the same actions without a view.

```sh
bash docs/roadmap/ui-v1/discovery/check.sh "$run"
bash docs/roadmap/ui-v1/wiring/check.sh "$run"
bash docs/roadmap/ui-v1/wiring/capsule/check.sh "$run"
bash docs/roadmap/ui-v1/swap/check.sh "$run" --browser
```

Restore and check the nested trial.

```sh
cd docs/roadmap/ui-v1/nested
out=$(bash materialize.sh)
cd "$out"
vp install --frozen-lockfile
bash prove-both.sh
```

See its README for the two browser hosts.

Read the sample app with no browser.

```sh
cd docs/roadmap/ui-v1/screen
bash read.sh > /tmp/ui-screens.json
```

Run the retry proof on a fresh copy.

```bash
cd docs/roadmap/ui-v1/retry
bash replay.sh ../proof/materialize.sh
```

Check the styling trial in the worktree.

```bash
cd docs/roadmap/ui-v1/parts
bash setup.sh ../proof/materialize.sh
```

Run the two tasks in a fresh folder.

```bash
cd docs/roadmap/ui-v1/proof
cd "$(bash materialize.sh)"
vp install --frozen-lockfile
bash prove-both.sh
bash check-browser.sh requests
bash check-browser.sh repair
```

Run in the worktree.
Use the local tools.

```bash
git fetch origin
git rebase origin/main
vp install
vp run -r build
vp check
vp run -r test
vp run prose
vp run skills
pnpm validate
```

Check the package alone after building Core.

```bash
node scripts/check-graph.mjs ui
cd packages/ui
vp pack
vp test
vp check
```

Check the editor model before changing the ops.
Use the pinned tool in `docs/states/README.md`.
Run in `docs/states/issue-editor`.
The full check keeps one late call.
The chart uses fewer states to fit the tool.

```bash
statechart IssueEditor.tla \
  --config IssueEditor.cfg \
  --view view.ts --out "$(mktemp -d)"
```

To draw the chart, use `--config chart.cfg`
instead and compare with `chart.mmd`.
For a failed path that the chart cannot show,
omit `--view view.ts`.
The tool then prints the full state.

Check the remote before a push.
If the site browser cannot reach Bun,
use IPv6 first for the push.
The full hooks still run.

```bash
gh run list --branch main
BUN_OPTIONS=--dns-result-order=ipv6first \
git push origin HEAD:main
```

Wait for the mutation run on the push.
Keep the card in Review until the run passes.

## Start here

1. `mission road tinkered/ui-v1`.
2. `docs/roadmap/ui-v1/PROGRESS.md`, the part
   "Private worklist", then "Capsule scope with Fable".
3. Check the mission page before package work.
