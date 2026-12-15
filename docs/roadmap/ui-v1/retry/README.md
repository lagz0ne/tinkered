# Retry after closing a row

Run from this folder with the [two task tools](../proof/README.md),
GNU patch, Python 3 and jq.

```sh
bash replay.sh ../proof/materialize.sh
```

The script restores the proof in a temporary folder.
It checks the original digest before applying the trial.
Only the view, tests, test dependencies and graph change.
The exported names and submission code stay the same.

## Faults in the test

The script starts a local purchase server.
Mia sends a request.
Ivy sends it back.
The server forces a failure on the first attempt.
It runs a query against a missing table.
This gives the client an unknown result.
It tests the same UI path as a lost reply.
It does not cut a network connection.

The script keeps both commands in a test table.
It compares the full bodies, including the request id.
It checks the following paths.

- After commit, close the row and retry.
  The first receipt must answer the retry.
  Mia sees the note.
  One decision and one receipt belong to Ivy.
- Remove the row before the write.
  Keep the selection.
  Hide the title and draft.
  Show one Retry and then the refusal.
- Let a different decision win first.
  Close the row and retry.
  Show the stale answer without an Open button.
- Leave the reason empty.
  Close the row and retry.
  Show the field message with an Open button.

The script restores the server file after each case.
It then runs both original browser checks.

## What we saw

The original page had zero Retry buttons after collapse.
The first change kept Retry but lost the next answer.
It also drew the draft after the server removed the row.
Two render tests failed before the fix.

The new view reads the existing form states.
A hidden form can show one status.
A missing row has no title, id or draft on the page.
A row hidden only by search still has its open form.
Success shows in the updated row.

The four fault checks and both normal tasks passed.
The package and app tests passed on a fresh install.
A final answer with no available action can stay
until the page reloads.
Reading every form can redraw the page on each edit.
We did not measure the cost.
