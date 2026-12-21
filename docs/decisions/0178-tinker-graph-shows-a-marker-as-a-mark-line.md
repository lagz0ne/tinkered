# 0178 `tinker.graph` shows a marker as a mark line

Date: 2026-11-29. Status: accepted (Duke,
2026-11-29 13:36 UTC, option 1).
Adds to: ADR 0161 (the committed graph),
ADR 0177 (a marker is a tag with `on`).
Issue: #97. Page: Tinker Extension Map, v8.

## What the user said

- 11:15: "all current can be shown differently
  on graph via cli".
- 13:36: picked "1: mark line, named by
  declaration".

## Context

A marker is a fact on a unit (ADR 0177).
A tool outside Tinker reads it from the graph.
So the graph must show it, and name it.

A package on npm ships a `.d.ts` file.
There a marker has a type and no code:

```ts
export declare const move:
  Tag.Marker<Move, "operation">;
```

The CLI sees that it is a marker, and its unit
kinds. It cannot see its label.
The one name the code always gives a marker is
its declaration.

## Precedent

- **Java, C#.** An annotation is known by its
  declared name, such as `com.acme.Move`.
  It has no second name as a string.
- **Tinker's view line.** `view
  src/home.tsx#SignIn` names a view by its file
  and its name.

## Decision

1. Each fact of a marker on a unit is one line
   of the graph, after the hook lines:

   ```text
   mark queue.extend @easel/world#move
     table{queue} from{claimed,asked} to{kept}
   mark queue.requests src/marks.ts#state
     value{waiting}
   ```

2. The words are `mark`, the unit's label, then
   where the marker is declared and its name
   there.
   - A marker of a package: the package's name.
   - A marker of the app: the file's path from
     the app's root.
3. The parts are the fact's value.
   - An object gives one part for each key, in
     the order it is written.
   - Any other value gives one `value{…}` part.
   - A value inside a value gives one part for
     each literal, named by its path
     (2026-11-29, from easel's real move table):

     ```text
     from: [{ status: ["open"], live: false }]
     set: { status: "open" }

     from.0.status{open} from.0.live{false}
     set.status{open}
     ```

     The line keeps one level of braces, as
     each line of the graph has. TOML has the
     same form: a dotted key.

   - An empty object gives `set{}`.
   - `as const` and `satisfies` beside a value
     say nothing of the value.
   - A list keeps its order.
   - Text with a space, a brace or a comma is in
     quotes.
   - A value that is not a literal gives `?`.
     The line is a fact, never a guess.
4. The whole line is the line's name. So a unit
   may carry one marker twice. A changed value
   is two findings: the new line is not in the
   file, and the old line is not in the code.
5. A plain tag's fact gives no line.
6. An app with no marker gets no change in its
   file. The format stays 3.
7. No graph rule reads a mark line.

## Options considered

- **Name it by label.** The label would have to
  be in the marker's type, as a third type
  argument. The author would write it twice.
- **JSON only.** No line in the file. A marker
  change would not show in the committed graph.

## Consequences

- The name in the graph is not the span's
  attribute. The span has the label.
- A marker that moves to another file, or gets
  another name, changes each of its lines.
- A helper that makes the fact elsewhere gives
  no line: the call must be in the unit's
  `tags`, in a list written in place.
- The types of the package must be in the
  program, as for any import.
