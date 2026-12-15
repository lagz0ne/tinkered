# 0208 Bind UI controls to existing Tinker units

Date: 2026-12-15. Status: proposed.
Builds on ADR 0200.
Duke asked to try bindings before a Form API.

## Why

A user can save from a form or from a toolbar.
Both controls need to see the same pending save.
Each call to React's `useRun` tracks its own run.
Two controls can start two saves.

In `examples/react/form.tsx`, the app already
has a draft, an edit op and a save op.
The app also owns the server call and guard.
Asking for another input schema and another
server install for a form would repeat that work.

## Precedent

HTML lets a button submit a form from outside it.
That is enough when both share an HTML form.
A command in another view can have no form at all.
Use the same public Tinker units there.
As in ADR 0123, the view reads an exported cell.
Only an op changes it.

## Proposed decisions

1. **A field pairs a read with a change op.**
   The app gives the binding a public cell view
   and an op that takes the field value.
   The binding has no copy of the value.
   It gives the view no direct write handle.
   The app decides what an edit means.

2. **One action per shared command.**
   Wrap an existing op once in the app.
   Export a run op and a read of its status.
   Controls use the same action in the same scope.
   Mark it pending before calling the app op.
   Another press while pending returns `busy`.
   It makes no call and leaves status alone.
   A separate scope can still run.
   Direct calls to the app op bypass the binding.
   The server must still enforce its own rules.

3. **Report the run outcome.**
   Start idle.
   Use Core's `settle` to report success,
   failure or cancellation.
   A later press can try again.
   The binding never clears the draft or retries.
   A successful run can still return a business
   refusal as a value.
   The app interprets that value.
   The binding adds no timeout.
   If the scope closes, stop before writing
   to its discarded cell.

4. **The view supplies controls.**
   Bind a form submit or a toolbar click to the
   same run op and read the same status.
   Keep styling, labels and focus in the view.
   The field and action import no framework.
   Test outcomes without a browser.
   Test what users can see in a browser too.

## Scope of the trial

Use one text field and one action without input.
The app save op reads the draft itself.
Use two scopes and remove one control mid-save.
Check a failure and a retry.
Keep the app's own server wiring.
No new server route or UI package export.

This replaces the first proposal for a form
that would define its own contract.
The example in ADR 0209 still belongs to the app.
The class rule in ADR 0200 is a separate decision.

## App example

In the trial, an article capsule exports its title,
edit op and save op.
Bind them once outside the view.

```ts
const title = field(app.title, app.edit)
const publish = action(app.save)
```

Install `publish()` with the app capsule.
Both controls use the same handles.

```tsx
function ToolbarSave() {
  const state = useData(publish.state)
  const save = useRun(publish.run)
  return (
    <button
      type="button"
      disabled={state.status === "pending"}
      onClick={() => save.run()}
    >
      Save
    </button>
  )
}
```

Use the same `publish.run` on form submit.
Use `useData(title.value)` and
`useRun(title.change)` for the input.
The field only pairs handles and checks types.
The action adds the shared pending check.

## Trial chart

```mermaid
stateDiagram-v2
  s0: idle
  s1: pending
  s2: cancelled
  s3: failed
  s4: success
  [*] --> s0
  s0 --> s1: press
  s1 --> s2: settle
  s1 --> s3: settle
  s1 --> s4: settle
  s2 --> s1: press
  s3 --> s1: press
  s4 --> s1: press
```

A second press during a save stays pending.
The chart omits that step.
It models a live scope and counts calls.
It does not promise that a call will end.
The scope close test covers disposal separately.
