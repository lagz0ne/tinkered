# React

React is a thin host. It reads cells and runs
operations. It holds no state and no effect of its
own.

## The root

```tsx
const app = createScope({ capsules });
createRoot(el).render(
  <ScopeProvider scope={app}>
    <App />
  </ScopeProvider>,
);
```

- Pass the scope as `createScope` gives it.
  React mounts while the capsules start.
- The provider waits for `ready` with React's
  `use`. A `<Suspense>` above shows its fallback.
- Do not `await app.ready` before `render`. The
  page then waits for each start before React
  begins.

## Read and act

```tsx
function Board({ room }: { room: string }) {
  const list = useData(sea.board.waves.where({ room }));
  const press = useRun(sea.api["wave.press"]);
  return list.map((w) => (
    <Tile key={w.id} wave={w} onPress={press.run} />
  ));
}
```

- `useData(cell)` re-renders when that cell
  changes.
- `useRun(op)` gives `run`, `data` and
  `error`.

## A native window

The hooks need no `document`. The same views work
with another React renderer, such as GPUIX, One,
React Native or Ink. Only the elements change.

## Banned

- `useState`, `useReducer`: a cell holds state.
- `useEffect`: a resource holds the effect.
- `fetch`, `WebSocket`: the rpc client is the
  only wire.

`bun run check` fails on each one.
