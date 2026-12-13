# UI v1 progress

## Core type names

Duke approved the 12 names on 2026-12-12.
The Opus reviewer cleared `b6239e9e`.
Core exports the types from its main entry.
The names under `transport` still work.

With the names removed, the consumer in
`scripts/check-core-entries.mjs` failed
with 33 errors TS2883.
It passed with the names back.
The notes package on Core 0.43.0 showed the
same 33 errors.

The size check measured 24305 B gzip
without rpc and 35236 B with rpc.
Both matched main at `7aae8a50`.
The strict style check found the same
old issues in both trees.
Jev had no key.
The ticket check passed.
All 22 checks in `pnpm validate` passed
on Node 26.13.1.
[Mutation 48969450225](https://github.com/lagz0ne/tinkered/actions/runs/48969450225) passed.

## Upload declarations

The ticket check and all 22 validation checks passed.
[CI 48974727723](https://github.com/lagz0ne/tinkered/actions/runs/48974727723) and
[mutation 48974727577](https://github.com/lagz0ne/tinkered/actions/runs/48974727577) passed on `770ee4db`.

Duke approved the field type on 2026-12-12.
The Opus reviewer cleared `84f096cc`.
The [two reports](../core-feedback.md)
had one cause.
The return type named a private symbol.

The consumer test failed with TS4023 for
both `file` and `uploads` before the fix.
Both build now.
The test kit also emits the type of
`notesApi` without its old workaround.

SCIP found one fewer use of `limitKey` in
`rpc.ts` and no change to uses of `bytes`.
The assignment and both reads stayed.
The 13 Core upload and late schema tests
and 44 Bun upload and server tests passed.
The strict check found the same old rules
failing on main and the branch.
Jev had no key.

## UI package

The notes example uses the two public entries.
The server requires the app's guard.
Making it optional broke the type test.
The trace test follows a call to the server.
A refused call stops at the guard.
The graph check failed before the trace test
and passed with it.

The Opus reviewer cleared the UI fix round.
All eight tests passed.
The strict style check passed.
A separate app used the built Core and UI.
Node loaded both UI entries.
TypeScript checked both install lines
with `skipLibCheck` off.
The package stays private until Duke approves
the first publish.

Both entries built again on main's Core.
All eight UI tests, the workspace tests,
`vp check`, prose, skills and all 22 checks
in `pnpm validate` passed.
The mutation job runs in CI.

## Notes mutation

[The first UI run](https://github.com/lagz0ne/tinkered/actions/runs/48970373243/job/150619730702)
caught 33 of 43 changes.
Even an empty RPC contract survived.
A broken import can stop test collection.
The Vitest runner reads individual test results.
The command runner checks the exit code
of the whole test command.
A new job name gives this run a fresh cache.
The score must still reach 85.

At `9b335984`, [the UI job](https://github.com/lagz0ne/tinkered/actions/runs/48971167754/job/150622194925)
caught 41 of the same 43 changes.
The score was 95.35.
The two survivors set the list label and mode
to empty strings.

## Stylesheet

[CI 48972320053](https://github.com/lagz0ne/tinkered/actions/runs/48972320053) and
[mutation 48972320091](https://github.com/lagz0ne/tinkered/actions/runs/48972320091) passed.

The package copies one plain CSS file.
The app imports `@tinkered/ui/style.css` once.
The token list is in
[the package](../../../packages/ui/README.md).

All six browser tests failed before the export.
All six passed with it.
Vite built a plain host and a Tailwind 4 host
with current shadcn tokens.
Each passed all 15 checks of Proof 1
in both load orders with no layer.
Changing the theme after a build changed
colour, radius, font and both shadows.
A class from the app on a part stays out
under ADR 0200 decision 9.

The workspace tests run the CSS checks
against the built package.
The mutation job changes TypeScript only.
Its sandbox has no built stylesheet.
It runs all eight notes tests.

## Draft check

Queue job `86f66df6e638` ran 61 rounds.
The probe used `drafts.typeDraft` from
`examples/react/form.tsx` through Bun.
It typed a 40-character title 1,000 times.
Both sides checked each final title and
then cleared it.

- A wrote once when the field lost focus.
- B wrote on each key.
- The queue said `b is slower`.

Keep the draft in one cell on each key.
The extra cost per key was small in this
check of the operation alone.
Submitting without leaving the field
must read the last key too.
Only submit writes to the server.
Check actual typing again with the view.
The probe did not render React or a page.

The template at `b5854e44` has
`issue.create` and `issue.move`.
It has no call to change a title.
A move checks team membership before reading.
It uses the version the editor saw.
A stale version or a missing issue gets
its own answer.
Keep those checks in the editor design.

## Issue editor

Use the draft in `examples/react/form.tsx`
and the version check in `issue.move`.
One tab edits one title at a time.
The cell holds the team, issue, version,
draft and save status.
The dialog opens for an edit.
Cancel, Escape and an outside press ask
the same close op to discard the draft.
A pending save refuses a close, a new edit,
a change to the draft or a second submit.

Only submit sends a title.
Trim it and check 1 to 200 characters
on both sides, as in `issue.create`.
The server runs the guard before the save.
Only a saved reply clears the draft.
A refusal, a failed call, a missing issue
or a stale version keeps the draft.
Never retry a stale write with a new version.

## Editor checks

The first model passed 402 states.
The reviewer changed three copies.
An extra send, a save that never ends and
taking a new version on a stale answer
all passed the same checks.
Those checks could not prove the design.

[ADR 0205](../../decisions/0205-the-issue-editor-keeps-the-draft-until-save-is-confirmed.md)
adds a deadline and separates the fault kinds.
The UI server owns the version check and write.
The app supplies the team guard.
A test must check both the default cell
and an app cell with extra fields.

A reply can get lost after a save.
Show “Could not confirm the save” for a lost reply.
Keep the draft available to copy.
For an old version, ask the user to check
the current title before editing again.
Closing discards the draft.
The app's issue and this local draft are
two separate values.

## Lost reply check

The full [model](../../states/issue-editor/README.md)
keeps one old call beside the current one.
It reached 3,484 states.
All 15 rules and the deadlock check passed.
The chart drops the old call and reached 277 states.
The saved chart matched a fresh run.

The lead changed five copies.
Each failed on the rule for its change.

- Call again without a new submit.
- Take the new version from a stale reply.
- Remove the deadline while the server hangs.
- Call a lost reply an unsent request.
- Let an old reply change a new draft.

A separate path reached all 15 steps.
One save timed out.
The user closed the editor, opened it again
and submitted another title.
The new write succeeded first.
The old call got a stale answer.
It left the pending draft alone.
Only the new reply closed the editor.

These checks cover the model.
The package tests must still cover the same exits.
The reviewer cleared all nine findings at `86ea9291`.

## Package plan

Duke accepted ADR 0205 on 2026-12-13.
Keep one package and one entry for each part.
The notes entries are a probe.
The first component edits an issue title.

- `@tinkered/ui/issue-editor` holds the capsule.
  Use `issueEditor.browser({ via: ws.client })`
  in the tab and `...issueEditor.services`
  on the socket.
  The capsule has no React or server import.
- `@tinkered/ui/issue-editor/server` checks the
  guard and writes the title.
  Use `issueEditorServer({ guard: [teamMember] })`.
  The app can also supply its issue cell.
- `@tinkered/ui/issue-editor/view` draws the
  whole edit dialog or its parts with Base UI.
  The root shows the save result so a custom
  layout cannot forget the warning by mistake.
  The parts bind the existing React hooks.
  A second view uses only public exports.
- `@tinkered/ui/issue-editor/testing` is for
  tests only.
  Give each view the same checks for a save,
  a refusal, a stale title and a lost reply.
  Each view tells the test how to use its controls.
  Check focus and keys for the controls it has.
  No test runner belongs on a page.
- Import `@tinkered/ui/style.css` once.
  Both views must work with the host theme.
- Ship the skill with the package.
  It must teach an agent to add the editor to a new app.

The assignee example showed why both layers matter.
The server refused the guest in both views.
Hiding the warning with CSS still left the
right owner in the cell.
Only the browser check caught the missing warning.

## Issue editor writer brief

Use ADR 0205, the
[fixed brief](../contributor-brief.md) and
[the checked paths](../../states/issue-editor/README.md).
Start with `packages/ui/tests/issue-editor.test.ts`.
Use the public entries and the memory transport.

- Run two tabs against the same issue and version.
  Check one save and one stale answer.
  Do this on the default cell and on the app cell.
  Keep the app's extra fields.
  No `await` may come between the version check
  and the write.
- For open, type, submit and close, test
  each refusal with no DOM.
  Assert a `refused` exit and unchanged cells.
- Cover all seven save faults.
  Use the controlled clock for the deadline.
  A deadline gives `unconfirmed`, even before send.
  Only a local `sent: false` fault gives `unsent`.
  Replay the timeout and reopen path above.
  Also let the old save land first.
  The new one must then see `stale`.
