# 0181 Prefer zod/mini for schemas the page ships

Date: 2026-11-30. Status: accepted (Duke,
2026-11-30 13:35 UTC).

## What the user said

- 13:07: "Zod mini instead of zod to make bundle
  smaller".
- 13:35: "Encourage zod mini, but not enforcing
  incase user other standard schema compat".

## Context

A contract runs on both sides, so its schemas
ship in the page. Classic `zod` puts its
methods on each schema class. A bundler cannot
drop a method, so the page keeps all of them.
That includes the JSON Schema code (17 KB raw
in Hedl), which no page calls.

Core takes any Standard Schema. It has no
schema library of its own.

Measured on the template, page JS, gzip:

- `zod`: 156.9 KB.
- `zod/mini` in page files: 139.9 KB (-10.8%).
- Types and 183 tests green on both.

## Precedent

- **Zod Mini** (zod.dev/packages/mini): the
  same checks as functions, for code where
  bundle size counts.
- **Valibot**: the same functional shape, made
  for tree-shaking.

## Decision

1. Skills, README examples and the template
   write schemas with `zod/mini`.
2. The rpc skill says why, and shows the
   chain-to-call mapping.
3. No lint rule and no check. An app may use
   `zod`, valibot, arktype, or any Standard
   Schema. Core does not change.

## Consequences

- A writer who copies an example gets the
  smaller page.
- An app that mixes `zod` and `zod/mini` in
  its page ships both. The skill says so.
