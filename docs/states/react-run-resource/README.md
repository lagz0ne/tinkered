# react-run-resource

Resources suspend, operations are imperative
([ADR 0032](../../decisions/0032-resources-suspend-operations-are-imperative.md)).
`useData` holds its scope;
a new scope mounts the subtree again
([ADR 0144](../../decisions/0144-usedata-holds-its-scope-a-new-scope-mounts-the-subtree-again.md)).

The hooks in `packages/react/src/index.ts` share no state.
Each has its own spec.

- **UseRun** models one committed `RunOwner`.
  View: `run-view.ts`. Chart: `chart-run.mmd`.
- **UseResource** models the builds from `c9c8817`.
  View: `resource-view.ts`.
  Two configs, one per mode:
  - `UseResource-suspense.cfg` —
    `chart-suspense.mmd` draws it.
  - `UseResource-query.cfg` —
    `chart-query.mmd` draws it.

## UseRun

The spec: one component, async runs only,
at most 2 runs and resets.
A Suspense above it can hide it
and show it again. It can unmount.

### Rules

TLC reached 51 states.
All rules hold.

- **CallbacksFirePerRun** holds.
  ADR 0032 d2
  ("`options.onSuccess/onError/onSettled`
  fire per run").
- **ShownStateIsLatest** — holds,
  since `495e2c29`
  (card `react/use-run-hidden`).
  ADR 0032 d2
  (shaped like react-query's `useMutation`;
  "the outcome lands in state,
  `variables` is the call").
- **NoDeadlock** — holds. From the tool.

A second run while one runs:
the older run's state is dropped,
and its callbacks fire.
Both rules hold on that path.

### Chart

```mermaid
---
title: "useRun: one component, async runs (ADR 0032)"
---
stateDiagram-v2
  state "Legend" as legend {
    lg0: shown
    lg1: hidden
    lg2: gone
  }
  class lg0 blue
  class lg1 tan
  class lg2 purple
  s0: Shown: idle
  s1: Unmounted
  s2: Hidden by Suspense
  s3: Shown: pending
  s4: Unmounted, a run in flight
  s5: Hidden by Suspense, a run in flight
  s6: Shown: success or error
  [*] --> s0
  s0 --> s1: it unmounts
  s0 --> s2: a Suspense above hides it
  s0 --> s3: you run
  s2 --> s0: the layout effect runs (mount or show)
  s2 --> s1: it unmounts
  s3 --> s4: it unmounts
  s3 --> s5: a Suspense above hides it
  s3 --> s6: a run settles
  s3 --> s0: you reset
  s4 --> s1: a run settles
  s5 --> s3: the layout effect runs (mount or show)
  s5 --> s4: it unmounts
  s5 --> s2: a run settles
  s6 --> s1: it unmounts
  s6 --> s2: a Suspense above hides it
  s6 --> s0: you reset
  s6 --> s3: you run
  s0 --> s4: it unmounts
  s0 --> s5: a Suspense above hides it
  s2 --> s6: the layout effect runs (mount or show)
  s5 --> s0: the layout effect runs (mount or show)
  s6 --> s4: it unmounts
  s6 --> s5: a Suspense above hides it
  s5 --> s6: the layout effect runs (mount or show)
  class s0 blue
  class s1 purple
  class s2 tan
  class s3 blue
  class s4 purple
  class s5 tan
  class s6 blue
```

### A switch suspends while a run is pending

The `SuspendedSwitch` step stays in the same state.
The chart skips steps like this.

1. Start a run.
2. Start a switch to another operation.
   The new view suspends.
   React keeps the first view on screen.
3. Finish the run.
   The first view shows the result.
   Its callback fires once.

Before the fix, the second step cleared the callback.
`UseRun-before.cfg` shows that path.
Now React changes the callback when it commits the view.
`packages/react/tests/suspended-switch.test.tsx`
checks the result and the callback.

### Bug 15: a hide and show clears a run to `idle`

Card `react/use-run-hidden` fixes it
(`495e2c29`).
Rule: ShownStateIsLatest.
The text below names the code before the fix.

The fix: `attach` keeps the state.
A detached owner still writes its state,
but calls no React update.
On show, `attach` renders a state
written while it was detached.

On show, `attach` (830) resets
any state that is not `idle`.

#### Path 1: a Suspense hide and show

1. You run: `pending`.
2. A Suspense above hides it.
   Its layout cleanup runs.
3. It shows again.
   `attach` resets the state.
   The status is `idle`, while the run still runs.
   ADR 0032 d2 wants `pending`.

### Bug 16: `onSuccess` is lost

Card `react/use-run-hidden` fixes it
(`495e2c29`).
Rule: CallbacksFirePerRun.
The text below names the code before the fix.

The fix: `finish` calls `notify`
while hidden and after unmount.
An op change drops the old owner's options,
so its callbacks stay off.

`finish` (867) calls `notify`
only while `live`.

#### Path 2: the run ends while hidden

1. You run (`runAsync`).
2. A Suspense above hides it.
3. The run settles.
   `runAsync` gets the value.
   `onSuccess` never fires.
   ADR 0032 d2 wants it to fire.

#### Path 3: the run ends after unmount

1. You run (`runAsync`).
2. It unmounts.
3. The run settles.
   `onSuccess` never fires.

Note for Duke: the doc comment on `useRun` said
a changed provider or op "stops the old owner's
... callback writes".
That is the code's own choice.
In react-query, `useMutation`'s own callbacks
still fire after unmount;
only the per-call ones do not.
The fix keeps it for an op change.
A provider change mounts the subtree again
(ADR 0144 d2), so `useRun` unmounts:
the old run's callbacks now fire.
The test
"switching providers mounts the view again"
says so.
A StrictMode replay is a hide and show,
so it keeps its run now.

## UseResource

The spec: one component, one resource.
A build is sync or async, and may fail.
A failure, then a retry. A refetch.
A scope change mounts it again.

### Rules

TLC reached 34 states (suspense)
and 22 states (query).
All rules hold.

- **FailedBuildSticks** — holds. ADR 0032 d1
  (a rejected build stays until release).
- **FailedNeverHangs** — holds. ADR 0032 d1
  (a retry reuses the rejection,
  never a fallback that hangs).
- **QueryNeverSuspendsOrThrows** — holds.
  ADR 0032 d3.
- **NoOldScopeResult** — holds, but weak.
  ADR 0144 d2.
  The spec copies the observer's cleanup,
  so this check cannot fail.
- **NoDeadlock** — holds. From the tool.

Core's sticky build is copied from the ADR,
not from Core's code.
The tests `use-resource-error`, `use-release`
and `use-resource-query` cover it.
Nothing breaks, so there is no path test.

### Chart: suspense mode

```mermaid
---
title: "useResource: one component, one resource (ADR 0032)"
---
stateDiagram-v2
  state "Legend" as legend {
    lg0: suspense
  }
  class lg0 teal
  s0: Not rendered yet
  s1: Error boundary shows, build failed (kept)
  s2: Value shows
  s3: Fallback shows
  s4: Error boundary shows
  s5: Fallback shows, build failed (kept)
  [*] --> s0
  s0 --> s1: it renders: a new build
  s0 --> s2: it renders: a new build
  s0 --> s3: it renders: a new build
  s1 --> s0: the scope changes: it mounts again
  s1 --> s4: you release (useRelease)
  s2 --> s0: the scope changes: it mounts again
  s3 --> s0: the scope changes: it mounts again
  s3 --> s5: the build fails
  s4 --> s1: you reset the error boundary
  s4 --> s2: you reset the error boundary
  s4 --> s3: you reset the error boundary
  s5 --> s0: the scope changes: it mounts again
  s5 --> s1: React renders it again
  s3 --> s2: React renders it again
  class s0 teal
  class s1 teal
  class s2 teal
  class s3 teal
  class s4 teal
  class s5 teal
```

### Chart: query mode

```mermaid
---
title: "useResource: one component, one resource (ADR 0032)"
---
stateDiagram-v2
  state "Legend" as legend {
    lg0: query
  }
  class lg0 blue
  s0: Not rendered yet
  s1: status error
  s2: status success
  s3: status pending
  [*] --> s0
  s0 --> s1: it renders: a new build
  s0 --> s2: it renders: a new build
  s0 --> s3: it renders: a new build
  s1 --> s0: the scope changes: it mounts again
  s1 --> s2: you refetch: a new build
  s1 --> s3: you refetch: a new build
  s2 --> s1: you refetch: a new build
  s2 --> s0: the scope changes: it mounts again
  s2 --> s3: you refetch: a new build
  s3 --> s1: you refetch: a new build or the build fails
  s3 --> s0: the scope changes: it mounts again
  s3 --> s2: you refetch: a new build or the build resolves
  class s0 blue
  class s1 blue
  class s2 blue
  class s3 blue
```

Steps the charts do not draw:

- "you reset the error boundary"
  on a kept failed build:
  it shows the boundary again.
- "the build resolves" under the fallback:
  the same label until React renders again.

## Path tests

- `use-run-paths.test.tsx` —
  paths 1 to 3,
  now in `packages/react/tests/statechart/`.
  All 3 pass since `495e2c29`.
  They failed before: that showed bugs 15 and 16.

Card `react/use-run-hidden`
moved the file in, without the `.txt`.

Run:

```sh
cd packages/react
pnpm exec vitest run --project browser \
  tests/statechart/use-run-paths.test.tsx \
  tests/suspended-switch.test.tsx
```

## What the specs leave out

- StrictMode replays
  (the same as a hide and show for `attach`).
- Sync runs, `reset` from inside the op,
  a committed change of op.
- Query renders that React throws away.
- Query mode: the one commit of `pending`
  for a build that already settled.
- Two components on one resource; `ns`.

## Rerun

```sh
cd docs/states/react-run-resource
statechart UseRun.tla \
  --config UseRun.cfg \
  --view run-view.ts --out "$(mktemp -d)"
statechart UseResource.tla \
  --config UseResource-suspense.cfg \
  --view resource-view.ts --out "$(mktemp -d)"
statechart UseResource.tla \
  --config UseResource-query.cfg \
  --view resource-view.ts --out "$(mktemp -d)"
```

All three checks exit 0.
To replay the lost callback, replace `UseRun.cfg`
with `UseRun-before.cfg`.
That check exits 1 on `CallbacksFirePerRun`.
