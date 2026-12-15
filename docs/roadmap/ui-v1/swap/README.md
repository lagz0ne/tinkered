# Can an agent see the same controls in two views?

Duke asked for a read of every bundled view without a browser.
The worklist has three choices for that read.
A caller picks `worklist`, `intake` or `inbox`.

```ts
import { inspect } from "@tinkered/ui/inspect";

const page = tab.run(inspect, { input: "inbox" });
```

The read describes the controls for that choice.
The caller supplies the same scope the view uses.
It gives no draft values or row ids.

## Swap one import

The bundled view puts the form beside the list.
The [register](register.tsx.txt) puts it above numbered rows.
The second view lives in the test apps.
It adds [its own styles](register.css.txt).
It uses the public reads and ops in the same private package.

```diff
-import { Worklist } from "@tinkered/ui/view";
+import { Worklist } from "../src/register";
```

Both apps keep the same client setup and server code.
The check also swaps the import in the test that draws the view.
It leaves the installed package intact.

## Run it

Use the [packed check](../packed/README.md) first.
Set `run` to the folder it prints.
From the repo root run the comparison.

```sh
cd docs/roadmap/ui-v1/swap
bash check.sh "$run"
bash check.sh "$run" --browser
```

Each run copies both apps for each view.
The [test changes](controls.patch) add the same checks to both.
Each copy gets a fresh graph for the extra files.

- Read the controls first.
  Draw React to text in the same scope.
  Compare fields, labels, row actions and buttons.
  Check the technician list in repair as well as text inputs.
- Lose a reply after the server writes.
  Leave the row and check for one Retry.
  Check again after Retry succeeds.
- Change the version while a reviewer edits a row.
  The action stays available.
  The form offers Keep my draft on the new version.
  Pick another row.
  The first draft now offers Open.
  Count every button to catch a missed control.
- [Drop the quote field](missing.sh) in a copy.
  The read still expects three fields.
  The check must fail when the view draws two.

The XML files in each `logs` folder hold the test results.
The purchase test also saves the agent read in `screens.json`.
Only the comparison with the rendered controls can catch a
missing field in the view.

## What still needs a browser

The read cannot see a control hidden by CSS.
It cannot check focus or the result of a click.
Use `--browser` for those tasks and the two server restarts.
The [recovery step](recovery.sh) changes only the version
in a fresh test database.
It clicks Open and keeps the draft on the new version.
It checks the typed reason or selected technician before sending.

The purchase demo says Already decided on any old version.
In this test the row still says Waiting.
A real decision in the demo removes the action.
The repair demo says the repair changed.
The scripts use part names and accessibility attributes.
They also check that both layouts fit a 390 px screen.
