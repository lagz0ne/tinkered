# @tinkered/react

React is a host adapter: it connects an app's Core graph to mounted views.
The app declares the graph; this package binds reads, actions, and view lifetime.
See the [package roles](../../docs/best-practices.md#give-the-package-a-job).

A thin React binding for [`@tinkered/core`](../core). It is **not a store** — core already owns
state, reactivity, lifetime, and observability. This package only _subscribes_ and _provides_: it
adds no store, no cache, no reducer, no query-key ([ADR 0030](../../docs/decisions/0030-react-is-a-thin-adapter-not-a-store.md)).

- **Reactive reads** → `useSyncExternalStore` over a cell's `watch`/`get`.
- **Scope provision** → the core `Handle` rides on React Context; the nearest one wins.
- **Any renderer** → the hooks do not need a `document`: a view in a native window draws again on a write
  ([ADR 0221](../../docs/decisions/0221-react-hooks-do-not-look-for-a-document.md)).
- **Async** → a resource suspends while it builds (`use()` + `<Suspense>`); a built one renders at once.
  Operations are imperative (a mutation).

## Install

```bash
bun add @tinkered/core @tinkered/react
```

On Node 22.18 or later, with npm:

```bash
npm install @tinkered/core @tinkered/react
```

Each release also attaches tarballs to its
GitHub release; the
[changelog](../../CHANGELOG.md) lists them.

## Preact

The hooks also run on Preact 11 in a page
([ADR 0225](../../docs/decisions/0225-tinkered-react-runs-on-preact.md)).
In our apps that makes the start code about 56 KB
smaller (gzip). Most app code does not change.
Add `preact` and set the alias in `vite.config.ts`:

```ts
resolve: {
  alias: {
    react: "preact/compat",
    "react-dom": "preact/compat",
  },
},
```

- Put a `<Suspense>` above each view that waits,
  also above a `ScopeProvider` whose scope still
  starts. With none, Preact throws.
- During a wait Preact shows the fallback, never
  the old view.
- Preact has no `Activity`.
- With TanStack Router and `defaultPendingMinMs: 0`
  a page can freeze. Draw in a task:
  `options.debounceRendering = setTimeout`
  ([ADR 0228](../../docs/decisions/0228-the-site-draws-with-preact.md)).
- A click in a portal does not reach the React
  parent. A popover in a Radix dialog needs
  `modal`, or a click in it closes the dialog.
- `autoFocus` works once in the life of a page.
  Focus the field from its `ref`.
- Keep React for a native window.

## 60-second example

`examples/react/basic.tsx` is a cast-free example. The shape:

```tsx
const count = data({ label: "count", initial: 0 });
const profile = resource({
  label: "profile",
  factory: () => Promise.resolve({ name: "Ada" }),
});

function Counter() {
  const value = useData(count);
  const control = useController(count);
  const increment = () => control.update((n) => n + 1);
  return <button onClick={increment}>count {value}</button>;
}

function ProfileCard() {
  return <p>{useResource(profile).name}</p>;
}

function App() {
  return (
    <ScopeProvider create={createScope}>
      <Counter />
      <Suspense fallback={<p>loading…</p>}>
        <ProfileCard />
      </Suspense>
    </ScopeProvider>
  );
}
```

## The seam

- `ScopeProvider` supplies an app-owned scope with `scope={handle}`.
  Its `create` form owns the scope and closes it on unmount.
  A new `scope` value mounts the subtree again (ADR 0144).
- A root given `capsules` is a starting handle (Core ADR 0128).
  The provider waits for its `ready` with React's `use`.
  A `<Suspense>` above shows its fallback until start ends.
  A failed start reaches the nearest error boundary.
  In `create` form it renders nothing until start ends.
- `SessionProvider` opens a child session for its subtree.
  Unmount force-closes that session.
  Writes stay in the session.
- `useScope` returns the nearest Core handle.
  Without a provider, it raises `NoProvider`.
- `useData(cell)` reads a cell and follows its changes.
  A selector reads part of its value.
- `useData(cell, { writable: true })` returns the value and a setter.
- `useData(total({ viewer }))` reads a keyed Core `resource`.
  Each reader of the same config gets the same value, so it needs no `useMemo`.
- `useController` supplies writes without subscribing the component.
- `useResource` reads a built resource.
  An async build suspends until it settles; failures reach the error boundary.
  A settled build renders at once, with no fallback (ADR 0201).
  So a route loader can await `scope.resolve(handle)`, and the view reads it with no fallback.
- `useResource(handle, { suspense: false })` returns local query state.
  It includes `status`, `data`, `error`, and `refetch`.
- `useRun` runs an operation and reports the latest result.
  It supplies `run`, `runAsync`, `reset`, and result callbacks.
- `useRelease` resets a cell or releases a resource.
- `useSpans` reads the scope's span history when observation is on.
- `isError` checks errors from this package.

## Read several values together

Pass a fixed list of at least two sources.
The result is a read-only tuple in the same order.
Keep the same number of sources at each call.
A position can change its cell or key.

```tsx
const [price, unit] = useData([priceCell, unitCell]);
const label = useData(
  [priceCell, unitCell],
  ([n, u]) => n.toFixed(2) + u,
);
```

The selector takes the whole tuple.
An optional third argument compares two selected values.
One React subscription watches the group.
Core still watches each distinct source.
Use a single cell for a writable pair.
Write the list inside the call so the CLI graph can see each read.

## Project keys and reset

Declare a namespace once and reuse its identity.
Use an explicit key when the scope belongs to the app:

```tsx
const project42 = namespace();
const draft = data({ label: "draft", initial: "" });
const profile = resource({
  label: "profile",
  target: "namespace",
  factory: () => ({ name: "Ada" }),
});

function ProjectTools() {
  const reset = useRelease(project42);
  const resetField = () => reset(draft);
  const query = useResource(profile, {
    ns: project42,
    suspense: false,
  });
  return (
    <>
      <button onClick={resetField}>Reset field</button>
      <button onClick={query.refetch}>Refresh</button>
    </>
  );
}
```

`useResource` accepts `ns` with either suspense mode.
The key selects both the read and its refetch.
Changing that option selects the new key on the next render.
`useRelease(key)` selects only the reset key.
An explicit key wins over an inherited session key.

Inside `SessionProvider`, omitted hook keys use its saved namespace head.
A child session inherits that key unless its own `options.ns` replaces it.
Reads still follow Core's full namespace chain.
Reset clears only the chain's first key.
A read may then expose a fallback value or reuse a fallback resource.
Refetch never clears fallback keys to force a new build.

A scope resource is shared across keys.
Reset and refetch still use Core's broad release for that resource.
With no known key, the hooks keep their existing broad release behavior.
Core handles do not expose their ambient namespace.
React cannot infer a key from an app-owned scope alone.
Use explicit hook keys or `SessionProvider` options in that case.
An independent `ScopeProvider` clears any outer React namespace key.

## Form and route lifetimes

A namespace is a reusable key.
Its session owns the temporary state and resources.
Use nested sessions for a route and its form:

```tsx
<ScopeProvider create={createScope}>
  <SessionProvider key="42" options={{ ns: project42 }}>
    <SessionProvider key="form:1">
      <ProjectTools />
    </SessionProvider>
  </SessionProvider>
</ScopeProvider>
```

Inside the form, `useRelease()` resets one field in its session.
Other fields and the form's session stay live.
Change the form key to discard all of that form's local state.
Unmount the route to close its form and route sessions.
Both actions stop owned work and clean session resources.
Returning with the same namespace key starts fresh session state.
Namespace resources remain owned by the root and can be reused.

Session options apply when the session is created.
Changing them for the same parent does not change a live session's reset key.
Remount the provider to apply new options.
Reset callbacks and cell controllers stay stable on ordinary renders.
An explicit resource controller is reused while scope, resource, and key stay the same.

## Testing

Behavior tests only, at the `src/index.ts` seam, in **vitest browser mode** (real chromium via
Playwright — [ADR 0033](../../docs/decisions/0033-react-tests-run-in-vitest-browser-mode.md)); no
mocks, no sleeps. Presets flow through `createScope({ presets })` in a `create`-mode provider — no
test-only API.

Tests import `@tinkered/core` from its **built** `dist`, so build core first. From the workspace root:

```bash
pnpm --filter @tinkered/core run build
vp run -r test
```

## Promises

This appendix states each behaviour the seam tests pin, one line per promise, grouped by hook.
`node tools/jev/promises.mjs react` is its check: every seam-test title names a line below.

### ScopeProvider

- The subtree uses the exact app-owned scope, which the provider never closes.
- Under StrictMode, create mode leaks no scope and never exposes a closed one.
- Under StrictMode inside Suspense, create mode keeps one root and one session once the data loads.
- A created scope stays open while its view waits, and closes when the view goes away.
- A new scope on the provider mounts its subtree again.
- A new starting root on the provider shows that root's values.
- An Activity hide closes the created scope; a show renders only with a fresh one.

### useScope

- useScope, useResource, useRelease, and SessionProvider used with no provider raise NoProvider.

### useData

- A controller write re-renders a separate reader.
- A selector with an options object applies its isEqual.
- An isEqual of always-true never re-renders on cell updates.
- useData with only isEqual reads the raw value.
- The view re-renders only when the selected slice changes.
- A kept slice survives a raw change and two parent re-renders.
- A stable object selector without isEqual keeps its result identity across a parent re-render.
- A new inline selector after a parent re-render shows its output and still follows the cell.
- A swapped-in isEqual applies from the next render.
- A custom isEqual suppresses re-render for a new slice it treats as equal.
- The writable setter keeps its identity across a cell update.
- Reading through a new scope shows the new scope's value.
- Reads a cell and re-renders when it is set externally.
- A render after the scope closed raises Disposed.
- A scope that closes before useData subscribes reports no error.
- useData keeps each written value when the scope closes before it subscribes.
- A where read keeps its value when its keyed cell already has a watcher at the close.
- A keyed resource read keeps its value when another reader holds its entry at the close.
- useData with no provider raises NoProvider.
- An unchanged object value keeps its identity across a parent re-render.
- A write after unmount neither updates the removed subtree nor breaks the still-open scope.
- A component reads a keyed resource, keeps its reference across renders, and follows a write.
- Under StrictMode, a keyed resource read builds its entry once.
- A new config leaves the old entry.
- A new cell with an inline selector shows and follows that cell.
- A server render gives a pair for writable options alone.
- A server render keeps a keyed resource until its late parts are done.
- A renderer with no document draws again when an operation writes a cell.

### useResource

- A parent render keeps the local query handle when its state did not change.

- A rejected build is not rebuilt on the Suspense retry: the original error shows, one build.
- A re-render while pending reuses one build: the factory runs once and Suspense still resolves.
- resolve() hands back one stable promise per owner, while pending and after settle.
- A build that settled before the render shows its value in the first commit, with no fallback.
- A build that rejected before the render reaches the error boundary with no fallback.
- A query reports its status through one flag at a time.
- An async query with no value leaves pending when it succeeds.
- suspense:false renders pending then success without a Suspense boundary.
- A synchronous build reports success at once with suspense:false.
- With suspense:false, a synchronous failure stays local and refetch can rebuild it.
- A renderer with no document shows a local resource read when its build settles.
- Reading through a new scope builds in the new scope.
- A synchronous build commits on the first flushed render with no suspend.
- The hook returns the exact instance core cached for the owner.
- Builds dropped by refetch that settle after the newest one never replace its result.

### Capsule components

- A component a capsule exports renders from the handle, bound to the capsule's own cells.
- The exported component keeps each session's data apart.
- The exported component raises CapsuleMissing through the exported cell it reads.

### useRun

- A parent render keeps the run handle when no run changed.
- StrictMode keeps the run from its replayed effect mount.
- A cancelled run rejects with the caller's exact reason.
- A renderer with no document shows the state of a run.

- Normal calls and omitted callbacks report no host error.
- runAsync keeps the operation value when onSuccess throws.
- run reports an onSuccess error through the global error event.
- Callback errors are reported and still allow onSettled to run.
  runAsync keeps the operation value or failure.

- A failing operation stays in error state and does not throw to an error boundary.
- A handled operation panic stays in error state and the root closes successfully.
- Switching providers clears the previous run state.
- Switching providers mounts the view again: the old run fires its callbacks but never shows.
- Switching operations drops late results and callbacks from the old operation.
- Reset from a success clears status, data, and error.
- Reset from an error clears status, data, and error.
- A run from before reset never overwrites a newer run that settled after it.
- Reset during operation startup keeps idle when the old run finishes.
- Reset during a pending run drops the late result: state stays idle.
- Switching the operation runs the new one, not the stale one.
- Switching the operation rebinds runAsync to the new one.
- A synchronous operation renders and commits success once without pending.
- runAsync returns the value or rejects with the failure while state tracks both.
- Only the latest run publishes: a stale earlier run that settles later is dropped.
- A run with only onSettled reports success without onSuccess.
- A run with only onSettled reports failure without onError.
- A run with empty options resolves runAsync without callbacks.
- onError and onSettled fire with the failure and the call.
- A run that settles while an Activity hides the view shows its result when shown again.

### SessionProvider

- A data write under a session stays local and does not reach the parent scope.
- Switching the parent scope never exposes the old session, even if the old parent is closed.
- A session-target resource is one instance per SessionProvider; siblings are distinct.
- A scope-target resource is the same instance across sibling sessions.
- An Activity hide closes the session; a show renders only with a fresh one.

### Namespace reset

- A session refetch keeps sibling and default namespace resources.
- An explicit field reset keeps sibling and default values at the same owner.
- Explicit resource reads and refetch follow the current key on an app-owned scope.
- A nested session inherits its parent's reset key.
- An inner session's explicit key replaces its parent's reset key.
- An explicit reset key overrides the React session's key.
- Changing session options without remounting keeps the live reset key.
- A chain refetch clears its head and reuses its fallback.
- A named session can still refetch a shared scope resource.
- An explicit reset key still releases a shared scope resource.
- A reset follows a new explicit key without remounting.
- An independent borrowed scope clears an outer session's reset key.
- An independent owned scope clears an outer session's reset key.
- A field reset keeps the form owner, other fields, and hook identities.
- A keyed form reset cancels its work and keeps the route alive.
- Leaving a route cleans its form and returning reuses the project key.

### isError

- isError matches a NoProvider error from this package.
- isError rejects a plain error without the asked kind.
- isError rejects values that are not errors.

## Decisions & vocabulary

[ADR 0030–0033, 0125](../../docs/decisions/) and the React section of the
[glossary](../../docs/glossary.md).
