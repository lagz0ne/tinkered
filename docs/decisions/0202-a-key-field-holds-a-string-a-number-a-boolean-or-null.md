# 0202 A key field holds a string, a number, a boolean or null

Date: 2026-12-12. Status: accepted (Duke,
2026-12-12 13:56 UTC, option C).
Changes: ADR 0135 decision 3 and ADR 0150
decision 4 (what a key field holds).
Adds to: ADR 0138 decision 5 (what a key
refuses).
From: GitHub #129.

## What the user said

- 13:22: "Is that due to the lenient of type,
  we should make good use of null, and
  undefined and boolean to be strongly
  distinguise".
- 13:56: "#129: C".

## Context

A key was a string, or a flat object of
strings and finite numbers (ADR 0135, 0138).
Core writes a key as text: the fields sorted,
then JSON.

A reporter got a boolean into a key, and a
view never loaded. Probes on main `6bc8113a`
showed three rules in three places:

- **A keyed cell.** The type refuses a boolean
  field. By a cast it works as a key.
- **A remote read.** By a cast, the check on
  the wire refuses the ask. The list stays
  empty. Only `board.status` shows a fault.
- **A keyed resource.** The config type takes
  a `tag<boolean>`. The run time raises
  `InvalidKey`.

Two more, by a cast or by an optional field:

- A key that is a bare `true` reads as `{}`.
- `where({ project: undefined })` compiles,
  since each field of a part is optional. It
  raises nothing. Read from the code, not run.

So the rule refused values the text can carry.
It let through one value the text cannot carry.

## Precedent

- **JSON.** `true`, `"true"`, `null` and `1`
  are four texts. It has no `undefined`: an
  object loses the field, a list gets `null`.
- **TanStack Query** (the model of ADR 0135).
  It writes a key as JSON with sorted fields,
  so a boolean and `null` are their own
  values. It reads an `undefined` field as a
  missing field. Ours is stricter there.
- **ADR 0138, decision 5.** `NaN` and
  `Infinity` are refused, because JSON writes
  both as `null`. `undefined` has the same
  fault.
- **IndexedDB** refuses a boolean key. Its
  keys have an order. Ours are only equal or
  not, so we do not follow it.

## Decision

1. A key is a string, or a flat object. Each
   field holds a string, a finite number, a
   boolean or `null`.
2. Each value is its own. `true` is not
   `"true"`. `null` is not `"null"`. `false`
   is not `0`. `1` is not `"1"`, as before.
3. `undefined` in a field of a key or of a
   part raises `InvalidKey`, with the field's
   name.
4. A key that is no string and no object
   raises `InvalidKey`, with `field: ""`.
5. A number that is not finite still raises
   `InvalidKey` (ADR 0138).
6. One rule in three places: a keyed cell
   (its key, `of`, `where` and a window), the
   ask of a remote read on the wire, and the
   config of a keyed resource.
7. `where` still means equal (ADR 0136).
   `where({ owner: null })` reads each member
   whose key holds `owner: null`.
8. No new public name. The type `Data.Key`
   takes the two new kinds of value.

```ts
const open = tasks.where({ done: false });
const free = tasks.where({ owner: null });

tasks.where({ project: undefined });
// InvalidKey { label: "tasks",
//              field: "project" }
```

## Consequences

- A boolean or `null` in a key needs no cast,
  in a cell and over the wire.
- A keyed resource with a `tag<boolean>`
  config builds one entry for each value.
- A part with an `undefined` field is loud.
  An app that passed one while a value loaded
  now gets `InvalidKey`. It reads the part
  once it has the value.
- A server on an older Core refuses an ask
  with a boolean or `null`. The part then
  shows a fault.
- Core costs more, measured in the lead's
  trial: 29 B with no rpc (24,334 of
  24,684 B) and 40 B with rpc (35,276 of
  35,513 B).
- In that trial 1,584 Core tests and 145
  React tests passed. One Core test pins the
  old rule, and changes.
- The data skill says "a key holds no
  boolean" since 0.44.0. The card rewrites
  that line.

## Not decided here

- A date, a bigint, a list or an object in a
  key field. The type refuses them.
- The config type of a keyed resource takes
  any tag. A tag of an object still compiles,
  and the run time refuses it.
- An order of keys (ADR 0135, open).

## Options considered

- **A: refuse a boolean in each place.** It
  costs 10 B. The error is loud, but an app
  must write `"on"` and `"off"`, and
  `undefined` stays quiet.
- **Words only.** 0.44.0 says a key holds no
  boolean. The remote read keeps its empty
  list.
