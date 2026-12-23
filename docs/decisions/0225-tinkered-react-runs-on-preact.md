# 0225 `@tinkered/react` runs on Preact

Asked by Duke on 2026-12-23: "How about replace
with preact".

## The need

An app's first page is mostly libraries. In our
three apps React is the biggest one.

Preact 11 has the same names in
`preact/compat`. With an alias in the bundler,
the start code of our apps is a third smaller:

- Hedl: 176 to 120 KB (gzip).
- acountee: 164 to 107 KB.
- omarchy-mail, its web page: 176 to 119 KB.

On one point Tinker failed. A `SessionProvider`
inside a `<Suspense>` loaded its data again and
again, without end.

## The cause

React and Preact hide a waiting view in two
ways:

- React keeps the passive effects of a view that
  a `<Suspense>` hides.
- Preact runs the cleanup of each effect, and
  runs the effect again when the view shows.

Our provider closed its session in that cleanup.
So the view opened a new session, its data
loaded, the view hid, and so on.

## Precedent

Both libraries call `componentWillUnmount` of a
class when its view goes away. Preact does not
call it for a view that only waits.

## Decision

1. A provider that owns its scope or session
   closes it when its view is gone, not when an
   effect is cleaned. A small class component,
   `Presence`, knows the difference. No new API.
2. With React nothing changes: a removed view, or
   one that an `Activity` hides, closes its
   session as before (ADR 0031).
3. The page tests of `@tinkered/react` run twice:
   on React and on Preact. The second run is the
   project `preact` in `vitest.config.ts`, so CI
   and the push hook run both.
4. A test of something that Preact does not do
   has the tag `react`. The Preact run skips it.
   Do not tag a test to hide a fault of ours.
5. An app that uses Preact sets the alias itself.
   Tinker does not depend on Preact.

## What differs on Preact

The 16 tagged tests are about these points.

- **`Activity`.** Preact has none.
- **StrictMode.** Preact does not mount twice.
- **The old view during a wait.** React can keep
  the old view on the page (`startTransition`).
  Preact always shows the fallback, until each
  wait it saw has ended. To drop a wait, give the
  `<Suspense>` a `key`.
- **Memory.** Preact holds a waiting view until
  its promise settles, also after the view is
  gone. It holds the first `create` function of a
  provider while the provider is mounted.

Four more, with no tagged test:

- **A wait with no `<Suspense>` above** is an
  error. React waits with an empty page. A
  provider with a starting scope waits, so put a
  `<Suspense>` above it.
- **A keyed resource that is itself async**, read
  with `use(useData(item({ id })))`. When a
  second view under the same `<Suspense>` waits,
  the first one leaves its entry and builds it
  again. Two such views can do that to each other
  without end. Give each its own `<Suspense>`.
  None of our apps reads one like this.
- **Events in a portal.** React sends an event to
  the parent in the component tree. Preact sends
  it to the parent on the page. In acountee, a
  click in a Radix popover then closed the drawer
  that holds it. `modal` on the popover fixes it,
  as on Radix's own select.
- **`autoFocus`.** React focuses the field each
  time it shows. Preact only sets the attribute,
  and a browser follows it once in the life of a
  page. In omarchy-mail, the command list had no
  focus the second time. Focus from the `ref`.

## Not in

- A page that a server draws: not tested on
  Preact.
- A native window (GPUIX, React Native): its
  renderer needs React.

## Proof

- [The release model](../states/session-provider/README.md#release-after-cleanup):
  5 states, 0 breaks. The old rule breaks it in
  three steps.
- `packages/react/tests`: 172 of 172 page tests
  pass on React, and 156 on Preact, with 16
  tagged. Two were red on Preact without the
  change: "control: without StrictMode the same
  tree is stable after one build" and "a created
  scope stays open while its view waits, and
  closes when the view goes away".
