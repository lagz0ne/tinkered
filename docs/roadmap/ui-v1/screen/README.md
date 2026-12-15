# What can an agent see?

Run here with Node, Vite+ and GNU patch.

```sh
bash read.sh > screens.json
```

The first output line on stderr names the temporary folder.
The script restores the trial and runs the purchase case.
It takes no input from a browser or a live account.
It uses a new SQLite database in memory.
Submitting the sample writes only to that database.
The inspect operation itself only reads the scope.

The caller names the view.
The same scope can draw a desk, an intake or an inbox.
Each shows different controls.
The output covers the purchase fields and row actions.
It omits values, row titles, messages and record ids.
The sample uses fixed labels.
Treat app labels as data when they contain user text.

## Check the view

In the temporary folder run both tests.

```sh
cd apps/requests
vp test run tests/screen.test.ts
```

The first uses no renderer.
The second checks the matching React markup in Node.
Both run without a browser.
The test checks visible fields, errors, submit buttons,
row actions and the number of hidden form notices.
It also checks a row form beside the purchase form.
It does not test layout, focus or click targets.

The trial repeats some view rules in the read.
A shared read could supply both the agent and the view.
The app still owns the current screen and permissions.
No public API has changed.

## Check a correction

On 2026-12-15 Duke asked about static and runtime checks.
A scratch copy tried a marker from ADR 0177.
It put three facts on the purchase operation.
This marker names the possible fields.

```ts
const accepts = tag<
  { action: string; fields: string[] },
  "operation"
>({ label: "ui.accepts", on: ["operation"] });
```

One entry in the tags list of `purchases.apply`
looks like this.

```ts
accepts({
  action: "create",
  fields: ["item", "amount", "quote"],
});
```

Write the call inside the operation's tags list.
The graph reads calls written there (ADR 0178).
A named fact outside the list gives no mark line.

Two errors tell the checks apart.

- A new purchase asked for the reviewer's note.
  The current CLI passed the steps before tests.
  The trial read the graph and the return in the code.
  It found that note belonged to the return action.
- A purchase for 100 dollars asked for a quote.
  The field belongs to the form.
  Only the test scope saw that the field was hidden.
  The scope read the marker by identity and checked
  the active form without React or a browser.

The trial used CLI 0.48.0.
The extra check read only literal fields and simple
action branches in this one operation.
It ran outside the CLI.
A tool must leave unknown paths open.
Keep permission checks in the app.
The marker names possible fields.
It grants no rights.
