# Two tasks with one UI

This is a private trial with Tinker 0.48.0.
It uses Node with SQLite, Vite+, Bun and agent-browser.
Run these commands from this folder on Linux.

```sh
vp install --frozen-lockfile
bash prove-both.sh
bash check-browser.sh requests
bash check-browser.sh repair
```

The first script checks the shared files against
the list recorded after purchase requests.
It runs the type, lint, Tinker and test checks.
It builds each app.
Then it compares the page, wire, guard,
receipt code and common tests.
See the reports in `logs`.

Each browser check starts a local server.
It uses three separate browser sessions.
It restarts the server with the same SQLite file.
It saves screenshots and stops the server.

## Try it

After the build, start one app.

```sh
cd apps/repair
bun cmds/server.ts
```

Use the local links printed for Mia, Ben and Ivy.
Each link acts as one test user.
Keep the links to yourself.
This demo has no real sign-in.
The default store lasts until you stop the server.
Set `DEMO_STORE` to a separate file for each app
to keep the records.

In repair, report a fault as Mia.
Assign it to Ivy as Ben.
Start the job and enter the work done as Ivy.
Read the result as Mia.

In `apps/requests`, request a $750 item as Mia.
Add the quote when asked.
Send it back with a reason as Ivy.
Check the reason as Mia.

## Read the code

- See `cmds/client.tsx` in either app for the page.
- See `src/feature.server.ts` for each app's rules.
- See `src/serve.server.ts` for the transaction.
- See `packages/ui/src/index.ts` for draft and list state.
- See `packages/ui/src/view.tsx` for the default view.

The trial joins form, collection and action in one desk.
It allows one desk per scope.
The view filters the rows.
The app scopes the read and watches for changes.
A lost answer keeps the request id.
Collapsing a row after its action disappears
can hide Retry until the user can select that action again.
Do not treat these names as a settled API.
