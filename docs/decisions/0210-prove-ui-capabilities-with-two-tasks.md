# 0210 Prove UI capabilities with two tasks

Date: 2026-12-15. Status: proposed.
Duke accepted the scope of the proof.
This does not settle a public API.

## Why

A buyer sends a request and gets a decision.
A team reports, assigns and closes a repair.
If the same form and live list serve both jobs,
the app can focus on its rules.

The first experiment missed the plain function rule.
Its code sat outside the paths the CLI checks.
The next proof must check the package and the apps.

## Precedent

[Liveblocks Comments](https://liveblocks.io/docs/products/comments)
includes default views, hooks and parts.
ADR 0200 gives each component a view and two installs.
Here the app joins the units in its feature capsule.
The shared package owns no business records.

## Proposed decisions

1. **One call at a time per form.**
   Mark the form pending before the call.
   Refuse a second press while pending.
   The pending flag tells the truth about the call.
2. **Keep a draft until success.**
   A reply can say done, needs a field, refused or stale.
   Keep the draft on every answer except done.
   A failed link can leave the outcome unknown.
   Keep the draft in that case too.
3. **Retry the same request.**
   An unknown result keeps the same input and id.
   Retry only on an explicit press.
   The server must recognise the id.
4. **The server decides.**
   A preview is advice.
   Recheck the actor and current rules at the write.
   Serve each actor only the rows and actions they may see.
5. **Prove reuse before naming exports.**
   Build requests first.
   Record the shared code and its digest.
   Build repairs with no change to that code.
   Run the CLI on both apps and the package.
   Test each task through its default view.

## Submit chart

The chart covers decisions 1 to 3 for one draft.

```mermaid
stateDiagram-v2
  s0: idle
  s1: pending
  s2: done
  s3: needs
  s4: refused
  s5: stale
  s6: unknown
  [*] --> s0
  s0 --> s1: submit
  s1 --> s2: done
  s1 --> s3: needs
  s1 --> s4: refused
  s1 --> s5: stale
  s1 --> s6: unknown
  s2 --> s0: edit
  s3 --> s0: edit
  s3 --> s1: submit
  s4 --> s0: edit
  s4 --> s1: submit
  s5 --> s0: edit
  s5 --> s1: submit
  s6 --> s1: retry
```
