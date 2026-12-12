# issue-editor

The issue title editor: the first ui component's
dialog to change an issue's title.
One editor in one tab.
The spec models its cells, its ops,
the editor's call to the save rpc,
and the server half's answers.

It models the [issue editor design](../../roadmap/ui-v1/PROGRESS.md#issue-editor)
on card `ui/issue-form`.
Tests must check the code against the model.
The design follows the template's `issue.move`
(`b5854e44`) and the draft in
`examples/react/form.tsx`.

Its rules come from proposed ADR 0203
(the issue editor), d1 to d5,
and from ADR 0200 d4 and d5 and ADR 0141.
ADR 0203 is not accepted yet.

## Boundaries

In the spec:

- The cells: what is edited (team, issue,
  base version), the draft, the save status,
  and the fault of the last save.
  The fault is a cell of its own,
  apart from an op's input.
- The ops and their input:
  - open, input "edit" and the issue;
  - type, one write per key;
  - submit;
  - close, input cancel, Escape or an
    outside press.
- The four refusals, each with its block:
  - open while the editor is active;
  - type while closed or saving;
  - submit while closed or saving,
    or with a blank or long title;
  - close while closed or saving.
- The client's call: it leaves, or it
  cannot leave; its answer comes back,
  or its reply is lost; the 30 s deadline.
- The server half, in two slots:
  - `now`: the editor's current call;
  - `late`: a call the client gave up on.
    Each runs the guard, then the read.
- Another tab or user saves the issue,
  or deletes it.

Abstract values:

- A title is `ok` (1 to 200 characters
  after trim), `blank` or `long`.
- A version is a flag per base, `behind`:
  the server's version is not the base
  that call or editor holds.
  A write moves the version past every base.
- Time is one 30 s timer on `ctx.clock`:
  it runs, then it is due.
- `sends` counts the editor's calls to the
  save rpc, not packets.
  Core may renew once inside one call after
  `refused` (`callOver` in
  `packages/core/src/rpc-protocol.ts`).
  That stays one call here.

Fairness: time moves on, a due deadline
fires, a built call leaves, and an answer
that arrived is read.
Nothing assumes that the server answers.

### Bounded, not modelled

- At most one late call.
  When the client gives up on a second call
  while one is still late, the older one dies.
- One issue, one tab, one editor.
- A deleted issue does not come back.
- The version check and write form one step.
  The model cannot see an `await` between them.
  Test competing saves on both kinds of cell.

## Faults

The editor shows one of 7 faults.
Each keeps the draft and the target.

- `stale`, `gone`: the op's own answers.
  Nothing was written.
- `refused`: the app's guard said no.
  Nothing was read.
- `invalid`: the server said the input
  is wrong. Nothing was written.
- `missing`: no one serves the call.
  Nothing ran.
- `unsent`: the call never left.
  Nothing ran.
- `unconfirmed`: the editor cannot tell
  if the server saved.
  This includes a deadline before the call
  left, or a fault after the write.

How each ADR 0141 fault maps:

- `refused` (server) → `refused`.
- `invalid` (server) → `invalid`.
- `decode` (server): before the op runs
  → `invalid`.
- `missing` (server) → `missing`.
- `failed` (server): a throw in the op,
  maybe after the write → `unconfirmed`.
- `encode` (server): after the write
  → `unconfirmed`.
- `encode` (local, `sent: false`)
  → `unsent`.
- `invalid` (local, `sent: false`)
  → `unsent`.
- `link`, `sent: false` → `unsent`.
- `link`, `sent: true` → `unconfirmed`.
- `decode` (local, `sent: true`):
  the server ran it → `unconfirmed`.
- `failed` (local, a throw in the client):
  Core cannot say if the call left
  → `unconfirmed`. It has no step of its own:
  HonestFault allows `unconfirmed`
  whether or not the call left.
- The 30 s deadline, before or after the
  call left → `unconfirmed`.

So a server answer is never `unsent`.
A reply lost after the server saved
is `unconfirmed`, never `unsent`.

## Rules

`IssueEditor.cfg` (`Late = TRUE`):
TLC reached 3,484 states.
0 rules break.

- **OpenNamesTarget** — holds.
  ADR 0200 d5, 0203 d1.
  An open editor names its issue.
- **RefusalChangesNothing** — holds.
  ADR 0200 d5, 0203 d1.
  A refused op changes no cell.
- **ClearsOnlySavedOrClose** — holds.
  0203 d1. Only a confirmed save or an
  idle close clears the draft.
- **OneCall** — holds. 0203 d2.
  One pending call, only while pending.
- **PendingOwnsEdit** — holds. 0203 d2.
  A pending save owns the draft and target.
- **SentTitleValid** — holds. 0203 d2.
  Only a valid, trimmed title goes out.
- **OneSendPerSubmit** — holds.
  0203 d2, ADR 0141.
  One call per submit, also while pending.
- **BaseOnlyAtOpen** — holds. 0203 d2.
  The editor's base changes only at open.
- **StaleSeen** — holds. 0203 d2.
  After stale, no submit before the next
  open can save.
- **GuardBeforeAccess** — holds.
  ADR 0200 d4, 0203 d3.
  The guard runs before the op reads.
- **NoOverwrite** — holds. 0203 d3.
  A write lands only on its own base.
- **FaultKeepsDraft** — holds. 0203 d4.
- **HonestFault** — holds. 0203 d4.
  A fault but `unconfirmed` means no write.
  `unsent` means nothing left.
- **PendingEnds** — holds. 0203 d5.
  A save ends, even if the server
  never answers.
- **LateReplyIgnored** — holds. 0203 d5.
  A late reply changes no cell,
  also after a new submit.
- **NoDeadlock** — holds. From the tool.
  It alone cannot show that a save ends:
  a refusal is always possible.

## Chart

The chart comes from `chart.cfg`
(`Late = FALSE`): a call the client gives up
dies at once. TLC reached 277 states there.
All the rules above hold there too.

The full model has more than 500 states,
so the tool draws no chart for it.
The late slot changes no chart state.
Both state graphs, read through `view.ts`,
give the same 37 arrows (state pair and
action), and no other.

```mermaid
---
title: "The issue title editor"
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
    s3: Draft, shows unsent
    s4: Draft, shows unconfirmed
    s5: Draft, shows invalid
    s6: Draft, shows missing
    s7: Draft, shows refused
    s8: Draft, shows gone
    s9: Draft, shows stale
  }
  state "Saving" as s10 {
    s11: Not sent yet
    s12: Call sent
    s13: Reply on its way
    s14: Guard passed
    [*] --> s11
  }
  [*] --> s0
  s0 --> s2: open: edit an issue's title
  s11 --> s3: the call cannot leave
  s11 --> s12: the call leaves
  s12 --> s13: the server finds the input invalid or no one serves the call or the guard refuses
  s12 --> s4: the reply is lost
  s12 --> s14: the guard passes
  s13 --> s4: the reply is lost or unconfirmed comes back
  s13 --> s5: invalid comes back
  s13 --> s6: missing comes back
  s13 --> s7: refused comes back
  s14 --> s4: the reply is lost
  s14 --> s13: the op throws or the server saves or the server finds it gone or the server finds it stale
  s13 --> s0: saved: close and clear
  s13 --> s8: gone comes back
  s13 --> s9: stale comes back
  s1 --> s0: close: cancel, Escape or outside press
  s1 --> s10: submit a valid title
  s10 --> s4: the deadline ends the wait
  class s0 tan
  class s2 teal
  class s3 pink
  class s4 pink
  class s5 pink
  class s6 pink
  class s7 pink
  class s8 pink
  class s9 pink
  class s11 yellow
  class s12 yellow
  class s13 yellow
  class s14 yellow
```

The chart draws no step that stays
in one chart state:

- each refusal;
- a key that writes the draft;
- 30 s pass;
- the server cannot encode the reply after
  the write: the answer turns `failed`
  in "Reply on its way";
- each step of a late call: its guard,
  its read or write, its reply ignored,
  or its death;
- another tab saves or deletes the issue.

## Witness

`witness.cfg` must exit 1.
Its path shows a new save while an older
call hangs on the server:

1. Open, submit; the call leaves.
2. The reply is lost: unconfirmed.
3. Submit again; the call leaves.
4. The guard passes; the server saves.

The old call is still in `wire`.
Open and submit wait for nothing on the
server, so close and open also work here.
The path does not show them.

## Broken copies

Each change below, on a copy of the spec
with `IssueEditor.cfg`, exits 1 on its rule:

- the client calls again by itself:
  OneSendPerSubmit;
- no deadline, a stalled server:
  PendingEnds;
- stale adopts the server's version:
  StaleSeen, BaseOnlyAtOpen;
- a lost reply shows `unsent`:
  HonestFault;
- a server `failed` shows `unsent`:
  HonestFault;
- a late reply reaches the new session:
  LateReplyIgnored;
- close forgets the base and stale:
  BaseOnlyAtOpen.

## Found while modelling

- A late call can still save after the
  user reopened. Its base can match the
  new base, so the server takes it.
  The new save then gets `stale`.
- After `stale` or `gone`, each submit gets
  the same answer until a new open.
  Close drops the draft.

## What the spec leaves out

- The view, focus and Base UI.
- The list's refresh after a save.
- Core's renew inside one call.
- Each item under "Bounded, not modelled".

## Rerun

```sh
cd docs/states/issue-editor
statechart IssueEditor.tla \
  --config IssueEditor.cfg \
  --view view.ts --out "$(mktemp -d)"
statechart IssueEditor.tla \
  --config chart.cfg \
  --view view.ts --out "$(mktemp -d)"
statechart IssueEditor.tla \
  --config witness.cfg \
  --view view.ts --out "$(mktemp -d)"
```

- `IssueEditor.cfg`: exit 0, no chart.
- `chart.cfg`: exit 0, writes `chart.mmd`.
- `witness.cfg`: exit 1, the path above.

If the view cannot draw a broken path
(exit 2, a loop the chart cannot show),
run again without `--view view.ts`.
