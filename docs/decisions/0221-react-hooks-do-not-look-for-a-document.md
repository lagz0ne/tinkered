# 0221 React hooks do not look for a document

Accepted by Duke on 2026-12-23 (option 1).

## The need

`@tinkered/react` read `typeof document` once.
No document meant a server render: a hook read
its value and kept no subscription.

A native window has no document either. So a
view there drew once and stayed on its first
value. We saw it in Node with a renderer that
commits, and on an Android phone with One
3.20.1.

## Precedent

React already splits the two cases:

- `useSyncExternalStore` takes a server
  snapshot.
- `react-dom/server` runs no effect and no
  subscription.

So the hooks can run the same code everywhere.

## Options we weighed

1. Delete the check. Picked: no new API.
2. A setter, as TanStack Query's
   `environmentManager.setIsServer`. One more
   API, and easy to forget.
3. A prop on `ScopeProvider`. Explicit, but
   each native entry must write it.

## Decision

- The hooks have one path. They never ask
  where they run.
- Do not bring the check back to save time on
  a server.
- A server render never subscribes. So the
  provider holds each store its views read,
  through the server snapshot. Without it, a
  garbage collection could end a keyed resource
  while a streamed page still used it.
- After `renderToString` the hold ends with the
  render. After a streamed page it ends with the
  next one: React keeps the last page's context.
  Before, an entry stayed until the scope
  closed.

## Cost

A server render of 200 rows (400 hooks) goes
from about 0.15 ms to about 0.26 ms. This is
Bun 1.5 in a cloud container, not the bench
queue. No app of ours renders on a server in
production.

## Proof

`packages/react/tests/no-document.server.test.tsx`
uses a small renderer with no document. Its
three tests were red before the change. The
older server render tests did not change. A new
one collects garbage in the middle of a
streamed page: red without the hold.

Not run: a real GPUIX or React Native window.
