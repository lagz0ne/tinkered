# session-provider

A session's life binds to its React subtree
([ADR 0031](../../decisions/0031-session-lifetime-binds-to-react-subtree.md)).

The spec: a `SessionProvider` inside `<Suspense>`,
under StrictMode.
The child calls `useResource(r)`;
`r` is an async `target: "session"` resource.
It describes commit `3ff6778` (release 0.28.0),
`packages/react/src/index.ts`.

Two configs:

- `SessionProvider.cfg` — StrictMode on.
  `chart.mmd`.
- `nostrict.cfg` — StrictMode off.
  `chart-nostrict.mmd`. All rules hold.

## Rules

TLC reached 16 states (StrictMode on).

- **OneLiveSession** — holds.
  ADR 0031 Decision bullet 2, Consequences bullet 3.
  A mounted provider at rest has one live session,
  the one it holds.
- **ClosedOnce** — holds.
  ADR 0031 Decision bullet 4, Consequences bullet 3.
  Each session is closed at most once.
- **NoLeakAfterUnmount** — holds.
  ADR 0031 Decision bullet 2, Consequences bullet 3.
  After the provider unmounts, no session is live.
- **ReachesStable** — holds, since `52afd886`
  (card `react/strict-session-suspense`).
  ADR 0031 Context and Decision bullet 4,
  [ADR 0124](../../decisions/0124-a-renderable-resource-renders-through-render.md)
  Lifecycle.
  A mounted provider reaches a stable state
  (no build and close loop) while it stays mounted.

## Chart

The chart and the TLC rerun still show the spec
of commit `3ff6778`, before the fix.

```mermaid
---
title: "SessionProvider inside Suspense, under StrictMode"
---
stateDiagram-v2
  state "Legend" as legend {
    lg0: off
    lg1: wait
    lg2: busy
    lg3: Path to the ReachesStable bug
    lg4: Repeats forever, so ReachesStable breaks
  }
  class lg0 tan
  class lg1 yellow
  class lg2 purple
  class lg3 bugPath
  class lg4 repeats
  s0: Not on the page
  s1: Mounted, no session yet
  s2: Session open, StrictMode replays the effect
  s3: New session open, child not drawn yet
  s4: Fallback shows, data loads
  s5: Fallback shows, data loaded
  s6: Child shows, StrictMode replays the effect
  [*] --> s0
  s0 --> s1: the page mounts the provider
  s1 --> s2: the effect opens a session
  s2 --> s3: StrictMode closes the session and opens a new one
  s3 --> s0: the page removes the provider
  s3 --> s4: the child asks for the session's data and suspends
  s4 --> s0: the page removes the provider
  s4 --> s5: the session's data loads
  s5 --> s0: the page removes the provider
  s5 --> s6: the child shows again
  s6 --> s3: StrictMode closes the session and opens a new one
  class s0 tan
  class s0 bugPath
  class s1 purple
  class s1 bugPath
  class s2 purple
  class s2 bugPath
  class s3 purple
  class s3 repeats
  class s4 yellow
  class s4 repeats
  class s5 yellow
  class s5 repeats
  class s6 purple
  class s6 repeats
```

The chart does not draw "the page above re-renders":
it stays in one chart state.

## The bug

Card `react/strict-session-suspense`.
Fixed in `52afd886`.
This part tells the path before the fix.

Tree:

```tsx
<StrictMode>
  <ScopeProvider>
    <Suspense>
      <SessionProvider>
        <Child />
      </SessionProvider>
    </Suspense>
  </ScopeProvider>
</StrictMode>
```

### Path: ReachesStable

1. The page mounts the provider.
   It draws nothing yet.
2. The effect opens session 1.
3. StrictMode closes session 1 and opens session 2.
4. The child asks for session 2's data
   and suspends. The fallback shows.
5. Session 2's data loads.
6. The child shows again.
7. StrictMode closes session 2 and opens session 3.
   React re-runs the effects of content
   that shows again.
8. The child asks for session 3's data
   and suspends. The fallback shows.
9. Session 3's data loads.
10. The child shows again.
11. StrictMode closes session 3 and opens session 4.
    Steps 8 to 11 repeat forever.

Why: the data is per session.
Each reveal makes StrictMode re-run the provider's
effect (`packages/react/src/index.ts:188-199`
at `3ff6778`).
The effect closes the session and opens a new one.
The new session has no data,
so the child suspends again.

## Path test

The test lives in
`packages/react/tests/statechart/session-provider-loop.test.tsx`.
It moved there from `paths/` in `e8c146c6`.

- Duke cut steps 7 to 11 (option A).
  They polled for the loop itself.
- The end rule: at most 2 sessions, 1 build,
  1 live session; none live after unmount.
- Before the fix: it failed with 3 sessions.
- After the fix in `52afd886`: it passes.
- The control (same tree, no StrictMode) passes:
  1 session, 1 build, no leak.
- The fix is in `SessionProvider` in `src/index.ts`.
  A session the child rendered with
  closes one microtask after the cleanup.
  StrictMode's replay on a reveal takes it back.
  A real unmount has no replay, so it closes.
- Since the fix, a session closes one microtask
  after unmount, not inside the cleanup.
  No caller checks the close at once:
  `examples/react/basic.tsx` and the site's
  built copy `apps/site/public/vendor/tinker-react.mjs`.

Run it:

```sh
cd packages/react
pnpm exec vitest run --project browser \
  tests/statechart/session-provider-loop.test.tsx
```

Code notes, not rules:

- Closing a session waits for a build in flight.
  A build that ignores `ctx.signal` keeps the session
  "closing" after unmount.
- `closeScope` does not await,
  so the old session's close ends
  after the new one opens.
  The spec counts a session as closed
  when its close starts.

## What the spec leaves out

- Async close: Core's drain and `onClose` timing.
- Concurrent renders and transitions.
  Only sync updates.
- A parent scope change, `options`, namespaces,
  errors in the build.
- StrictMode's double render (pure here).
  Two or more providers.
- Build abort and rejection:
  a closed session's build is dropped.
- Session slots recycle (2 slots),
  so the graph is finite.

## Rerun

```sh
cd docs/states/session-provider
statechart SessionProvider.tla \
  --config SessionProvider.cfg \
  --view view.ts --out "$(mktemp -d)"
statechart SessionProvider.tla \
  --config nostrict.cfg \
  --view view.ts --out "$(mktemp -d)"
```

Exit 1 with StrictMode on:
the spec still shows commit `3ff6778`,
so 1 rule breaks there.
Exit 0 with StrictMode off.

## Release after cleanup

The [release chart](release.mmd) follows one handle.
ADR 0031 covers created scopes and sessions.
A handle that no child used closes at once.
A replay can take a rendered handle back before it closes.

The model stops before the next render.
It checks that the handle closes once.
It also checks that a queued update keeps no closed handle.
The old update held the handle in React state.
Set `QueuesHandle` to `TRUE` to see that path.
The new update carries only a number.
The browser tests also check nested sessions and Activity.

Preact runs the cleanup also when a `<Suspense>`
hides a view that waits
([ADR 0225](../../decisions/0225-tinkered-react-runs-on-preact.md)).
That view is not gone, so its handle stays open:
the step `Hide`. Rules:

- **OpenWhileWaiting** — holds.
  A handle closes only when its view is gone.
- **ClosesWhenGone** — holds.
  A view that is gone, and that no replay takes
  back, closes its handle.

`ClosesHidden = TRUE` is the code before ADR 0225:
it breaks OpenWhileWaiting in three steps
(Render, Hide, Flush). On a page that is a loop:
the handle closes, the view opens a new one, and
its data loads again.
The checker saw 5 states, 0 breaks (tla-ts
0.0.24). The chart is drawn by hand from them.

```sh
cd docs/states/session-provider
statechart ProviderRelease.tla \
  --config ProviderRelease.cfg \
  --view release.ts --out "$(mktemp -d)"
```
