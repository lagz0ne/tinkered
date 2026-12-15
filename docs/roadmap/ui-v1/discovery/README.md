# UI keeps the state of an interaction

Duke's model fits the private worklist.
A person can start a task in one view and finish in another.
The app must keep the same scope, the place that holds the state.

[Follow a move from the board to the other tab.](https://tldraw.tini.works/r/7dce1ad253b64146bba4a17d8552abed)

## Who owns what

- **The app chooses how to talk.**
  The two business apps install a session, a guard,
  RPC and a watch on the revision.
  A change makes the tab read its rows again.
  The board can use a SharedWorker or a WebSocket server.
  These are choices per app.
- **The app sets the rules.**
  The repair service lets Ben assign a repair.
  Only the chosen technician can start it.
  The server checks again at the write.
  It saves the change and its receipt together.
- **UI holds the work in progress.**
  The [worklist](../../../../packages/ui/src/index.ts)
  joins a form, a collection and an action.
  It takes three operations from the app.
  They read the list, preview fields and submit a change.
  A draft, its version, a pending write and a retry
  can all live without a view.
- **The view connects events to operations.**
  The [React view](../../../../packages/ui/src/view.tsx)
  reads with `useData` and acts with `useRun`.
  It owns focus, hover and motion.
  The bundled view uses the package sheet.
  A different view can bring its own styles.
  The [inspector](../../../../packages/ui/src/inspect.ts)
  can read controls in the three bundled views.
  It cannot see a custom view's local state.

This is a test for where state goes.
If switching views must keep a choice,
make it readable without a view.
If the choice changes a record or a right,
the app must check it where it writes.

## Where the canvas falls short

In the [board trial](../nested/README.md),
`apps/cloud/src/bridge.ts` computes the lanes.
Its `project` operation draws a pending move right away.
The two hosts use the same task rules.

But `apps/cloud/cmds/client.tsx` still keeps the group,
parent, open task and delete prompt in React.
It also opens the connection and starts a move.
A second view would need to copy those steps.
The board proves the shared write path.
It does not prove a reusable canvas.

Try one move in two views before adding an export.
Keep the group, parent and open target in the app capsule.
Put the move in one app operation.
Make both the board and a list call it.
Switch views during a save and check the same pending move.
Keep drag coordinates, zoom and animation in each view.

A [React Flow view](https://reactflow.dev/api-reference/react-flow)
could draw a task as a node and turn a drop into that move.
Use `onNodeDragStop` for the drop.
The host still has to send changes to the other tabs.
A free layout with saved positions and links needs new app data.
We have only tried moves between groups.

## What the next parts need

Fable and the lead checked the [first list](../RESEARCH.md).
These are candidates, with no new public names.

- **Command.** Read the actions the server gave this row.
  A button, key, menu or agent could start the same draft.
  Starting must never send.
  A tag with `on` can describe a fixed fact for a tool.
  It cannot tell who may assign this repair now.
- **Confirm.** Keep what the person saw.
  [Ben reviews Ivy, then the draft changes to Jay.](https://tldraw.tini.works/r/a5ae01a92d75401ea58ea5ac5d93a07d)
  Sending by target alone writes Jay.
  The test checked the draft stamp and version first.
  That caught the edit.
  The package has no confirmation step yet.
  A real prompt must also check the target and any changed terms.
  Only an explicit choice may move a draft to a new version.
- **Feedback.** Read the form even after leaving the row.
  We lost a reply after the write in both apps.
  Retry finished with one receipt for the action.
  The notice went away.
  A history that lasts after closing the form needs app records.
- **Table.** Try a window, the part of the list loaded now.
  A local search kept the draft on screen.
  A read limited to one row hid the other draft.
  Send answered `withdrawn` even though the row still existed.
  Test [paged reads](../../../decisions/0195-a-window-read-loads-in-pages.md)
  with a way to check one row outside the page.
  Never show saved row details after loss of access.
- **Upload.** A file control and a file value both failed
  the current contract. A text reference passed.
  Try a repair photo with cancel and retry.
  Check who may use it and when an unused photo goes away.
- **Sign-in and tools.** The app owns the session.
  Test a session change with a draft open.
  Give a tool the same allowed choices the view has.
  Keep record ids and draft values out of the screen report.

## Repeat the checks

Run the [packed check](../packed/README.md).
Set `run` to the folder it prints.
From the repo root run this command.

```sh
bash docs/roadmap/ui-v1/discovery/check.sh "$run"
```

The script copies each app and adds the same
[test file](discovery.test.ts.txt) to both copies.
Each app already has a sample from the packed check.
The script updates the graph in each copy for the extra test.
The tests use real app operations and SQLite in memory.
They cut a read down to one row to stand in for a page.
They use the UI package without a browser.
The file check only tests the contract.
No file goes to a server.
