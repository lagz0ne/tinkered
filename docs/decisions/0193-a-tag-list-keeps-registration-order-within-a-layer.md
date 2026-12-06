# 0193 A tag list keeps registration order within a layer

Date: 2026-12-06. Status: accepted (Duke,
2026-12-06 23:43 UTC).
Amends: ADR 0036 (`tag.all` "nearest-first").
Issue: #114.

## What the user said

Duke, 2026-12-06 23:43 UTC: "The tag list
nearest first of actually for the closest
layer first, within a layer, it should retain
the order of registration. Layer here as in at
primitive, to session, to namespace then to
scope. The goal is to retain overriding".

## Context

- `tag.all` read the layers nearest first. In
  one layer, it read the bindings last first.
- So a list key gave its items in reverse:
  `host({ items: [a, b, c] })` gave `c, b, a`.
- The `core/messaging` skill said "in the cmd's
  order". A reporter reversed the list by hand.
- The order of a list has a meaning: guards
  (the cheap one first), listeners, the tools a
  model sees.

## Precedent

- Hono `use`, Express middleware and an OTel
  processor list run in the order written.
- CSS: the nearest rule wins, and rules of one
  sheet keep their source order.

## Decision

1. `tag.all` reads the layers nearest first:
   the call, the session, the namespace, then
   the scope.
2. Within one layer, it reads the bindings in
   the order they were bound.
3. A list key gives its items in the call's
   order.
4. A single read (`required`, `optional`, a
   plain `depends`) is unchanged: the nearest
   layer wins, and in a layer the last binding
   wins. A later binding still overrides.

## Consequences

- A break for code that reversed a list by
  hand. The release note says so.
- No new name. Seven tests change their order,
  and one test pins #114.
