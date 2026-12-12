# issue-editor

The issue title editor: the first ui component's
dialog to change an issue's title.
One editor in one tab.
The spec models its cells, its ops,
and the server's answers to its one call.

It models the [issue editor design](../../roadmap/ui-v1/PROGRESS.md#issue-editor)
on card `ui/issue-form`.
Tests must check the code against the model.
The design follows the template's `issue.move`
(`b5854e44`) and the draft in
`examples/react/form.tsx`.

## Boundaries

In the spec:

- The cells: what is edited (team, issue,
  version), the draft, the save status,
  and the reason a save failed.
- The ops: open, type, submit, close.
  Cancel, Escape and an outside press
  are the one close op.
- The four refusals, each with its block:
  - open while the editor is active;
  - type while closed or saving;
  - submit while closed or saving,
    or with a blank or long title;
  - close while closed or saving.
- The server half: the guard, then the read.
  The answers: saved, stale, gone, refused
  (the guard), failed (a throw or the link).
- Another tab or user changes the issue,
  or deletes it.

Abstract values:

- A title is `ok` (1 to 200 characters
  after trim), `blank` or `long`.
- The version is a flag, `moved`:
  the server's version is not the one
  the editor saw.
- `failed` stands for a throw and for
  a link fault, before or after the write.

## Rules

Both configs: TLC reached 402 states.
0 rules break.

`IssueEditor.cfg` holds the ADR rules:

- **GuardBeforeAccess** — holds.
  [ADR 0200](../../decisions/0200-a-ui-component-is-a-capsule-a-server-half-and-a-view.md)
  d4: the guard is the app's op.
  The server reads the issue only
  after the guard passed.
- **OpenNamesTarget** — holds.
  ADR 0200 d5: to open is an op,
  and a reason is its input.
- **RefusalChangesNothing** — holds.
  ADR 0200 d5: a refusal is an exit.
  A refused op changes no cell.
- **NoOverwrite** — holds.
  [ADR 0048](../../decisions/0048-sync-a-cell-is-the-shared-unit-server-is-the-truth-transport-is-userlands.md)
  d4: a write applies only when its base
  is the server's version.
- **NoSilentRetry** — holds.
  [ADR 0141](../../decisions/0141-a-fault-says-who-spoke.md):
  nothing asks again by itself.
  Once the answer is in, no call is out.
- **FaultShown** — holds.
  ADR 0141, clear exits d1:
  every exit is a value.
  A fault reaches the editor as its reason.
- **NoDeadlock** — holds. From the tool.

`design.cfg` adds the card's design.
No ADR decision states these yet:

- **OneCall** — one call at most,
  only while saving.
- **PendingOwnsEdit** — a save owns
  the draft and the target.
- **SentTitleValid** — only a valid title
  goes out.
- **FaultKeepsDraft** — a fault keeps
  the draft and the target.
- **SavedClears** — saved closes the editor.
- **ClosedIsClear** — a closed editor
  holds nothing.

All hold.

Each rule has teeth.
A copy of the spec broke each change below:

- the server reads before the guard:
  GuardBeforeAccess;
- the server writes a moved issue:
  NoOverwrite;
- a stale answer closes the editor:
  FaultShown;
- a refused close closes:
  RefusalChangesNothing;
- a key changes a saving draft:
  PendingOwnsEdit (`design.cfg`).

## Chart

```mermaid
---
title: "The issue title editor (ADR 0200 d4, d5)"
---
stateDiagram-v2
  state "Legend" as legend {
    lg0: closed
    lg1: editing
    lg2: fault
    lg3: pending
  }
  class lg0 tan
  class lg1 teal
  class lg2 pink
  class lg3 yellow
  s0: Closed
  state "Editing" as s1 {
    s2: Draft
    s3: Draft, shows failed
    s4: Draft, shows refused
    s5: Draft, shows gone
    s6: Draft, shows stale
  }
  state "Saving" as s7 {
    s8: Call sent
    s9: Fault on its way
    s10: Guard passed
    s11: Saved, answer on its way
    [*] --> s8
  }
  [*] --> s0
  s0 --> s2: open an issue's title
  s8 --> s9: a throw or the link fails or the guard refuses
  s8 --> s10: the guard passes
  s9 --> s3: failed comes back
  s10 --> s9: a throw or the link fails or the server finds it gone or the server finds it stale
  s10 --> s11: the server saves
  s9 --> s4: refused comes back
  s11 --> s0: saved: close and clear
  s11 --> s9: a throw or the link fails
  s9 --> s5: gone comes back
  s9 --> s6: stale comes back
  s1 --> s0: cancel, Escape or outside press
  s1 --> s7: submit a valid title
  class s0 tan
  class s2 teal
  class s3 pink
  class s4 pink
  class s5 pink
  class s6 pink
  class s8 yellow
  class s9 yellow
  class s10 yellow
  class s11 yellow
```

The chart draws no step that stays
in one chart state:

- each refusal;
- a key that writes the draft;
- another tab's change or delete.

## Found while modelling

- A link fault after the write shows
  `failed`, but the title was saved.
  A second submit then gets `stale`.
  The draft stays readable.
  To save again, the user closes and opens.
- After `stale` or `gone`, each submit gets
  the same answer.
  Close drops the draft.
  The design keeps no copy across a reopen.
- ADR 0048 d4 reverts a client's sync cell
  on a reject.
  The editor keeps its draft.
  The draft is an op's cell,
  not a sync cell, so d4's write rule
  applies here but its revert does not.

## What the spec leaves out

- The view, focus and Base UI.
- The server's own title check.
  The editor never sends a bad title.
- The list's refresh after a save.
- Two editors, or two tabs on one issue.
- A restored issue after a delete.

## Rerun

```sh
cd docs/states/issue-editor
statechart IssueEditor.tla \
  --config IssueEditor.cfg \
  --view view.ts --out "$(mktemp -d)"
```

Exit 0: every rule holds.
With `--config design.cfg`: exit 0,
the card's design holds too.
