# 0201 A built resource's promise says it is settled

Date: 2026-12-12. Status: accepted (Duke,
2026-12-12 13:13 UTC, option A).
Adds to: ADR 0032 (resources suspend) and
ADR 0044 (async is a build detail).
From: GitHub #126.

## Context

An async resource resolves to its promise, also
after the build has settled (ADR 0032, 0044).
`useResource` hands that promise to React's
`use()`.

React cannot ask a promise if it has settled.
So `use()` suspends once on each promise it has
not seen, even a settled one. A sync render
then commits the Suspense fallback. React holds
the content until 300 ms after a fallback.

So a page that loaded its resource in the route
loader was still blank for 300 ms. A probe in
Chromium on main `6bc8113a`, a resource with a
20 ms async build, in ms after the click:

```text
loader awaits it, useResource:  view at 329
the same, with this decision:   view at 24
React alone, a sync update:     view at 303
the same, with this decision:   view at 1
```

Tinker adds no timer. The 300 ms is React's.

## Precedent

React's own thenable fields. `use()` reads
`status` on the promise first:

- `"fulfilled"`: it returns `value`, with no
  suspend.
- `"rejected"`: it throws `reason`.
- no `status`: React sets `"pending"`, waits,
  and then writes these same fields itself.

A library that hands React a promise can set
the fields, so React sees a settled promise as
settled. Ours is simpler: Core settles each
build in one place.

## Decision

1. When an async build fulfils, Core sets
   `status: "fulfilled"` and `value` on the
   build's promise.
2. When it rejects, Core sets
   `status: "rejected"` and `reason`.
3. The promise stays the same object, so `===`
   holds (ADR 0032). It gains fields and loses
   none.
4. Core reads these fields nowhere. They are
   for the host that renders.
5. A new build is a new promise. It has no
   `status` until it settles.
6. `@tinkered/react` does not change. It keeps
   no cache and no state of its own (ADR 0030).
7. No new public name, and no change to a
   public type.

## Consequences

- `useResource` on a built resource renders at
  once: no fallback, no 300 ms.
- A page can load a resource in its route
  loader and read it with `useResource`.
- A build that is not settled suspends, as
  before.
- A rejected build throws to the error
  boundary with no fallback first.
- Core costs 38 B more in each entry, measured:
  24,343 of 24,684 B, and 35,274 of 35,513 B.
- With the two lines, 1,581 Core tests and 145
  React tests passed.
- Core now knows one convention of React. It
  is two fields on a promise that Core already
  owns, and any host may read them.

## Not decided here

- `useResource(handle, { suspense: false })`
  on a built resource still renders `pending`
  once, then `success`.
- A helper that loads a resource before a
  render. The route loader does it today.

## Options considered

- **B: words only.** A skill line: return the
  value from the route loader and read loader
  data. It costs 0 B. Each app must know it,
  and `useResource` after a preload stays
  blank for 300 ms. That shape still works
  beside this decision.
- **The adapter marks the promise.** It sees
  the promise first in the render, which is too
  late: `use()` has no settled promise to read.
- **A cache in the adapter.** ADR 0030 and 0032
  refuse it: a second copy goes stale.
