# 0198 A lazy module names what it takes

Date: 2026-12-11. Status: accepted (Duke,
2026-12-11 05:53 UTC, option A).
Replaces: rule 10 of ADR 0107 (the shape of a
lazy module).
Adds: a check for rules 8 to 10 of ADR 0107.

## What the user said

Duke, 2026-12-11, on outside functions that
come through `depends`: "with this, is also
very good to control the package size".
Then: "we need to be very aware of treeshaking
issue, if we do it wrong, then might be
there's none to be shaken off".

## Context

Rule 10 of ADR 0107 fixed the shape of a lazy
module. Its whole factory is the `import()`,
and its value is the module namespace.

A bundler keeps an export only when an import
names it. A namespace handed on as a value
names none, so the bundler keeps them all.

Measured on main `42bed4ba`: `vp build`
(vite-plus 1.0.0), minified, gzip, the size of
the library's chunk.

- `drizzle-orm`, the names `eq` and `sql`:
  3,239 B by name, 13,198 B in the rule 10
  shape.
- `zod/mini`, the names `object` and
  `string`: 4,244 B by name, 81,394 B in the
  rule 10 shape.

The bundler follows a few exact spellings, not
the meaning. For `zod/mini`:

Shaken, about 4,240 B:

- `const { a, b } = await import("lib")`;
- the same with a rename, `{ a: x }`;
- `.then(({ a, b }) => …)`, and
  `.then((m) => … m.a …)`;
- two sites that each take their own names;
- an own file with `import * as z` that
  exports `z.a`;
- a wrapper over the names, once taken.

The whole library, about 81,400 B:

- `const m = await import("lib")`, then
  `m.a`, or `const { a } = m` one line later;
- a rest in the pattern, `{ a, ...rest }`;
- the names as strings, through a helper;
- the namespace handed on, and the body takes
  the names: the operation of ADR 0107;
- an own file with `export * from "lib"`;
- one such site anywhere in the build. Every
  other site then pays for the whole library.

A static `import * as z` is shaken for `z.a`.
It is not for `const { a } = z` or `z[name]`.

The precedent is the usual pair. A lint rule
holds the shape of an import (ESLint
`no-restricted-imports`, `import/no-namespace`).
A size limit holds the result (`tinker/budget`,
ADR 0183).

## Decision

1. A lazy module of an outside module has
   exactly this shape. It replaces rule 10 of
   ADR 0107.

   ```ts
   export const drizzleOrm = resource({
     label: "module:drizzle-orm",
     target: "scope",
     factory: async () => {
       const { eq, sql } =
         await import("drizzle-orm");
       return { eq, sql };
     },
   });
   ```

   - No deps, a literal path, two statements.
     The factory is an arrow, a function or a
     method.
   - The first takes names from the awaited
     `import()`, in one object pattern.
   - An item of the pattern is a name, or
     `default: name`. No rest, no default
     value, no pattern inside.
   - The second returns those names, each
     once, in one object.

2. Its value is that object. The names are
   the workspace's whole use of the library,
   in one place: rule 9 of ADR 0107 stays.
3. A lazy module of an own module keeps the
   shape of ADR 0107: the whole factory is the
   `import()`. The app owns what that file
   exports.
4. `tinker check` gets the rule
   `tinker/module`. It reads unit bodies by
   syntax, in the files `tinker/plain` reads.
   A finding is one of:
   - a resource whose factory imports an
     outside module in any other shape;
   - `import()`, `require` or `createRequire`
     in any other unit body (rule 8);
   - a second lazy module for one path in the
     app (rule 9).

   For the rule, own is what `tinker/plain`
   calls app code: a relative path, `~/`, `@/`
   and `@tinkered/core`. Every other path is
   outside (added at landing, 2026-12-11).

5. The way out is a gap row (`tinker/gap`).
   Example: a library the app uses as a whole,
   such as the TypeScript API.
6. `tinker/plain` reads a library that comes
   through the new shape as it reads the old
   one: `x.f({...})`, `const { f } = x`,
   `new x.C({...})`.
7. A test in `@tinkered/cli` builds the shape
   of decision 1 and the shape of rule 10 with
   Vite. It fails when the first keeps an
   export it did not name. It also fails when
   the second stops keeping one: then this
   decision is read again. The list of
   spellings is the bundler's, and an upgrade
   can change it.
8. No Core change. A span for one call stays
   by hand: `ctx.obs.child(name, fn)`.

## Not decided here

- The check of rule 7 of ADR 0107: a unit body
  names no import from an outside module. It
  needs a plan for the code apps have today.
- The names of the functions an operation
  takes from a lazy module, in `tinker.graph`.
- A lazy module that loads at start, from a
  static import by name. Rule 7 forbids it
  today.

## Consequences

- An operation reads as before:
  `const { eq, sql } = orm`.
- A name the app starts to use is one more
  name in the lazy module. Review sees it.
- A lazy module still makes its body async
  (ADR 0044). Deps still build before the
  body.
- The shape cannot shake what the library
  ties together. `zod` by name is 22,176 B
  where `zod/mini` is 4,240 B (ADR 0181).
  `tinker/budget` shows that.
- The site has four resources in the old
  shape. The card moves them.
- The `marked` example of the performance
  skill imports inside a larger factory. The
  card splits it.

## Options considered

- **Core wraps each call of a dep in a span.**
  Not now. A wrapper sees calls, not work: the
  work of a query builder is at the awaited
  end of the chain. OpenTelemetry wraps one
  chosen function per library for that
  reason. Count the `obs.child` calls written
  by hand first.
- **A helper that takes the names as
  strings.** It keeps the whole library.
- **Allow every spelling that is shaken
  today.** One spelling is easier to check and
  to teach.
- **Teach the shape in a skill only.** The
  most natural spelling, `m.a` after the
  await, keeps the whole library. A rule holds
  where a skill does not.
