# 0188 An install carries what its handle carries

Date: 2026-12-01. Status: built with option A,
the card's pick. Duke 11:23 UTC: "we can slot
all possible to 37". B stays open on the card
until 0.37.0 is out.
Extends: ADR 0057.
Issue: #82.

## Context

The docs reach a unit through its install
(`const pace = throttler(...)`, then
`pace.runner`). ADR 0057 copies each export
onto each install, so that works for a plain
capsule.

It did not work for the two contract capsules:

- A `remoteData` install was a list of two
  installs (the wire and the cells). It had no
  `waves`.
- An rpc install had its calls, but not
  `addresses`.
- `services` read `addresses`, so an install
  there failed the start with a `TypeError`.

So the docs still showed the handle:
`sea.board.waves`, `services: [sea.board]`.

## Precedent

- **ADR 0057.** Each export goes onto the
  handle and each install, the same object.
- **TanStack Query.** A query client and its
  hooks reach one cache. Where a caller gets
  it does not change what it reads.

## Decision

1. A `remoteData` install stays a list of two
   installs, so a scope installs both. The list
   also carries what the handle carries: each
   cell's read view, `faults`, `drop`,
   `invalidate`, `fault`, `part`, `status`,
   `label`, `addresses`, `answer`, `stream`.
   The capsule symbol is not copied: a scope
   reads the list as a list.
2. An rpc capsule exports `fault`, `contracts`,
   `addresses` and `uploads`, so each install
   carries them. `receive` stays on the handle.
3. `services` takes an install or the handle.
   Both give the same addresses and the same
   `answer` and `stream`.
4. The docs reach units through the install:
   `board.waves`, `api["wave.press"]`,
   `services: [board, api]`.

```ts no-check
const board = sea.board({ read: ws.client });
const api = sea.api({ remote: ws.client });
useData(board.waves.where({ room }));
await scope.run(api["wave.press"], { input });
```

## Size

No core byte changed. The size check now reads
each hashed chunk name as its plain name: an
rpc change moved the core count by 3 B through
the rpc chunk's name in the entry. The caps
moved down by what the plain names save
(core 23610 to 23590, with rpc 35232 to
35188), so there is no new room.

## Consequences

- The handle form still works.
- The type of an install now names the members.
