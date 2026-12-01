---
name: performance
description: >
  Use when you add a library, a schema or a
  route to a Tinker app, or when the page or a
  cmd starts slow, or a check prints
  tinker/budget. Loads a heavy library on
  first use through a resource, by side.
metadata:
  purpose: >
    Keep the page and each cmd small at start:
    a library loads when an action needs it,
    schemas use zod/mini; a server loads at
    start.
  type: sub-skill
  library: '@tinkered/core'
  library_version: '0.36.12'
requires:
  - core
  - operation
sources:
  - 'lagz0ne/tinkered:packages/core/src/main.ts'
---

# Performance

The page and a cmd pay for each library at
start. A server pays once and then serves.
So the page and a cmd load a library when an
action needs it; a server loads it at start.

## Load a heavy library on first use

A library that one action needs goes in a
resource whose factory imports it. The bundler
cuts it into its own file. The page fetches that
file when an operation that depends on the
resource first runs. A scope resource builds
once: later runs reuse it.

```ts no-check
import {
  capsule,
  data,
  operation,
  resource,
} from "@tinkered/core";
import { z } from "zod/mini";

// src/notes/index.ts
const markdown = resource({
  label: "notes.markdown",
  factory: async () => {
    const { marked } = await import("marked");
    return {
      toHtml: (text: string) =>
        marked.parse(text, { async: false }),
    };
  },
});

const html = data({
  label: "notes.html",
  initial: "",
});

const preview = operation({
  label: "notes.preview",
  input: z.string(),
  depends: { markdown, html: html.controller },
  run: async ({ markdown, html }, { input }) => {
    html.set(markdown.toHtml(input));
  },
});

export const notes = capsule({
  label: "notes",
  exports: { markdown, html, preview },
});
```

A test swaps the library with no import:

```ts no-check
const n = notes();
const fake = { toHtml: (s: string) => `<p>${s}</p>` };
const live = await createScope({
  capsules: [n],
  presets: [preset(n.markdown, async () => fake)],
}).ready;
```

- The factory hands back only what the app
  calls. A test then fakes that small shape, with
  no cast.
- The dependency arrives as its value, not a
  promise. An operation with an async dependency
  is async: its `run` returns a promise.
- Measured, page JS first visit (gzip): the
  template with `marked`, 151.7 KB static and
  140.6 KB this way. Hedl's three libraries,
  298.1 KB static and 253.1 KB this way (-15%).
- `import type` from the library is free. One
  value import of it in page code puts it back
  in the start file.
- An operation that runs at start loads the
  library at start. Depend on it only from the
  action that needs it.

## Pick by side

- Page and cmd: load on first use, as above.
  A cmd's `--help` with `typescript` behind a
  resource: 2 CPU samples. With a top import:
  61, all of them loading the library.
- Server: import at the top of the file. The
  cost lands at start, once. Behind a resource
  the first request pays it in its own span.

```ts no-check
// src/notes/index.server.ts
import { marked } from "marked";

const markdown = resource({
  label: "notes.markdown",
  factory: () => ({
    toHtml: (text: string) =>
      marked.parse(text, { async: false }),
  }),
});
```

## Schemas

Write schemas with `zod/mini` (ADR 0181). The
rpc skill shows how a chain maps to a call.

## Common mistakes

### HIGH: a page or cmd over its start budget [tinker/budget]

`tinker check` builds the page, and each cmd
that `budgets` in `tinker.json` lists. It sums
the code that loads at start. A chunk that only
an `import()` reaches does not count.
`cmds/index.html` has 170 KB gzip by default.

Wrong: a heavy library imported at the top of
page or cmd code.

Right: load the biggest package the finding
names on first use, in a resource whose factory
imports it. See "Load a heavy library on first
use". If the start code needs it, set the
entry's own limit in `tinker.json`, with the
reason:

```json
{ "budgets": { "cmds/index.html": {
  "limit": "260 KB",
  "reason": "the editor loads at start"
} } }
```

Check: `tinker check` prints each entry over its
limit, its size, and its 3 biggest packages.

## Completion

- A heavy library in page or cmd code sits
  behind a resource with `import()`.
- No value import of it is left in page or cmd
  code: `import type` only.
- Server code imports it at the top.
- `tinker check` prints no `tinker/budget`.
