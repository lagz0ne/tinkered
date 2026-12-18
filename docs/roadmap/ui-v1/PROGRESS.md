# UI v1 progress

## Check the real socket

Duke chose [ADR 0214](../../decisions/0214-check-services-on-a-socket.md)
on 2026-12-16.
Use the app capsule and test the server command.
Defer `serviceLinks`.
The CLI, Core and template stay as they are.

The [capsule check](wiring/README.md#check-the-server-command)
uses one service list in requests and repair.
On 0.48.1, the setup operation caught a missing
local install on either side before the first read.
The typed config refused a client role on the server.
A direct install can skip the type check.
A local install alone cannot prove what the socket serves.

All 58 tests passed on 0.48.1.
Requests passed 26 app tests and repair passed 18.
Each passed seven Bun tests.
Both commands answered Mia on `/rpc`.
We replaced only the socket in each command.
The types and the other app tests passed.
Only the command test caught `team.read: missing`.
The test covers one read on a local server.
Keep the browser check and the package private.

### Earlier CLI trial

In copies of requests and repair, we took `api`
out of the socket and left the tests intact.
CLI 0.48.1 reached the graph with no finding
in both apps under `tinker check --no-tests`.
It stopped before tests as requested.

A separate trial read both apps with TypeScript.
It ran no app code.
We made one edit per copy.
All 11 cases gave the expected result in each app.

- Pass the original, an imported list, a renamed
  import and a list with a spread.
- Catch a missing tab install, a missing server
  install, a missing rpc on the socket and a
  missing board in the imported list.
  Catch a board called `api` in place of the rpc.
- Stop on two scopes in one command or a list
  made by a call. Neither proves a missing service.

The first trial pooled two scopes.
It also missed the missing tab install.
The next run counted scopes and read direct
uses such as `read: api["team.read"]`.

The trial used fixed command files and a URL
ending in `/rpc`.
It did not read the proposed config.
A future rule would need checks for the site,
package helpers, both type tools and the messages.

## One list of services

The [purchase app check](wiring/README.md) on CLI 0.48.1
still passed after the socket lost its purchase service.
The tests gave their own server a separate list.
A real tab could not load the page.

One shared list passed with the same graph.
Removing the service from that list failed all 17 tests.
The types still passed.
The test log named read, preview and submit as missing.
The trial needs no new rule for plain functions.
Duke asked us to check the socket itself.

## Base UI in the worklist

[ADR 0200](../../decisions/0200-a-ui-component-is-a-capsule-a-server-half-and-a-view.md)
picks Base UI for bundled controls.
On `5fc7b128` the text and number fields use Base UI Input.
The technician picker still uses a native select.
The register keeps its native inputs.

The reads, writes, graph and stylesheet did not change.
The [packed apps](packed/README.md) use one copy of Base UI 1.9.0.
The agent install loaded the inspector without any view package.
Vite warned about the client directive in Base UI.
The client builds passed.

The [same task checks](swap/README.md) passed with each layout.
The quote field kept focus and held `Q-217`.
Both layouts kept the typed reason and chosen technician
after another write changed the row version.

## Two views of the same worklist

On 2026-12-15 Duke asked for a read of each bundled view
without a browser.
The [swap check](swap/README.md) compares that read
with the rendered controls of each named view.
The register uses the same package as the bundled view.
It keeps the app rules and the live connection.
Only the view import changes in the client.

The first check missed two buttons.
The reviewer found both by tracing a stale draft.
Nine tests failed on the old read.
On `269ffb7c` the read tells the agent when the form lets
the user keep the draft on the new version.
It also tells the agent when a hidden draft has an Open button.
The test counts all buttons in each ready view.

The UI package passed 108 tests.
The packed apps passed 43 tests.
The worklist, intake and inbox each ran in both layouts.
Each layout passed 21 purchase tests and 13 repair tests.
Hiding the quote field broke the comparison.
Both layouts fit at 390 px and kept the result after restart.
The register is a test view.
The public names stay open.

## Interaction state without a view

On 2026-12-15 Duke asked how the layers fit.
Fable checked the split against the private package.
The [same discovery tests](discovery/README.md)
ran on both installed apps with no browser.
The CLI passed in each copy.
All 20 purchase tests and 12 repair tests passed.

The trial lost a reply after the write.
Retry kept one receipt for the action.
The test caught a changed draft before sending.
The package alone sends the latest draft.
A partial list hid a draft and blocked its send.
The server still held the row.

The board uses the same form and write operations.
The group, open task and delete prompt still live in React.
A second canvas view remains a proposal.

## Private worklist

Duke accepted [ADR 0210](../../decisions/0210-prove-ui-capabilities-with-two-tasks.md)
on 2026-12-15 for the private package.
All eight decisions apply.
The names of the exports stay open.
The [trial](nested/README.md) supplies the tests and three apps.
The package keeps the notes entries and one stylesheet.

The [package check](packed/README.md) gives each app
the same local tarball.
The two default views use React.
The headless check installs only the UI package and Zod.
It reads the kit, the inspector and the correction check
without either React package.

The CLI checks the worklist source with no plain entries.
Only the two notes installs run before a scope exists.
Their names and reasons are in `packages/ui/tinker.json`.
The app graph sees less through built types.
The packed test pins the three changed lines.
The app tests still run the reads and the live update hook.

### Checks on the private package

On 2026-12-15 the Opus reviewer cleared the port.
Using a whole form as a target first sent an empty draft.
A typed call kept all the keys on the form.
The new key operation takes only the id and action.
The same installed call then sent the item name intact.
Three tests caught this bug before the fix.

The Core build reserves two of the trial names.
The package answers `alreadyPending` on a second press.
The correction check answers `fieldShown` for one visible field.
The app tests use those names.
No Core code changed.

The submit model reached 14 states.
The address model reached 1,072 states.
Neither broke a rule.
The CLI checked 34 operations and 14 views in the package.
All 61 UI tests and 43 installed app tests passed.
Requests and repair passed in a browser and after a restart.
The board passed all three two-tab checks on both hosts.
The app with no React could load the kit and inspector.

The existing mutation lane checks TypeScript files ending
in `.ts`.
It skips the React view in `.tsx`.
The view has markup tests and the two browser tasks.

### Worklist on Tinker 0.48.1

All three apps installed the same private UI tarball.
Each loaded the same Core as the package.
The headless install ran without React.
The 43 app tests and 32 discovery tests passed.
Requests and repair passed after a restart.
The board passed all three checks with both hosts.

[CI](https://github.com/lagz0ne/tinkered/actions/runs/49506484978)
passed on `c9c29753`.
The first [UI mutation check](https://github.com/lagz0ne/tinkered/actions/runs/49506485620/job/152409889771)
scored 74 percent.
Of 877 changes, 228 survived.
The contract alone had 20 survivors.
The floor stays at 85 percent.

The fix adds 38 tests through the public entries.
They cover raw input, draft and row locks, faults,
late replies and what an agent can read.
All 99 UI tests passed.
In scratch copies, the new tests caught 145 distinct
changes from the first run.
Only the hosted run gives the package score.
The package source and mutation settings did not change.

The [next run](https://github.com/lagz0ne/tinkered/actions/runs/49513457661/job/152433931823)
reused all 877 results.
The command runner sees one test, the command itself.
It cannot see which files that command runs.
See [ADR 0170](../../decisions/0170-the-mutation-gate-runs-on-the-change-in-ci.md).
The UI cache key now includes the test files and config.
A change there must cause a fresh run.

On `6b4f8f69`, [CI](https://github.com/lagz0ne/tinkered/actions/runs/49514732628)
passed all three jobs.
[Mutation](https://github.com/lagz0ne/tinkered/actions/runs/49514732589)
passed all 22 jobs.
The [UI job](https://github.com/lagz0ne/tinkered/actions/runs/49514732589/job/152438307581)
found no old result for the new key.
Of 877 changes, the tests caught 788.
Ten timed out and 79 survived.
The score was 90.99 percent.
The job saved its result under the new key.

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

[ADR 0209](../../decisions/0209-the-issue-editor-keeps-the-draft-until-save-is-confirmed.md)
adds a deadline and separates the fault kinds.
The app owns the version check and write.
The app supplies the team guard.
A test must check both the example cell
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

Duke asked to try bindings first on 2026-12-15.
See [proposed ADR 0208](../../decisions/0208-bind-ui-controls-to-existing-tinker-units.md).
Keep business rules and writes in the app.
Use its public reads and ops.
Keep the issue editor in the app as an example.
There is no new Form API in this trial.

## Whole capsule trial

On 2026-12-15 Duke asked for a business task
that works from the screen through the server.
The view is one part of a capsule.
Hold the request to accept ADR 0208.

[Liveblocks Comments](https://liveblocks.io/docs/products/comments)
ships a working feature with views, hooks and parts.
Start with a result the user can see.
Let an app replace a part when a real case needs it.

We tried one review queue in two cases.

- A purchase of $500 or more needs a quote
  reference and goes to Finance.
  Raise the limit to $1,000.
  The same $750 request now goes to a manager.
  It needs no quote.
- More than five days off needs the name of
  the person who covers the work.
  HR reviews it.
  A manager reviews a shorter request.

The two cases use one form and one table.
The same rule selects the extra field and the reviewer.
The server checks the rule on every submit.
It checks the actor again on each decision.
A return needs a reason.
The requester sees that reason.

The trial ran on Core 0.47.2.
A server scope and separate tabs used `memory`.
Eight tests passed without a browser.
They include two reviews at once, a wrong role,
a missing field and an attempt to approve one's own request.
The browser check covered both limits and both cases.
It also ran the leave example at 390 pixels.
A clean build from the source archive gave the same HTML.

The demo uses test identities and one shared team.
It has no real login or lasting store.
Both forms have the same shape.
The server and tabs run in one page.
This checks one review queue.
It does not yet show that the form and table
can each work alone.

The first trial missed the plain function rule.
Use the checked app below for the next discussion.

## Capsule scope with Fable

Proposal from the UI lead and Fable 5.2 on Paseo,
2026-12-15. Duke accepted the two tasks that day.

Start with what a person can finish.
A buyer sends a request.
The right person decides once.
The buyer sees the result and the reason.

We considered two public APIs first.
We also considered shipping only a review queue.
The first would fix the API before we saw reuse.
The second would leave each app to rebuild intake and lists.

### What should come ready

Ship working screens and the Tinker units behind them.
An app supplies business rules once.
It can keep the default view, replace one part
or swap a view using the same public reads and ops.

- A form keeps the draft and shows required fields.
  Its preview drops late replies.
  Submit checks the rule again.
  A second press while pending sends no call.
  Failure keeps the draft.
- A live list keeps selection as rows change.
  A table is one way to draw it.
  Filters can only narrow the rows a user may read.
  The server tells the view which actions to show.
  Each action checks permission again.
- Both understand the same answers.
  On `done`, show the result.
  On `needs(field)`, show and focus the field.
  On `refused(reason)`, show why.
  On `stale`, refresh the facts and keep the draft.
  A lost reply means the outcome is unknown.
  A retry needs the same request id and a server
  that can recognise a repeat.
- Ship tests an app can run on its own capsule.
  A replacement view must pass the same tests.

The app feature capsule joins the parts.
It owns the schema, contract, ops and allowed reads.
The app supplies identity and access rules.
There is no default that lets a user read every row.
A field description adds a label, control and order.
The schema stays the source of validation.
The app's store commits each decision once.
A command installs the feature.
A page places its views.

Use a second task without approval to find the boundary.
Report broken equipment, assign a repair and close it.
Try it with the same package and default views.
Only the app's records, rules, storage and labels change.
If the package needs a repair branch, revisit its design.
Keep the public names open until this works.

### Plain function check

The first demo ran JavaScript outside the app paths.
Copying all six modules to `src` as `.mts` files gave
28 `tinker/plain` findings.
They include the rule callbacks and install helpers.
Checking the two current notes sources as app files
also flagged both install helpers.
See `packages/ui/src/notes.ts` line 41 and
`packages/ui/src/notes.server.ts` line 31.
Check the package source and the app.
Do not hide a plain function in a package.
Revisit the install example in ADR 0200 d3 and d10
before changing that contract.

The replacement app uses one server operation.
A guarded preview calls `team.route`.
The submit op declares it in `depends` and calls it again.
Each row keeps the reviewer and field facts at submit.
The browser kept two $750 requests side by side.
The old request stayed with Finance.
The second went to a line manager after the limit rose.
The browser also checked a return and a leave request.

Both CLIs passed `tinker check` on the app.
Seven files, six ops, three views and eight tests.
No plain entries or gaps.
The app passed `vp check` and the style census.

This is a local example with a server scope in the page.
It shares one list among test users.
It does not prove real sign-in, row access by user,
lasting storage, safe retries or the repair case.
No package code or accepted ADR changed.

## Two tasks with one UI

The [private trial](proof/README.md) runs on Tinker 0.48.0.
Duke approved both tasks before we settle public names.
We checked requests first and saved the hashes
of all 11 files in the shared package.
The hash of that list starts with `eb274f19`.
Repair changed none of those files.

Mia sent a $750 request with a quote.
Ivy returned it and Mia saw the reason.
Ben approved a smaller request.
Ben sends his own small requests to Finance.
A second reviewer cannot decide the same version.

Mia reported a fault.
Ben assigned it to Ivy.
Ivy started the repair and recorded the work.
Mia saw the work note.
No one approved a repair.
Both browser checks used three test identities.
Both checked a narrow screen and a server restart.
The records stayed in SQLite.

### What the two apps share

Fable and the UI lead agree on three primitives.

- A form keeps the draft.
  A preview can add a field.
  A missing field gets focus.
- A collection holds the rows and selection.
  The current view applies the search text.
- An action sends once while pending.
  A retry after a lost reply keeps the request id.

The answer connects the three.
The default view and the Tinker units come together.
The trial exports `desk`, `Desk` and the contract.
It does not prove that each part works alone.

The app supplies the rules and decides who sees a row.
It sends a change notice to refresh the list.
It checks each action on the server.
It commits the write and the receipt together.
A failed receipt read must keep the answer unknown.
The test failed before that fix and passed after it.

### Proof and limits

All 38 tests passed.
Each app runs the same four checks on its own service.
They cover missing fields, duplicate sends,
row access and a missing receipt store.
The client, wire, guard, receipt code and those tests
matched byte for byte.
Both apps and the package passed `vp check`,
`tinker check` and the strict style census.
The Opus reviewer cleared each.
The [submit model](../../states/ui-submit/README.md)
reached 14 states and 32 steps with no broken rule.

This trial uses test identities and one desk per scope.
The view can hide Retry after a user closes a row
whose action disappeared.
Keep Retry in reach before shipping.
Move the search filter into a shared read
before trying a second view.
The apps still carry the common tests.
The trial sets no public names.

## Tasks in clouds

Private canvas trial, 2026-12-15.
Duke asked for nested tasks, drag, two tabs and a choice of host.
The app imports `desk as worklist`.
The name is a proposal.
The private UI source stayed the same.

The view draws the clouds on canvas.
The cards use buttons so a keyboard can edit a task.
Switching from Stage to Owner moves the cards on this tab.
Dropping a card writes the one field for that group.
The app keeps a stable task id and a separate parent id.
It allows one level of subtasks.

In both a SharedWorker and a WebSocket room,
a held move showed only on the first tab.
The second tab saved a different move.
The first tab released its move and the newer version won.
A stale edit kept the typed text.
A nested create, edit and delete updated the other tab.
Each host starts with its own temporary copy.
The trial has no sign-in or durable store.

Limits in the first cloud trial:

- Two installs in one scope give `DuplicateCapsule`.
  There is one create draft.
  Separate scopes give separate drafts.
- A second send for one pending form returns `busy`.
  Two rows can save at once.
- Joining the row id and action with a slash can target the wrong row.
  The pairs `todo`, `a/move` and `todo/a`, `move`
  both give `todo/a/move`.
  Slashes in row ids alone do not cause this case.
- The flat list has no typed parent, grouping or pending projection.
  The app supplies all three.
  The desk inspector cannot explain which cloud holds a task.

Try a structured form address before freezing the API.
Keep the list instance, item id and action separate.
The app decides which field a drop can change.
The view decides how to animate it.

## Nested worklist

Private fix trial, 2026-12-15.
See the [source and checks](nested/README.md).
Duke asked us to test the limits and fix what we found.
Fable and the lead chose one kit called `worklist`.
Form, collection and action are its three parts.
The views and the inspector use the same list filter.
The canvas has its own view and a board read for agents.

The first test sent the wrong row when the two pairs above collided.
A new drag also repeated a lost move.
Edit and move could both write the same version.
The trial now keys the form by id and action.
A parent id belongs only on create.
Moving a row keeps its key.
The kit keeps the exact command for Retry.
A pending or unknown write blocks a second write on that row.
Two rows can still save together.

Review found that closing a draft could hide a version change.
The second tab saw the old draft replace its new title.
Selection now keeps the old version.
The canvas stops Save and Delete and offers Use latest.
That button replaces the draft with the saved task.
Fable also found a race between two list reads.
A save now waits for the newer read to finish.

A fresh restore matched all 89 files.
The same package ran in purchases, repairs and the canvas.
All 82 tests passed, including 39 in the package.
All four folders passed vp check and tinker check.
The two apps kept their records after a restart.
On both board hosts two tabs passed the move conflict,
lost reply, draft, nested edit and deleted parent cases.
The address model checked 1,072 states with no breaks.
The submit model checked 14 states with no breaks.
Each of three broken copies failed the rule it targeted.

Only the first two use the default views.
The canvas owns the groups, motion and pending changes.
The board keeps one level of children.
A lost reply can be retried while the link works.
A full disconnect needs a reload and loses the draft.
A read that never ends can keep a save pending.
The trial does not settle public names.

## Read the screen without a browser

The [agent trial](screen/README.md) ran on 2026-12-15.
It uses the real purchase operations with test identities.
An agent found the missing quote by its field key.
It supplied a test value and submitted again.
The submit button was disabled while pending.

The server offered two actions to Finance.
The closed row showed neither.
Both appeared after opening the row.
Search hid both again.
A different requester saw no row.

The first run used no renderer.
A second compared these facts with the React markup.
Breaking the invalid flag on the quote control
failed the comparison and left the first run green.
Use the read for diagnosis and the comparison to catch drift.
The trial still needs the caller to name the current view.
It cannot see an arbitrary tab or check layout.

## Retry after closing a row

On 2026-12-15 the original purchase page lost Retry
when the action disappeared and Ivy closed the row.
The [view trial](retry/README.md) keeps the answer
without changing what the app installs.
It also hides a draft when the server drops its row.

The Opus reviewer cleared the fix round.
The package passed 19 tests and the two apps passed 23.
Both original browser tasks and four fault paths passed.
The request id and values matched on every retry.
One write and one receipt survived a failure after commit.
The test forces a server fault. The network stays up.

A final answer for a withdrawn action can stay until reload.
The page reads all forms as the user types.
Test both facts again when swapping views.

## One button in Tailwind

The [three browser runs](parts/README.md) on 2026-12-15
compare the plain sheet, the components layer
and a rule in the app.
A class on the button needed the layer for its colour.
The app rule worked with the plain sheet.
It depends on the HTML inside the form.
The review button stayed the same in all three runs.
Try one stable part name across views next.
No public API changed.

## Binding trial

The app supplied a title, an edit op and a save op.
The field paired the title read with the edit op.
TypeScript refused a boolean op for the text field.
It used the original read and op by reference.

The form and toolbar both ran one action.
The action checked a status cell before calling save.
Without that check, two presses sent two calls.
With the check, the second got `busy`.
A second scope could still run.
A failure left the draft intact.
A refusal returned as a value stayed a value.
The app had to check it before showing success.

Closing a scope during a call first led to
a write after close and a `Disposed` error.
Checking the signal before writing the result
gave cancellation instead.
Five tests passed without a browser.
The trial model checked five states.
Both rules held.
A copy that started a second call broke both.

In a browser, Enter disabled both save buttons.
Removing the form kept the toolbar pending.
A failed reply kept the text on reopening.
The toolbar could then retry and save.
An empty title showed the app's refusal.
This used a simulated reply and the workspace
build of Core 0.47.2.
It did not exercise a real server or a deadline.

For a single HTML form, a button with a `form`
attribute can be enough.
Use the action when controls can live apart.
The next package check needs independent views
of the same binding and a second app use.
Keep focus, labels and style in the view.
The class rule still waits for Duke.

## Issue editor example

Keep [ADR 0209](../../decisions/0209-the-issue-editor-keeps-the-draft-until-save-is-confirmed.md)
and [its paths](../../states/issue-editor/README.md)
as tests of the app example.
Use the public entries and the memory transport.

- Run two tabs against the same issue and version.
  Check one save and one stale answer.
  Do this on the example cell and on the app cell.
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
