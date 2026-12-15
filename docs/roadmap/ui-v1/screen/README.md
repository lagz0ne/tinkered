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
