# 0177 A marker is a tag with `on`

Date: 2026-11-29. Status: accepted (Duke,
2026-11-29 12:27 UTC, option A).
Adds to: ADR 0129 (a unit tag is a fact).
Issue: #97. Page: Tinker Extension Map, v6.

## What the user said

- 11:15: "What if we add a marker, and those can
  be added via tag, so techinically, all current
  can be shown differently on graph via cli".
- 11:24: "Special marker and it will get special
  treatment. That comes from core as a special
  note and that'll support further extension
  operation so it will be much more controlled".
- 11:35: "Want to discover more on option C".
- 12:27: picked "A: an option of tag".

## Context

A package outside `@tinkered/*` wants its own
facts on a unit (#97). easel's world wants each
operation to name its move in a move table.
A tool then reads the fact from the code, and a
hook reads it in a run.

ADR 0129 gave the carrier: a unit tag.
It is a fact on an `operation`, a `resource` or a
`data`. It goes on the span. A run hook reads it
as `event.op.tags`.

But a plain tag has no control.
The same tag binds on a scope, fills a slot, and
sits on any unit kind.
A tool cannot tell a fact from a binding.

## Precedent

- **Java `@Target`.** It "marks another
  annotation to restrict what kind of Java
  elements the annotation can be applied to".
- **C# `AttributeUsage`.** It names the targets
  of an attribute class.
- **Rust tool attributes** (RFC 2103).
  The compiler allows `#[rustfmt::skip]` and does
  not check what is in it. The tool owns it.

Where ours is simpler: there is no retention
rule and no repeat rule. A marker is always a
fact at run time, and a unit may carry two.

## Decision

1. A marker is a tag made with `on`.
   `on` lists the unit kinds that take its fact:
   `"operation"`, `"resource"`, `"data"`.
2. There is no new export. `tag` gains one
   overload. At run time a marker is a tag: the
   run does not read `on`. Core grows by 0 B.
3. The types hold the control.
   - A unit takes a marker's fact only when `on`
     names its kind.
   - No scope, session, call, namespace or
     capsule takes it in `tags`.
   - A marker has no `required`, `optional`,
     `all` or `controller`. So no `depends` and
     no capsule `config` takes it.
   - A marker has no `default` and no `secret`.
4. A plain tag's fact still fits each unit, as
   ADR 0129 says.
5. A hook finds the fact by identity:
   `each.tag === marker`.
6. The package that makes a marker owns it.
   An app imports it from that package.

```ts
// the outside package
export const move = tag<Move, "operation">({
  label: "world.move",
  on: ["operation"],
});

// the app
export const extend = operation({
  label: "queue.extend",
  tags: [move({ table: "queue", to: "kept" })],
  run: () => ({ kind: "kept" as const }),
});
```

## Options considered

- **B: a new `marker()` export.** The same types.
  It costs 18 B, and Core is at its size cap.
- **C: one `mark(kind, value)` and a typed list**
  that packages fill by declaration merging.
  It gives one checked list of kinds, and two
  packages with one kind fail in `tsc`.
  It costs 20 B and two new names.
  Probe: project files `tinkered/plans/extend/c/`.

## Consequences

- TypeScript does not infer the unit kind when
  the value type is written. The author writes
  both: `tag<Move, "operation">(…)`.
  With `parse`, it infers both.
- `tag<Move>({ label, on: [...] })` is a type
  error. So `on` and the type never disagree.
- Two packages can make markers with one label.
  No check sees it. The span attribute of the
  second one wins.
- The control is in the types only.
  Plain JavaScript gets none.
- `Tag.Bindings` now refuses a marker's fact.
  Code that passes a unit's `tags` to a scope
  must hold plain tags only.
- The CLI does not print a marker yet.
  That is the next decision of #97.
