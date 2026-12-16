# 0213 Read a fixed group with useData

Date 2026-12-16. Duke asked for a release after the private trial.

## Context

A row reads its own cell and a shared cell.
Two calls make React check two subscriptions.
A single group lets React check one snapshot.
Core still watches the sources.

## Precedent

React's `useSyncExternalStore` reuses a snapshot while the values stay the same.
A TypeScript tuple keeps the type of each position.

## Decision

1. Accept a fixed tuple of two or more sources.
   Read the sources in order in the held scope (ADR 0144).
   A position may change its key or source.
2. Return a read-only tuple.
   Reuse it when the same readers give the same values under `Object.is`.
   A selector takes the whole tuple.
   Its optional equality function compares selected values.
3. Watch each distinct reader once per group.
   Stop each watch on unmount.
   A batch still follows ADR 0207.
4. Keep writes on the single-cell form.
   On the server, read once without subscribing.
5. The CLI graph follows each source in an inline list.
   Use the unknown mark for a spread or a list held in a variable.

## Example

```tsx
const [n, u] = useData([price, unit]);
```

## Consequences

A group can get a call from each changed source.
It promises a consistent read and no extra batch rule.
The benchmark creates its list in the row during render.
