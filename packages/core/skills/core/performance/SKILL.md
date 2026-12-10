---
name: performance
description: >
  Use when you add a library, a schema or a
  route to a Tinker app, when the page or a
  cmd starts slow, when a far user waits for
  the first screen, or a check prints
  tinker/budget. Loads a heavy library on
  first use through a resource, by side; puts
  the first data in the HTML; opens the
  socket early.
metadata:
  purpose: >
    Keep the page and each cmd small at start:
    a library loads when an action needs it,
    schemas use zod/mini; a server loads at
    start. The first screen waits for no
    socket.
  type: sub-skill
  library: '@tinkered/core'
  library_version: '0.41.0'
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
- easel (#107) put its menu library
  (`@base-ui/react/menu`) behind a resource:
  start JS 277.4 KB to 235 KB gzip. A plain
  trigger shows until the code comes.
- Test trap: after a click, wait for the
  result. The code can come after the click.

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

## A contract's schemas load with its feature

A root installs each rpc capsule at
`createScope`. So a feature's contract file is
in the start code, with its schemas. Cut what
the contract imports, not the graph: it holds
keys, types, and one stand-in per schema. The
feature's own file fills each stand-in.

```ts
import { rpc } from "@tinkered/core";
import type { Data } from "@tinkered/core";
import { z } from "zod/mini";

// src/late.ts: once per app
export const late = <T>(label: string) => {
  let real: Data.Schema<T> | undefined;
  const standIn: Data.Schema<T> = {
    "~standard": {
      version: 1,
      vendor: "late",
      validate: (value) => {
        const message = `${label}: not loaded`;
        return real
          ? real["~standard"].validate(value)
          : { issues: [{ message }] };
      },
    },
  };
  const fill = (schema: Data.Schema<T>) => {
    real = schema;
  };
  return Object.assign(standIn, { fill });
};

// src/bugs/contract.ts: keys and types only
type Report = { title: string };
type Saved = { id: string };
export const reportIn = late<Report>("bugs.report.in");
export const reportOut = late<Saved>("bugs.report.out");
export const bugsApi = rpc({
  "bugs.report": { input: reportIn, output: reportOut },
});

// src/bugs/schemas.ts: the real schemas
reportIn.fill(
  z.object({ title: z.string().check(z.minLength(1)) }),
);
reportOut.fill(z.object({ id: z.string() }));
```

`late` runs at import, before any scope
exists, so it is no operation. Name it in
`tinker.json`, or `tinker/plain` flags it:

```json
{ "plain": { "entries": { "src/late.ts": {
  "late": "Builds a schema at import."
} } } }
```

The page and a cmd load `schemas.ts` one way:
a resource whose whole factory is the import
(ADR 0107). The feature exports it. Each
operation that calls the contract depends on
it.

```ts no-check
// src/bugs/index.ts
export const bugSchemas = resource({
  label: "bugs.schemas",
  factory: () => import("./schemas"),
});

const report = operation({
  label: "bugs.report.send",
  input: z.string(),
  depends: {
    schemas: bugSchemas,
    send: bugsApi["bugs.report"],
  },
  run: ({ send }, { input }) =>
    send.run({ input: { title: input } }),
});

export const bugs = capsule({
  label: "bugs",
  exports: { api: bugsApi, schemas: bugSchemas, report },
});
```

- The first run waits for the import. The
  trace shows it as its own span,
  `bugs.schemas`. Later runs reuse it.
- `tinker graph` prints the edge on the
  operation: `bugs.report.send` has
  `uses{bugs.schemas}`.
- The call op `bugs.report` has no edge to
  `bugs.schemas`. A component that runs it
  with no operation of its own reads
  `useResource(bugSchemas)` first.
- A call before the load fails with
  `DataValidationFailed`. Its issue names the
  stand-in, and nothing is sent.
- A test that calls the contract directly
  resolves `bugSchemas` first.
- `fill` takes only a schema of the
  stand-in's type: no cast.
- A schema that start code uses stays real: a
  cell the first screen reads, a call at
  start.
- Server: import `./schemas` at the top, as in
  "Pick by side".
- The capsule stays in the root at
  `createScope`. The cut is in what the
  contract imports, not in the graph.
- Measured, one contract of 13 keys alone
  (gzip): 1,964 B with its schemas, about
  600 B with keys only.
- Prior art: tRPC's client imports only the
  router's type. ts-rest ships the schemas to
  both sides.

A key with a `bytes` field: `rpc()` reads its
limits from `input.shape` at define. So that
key's stand-in carries a `shape` with the
marked field:

```ts no-check
const file = bytes(late<RpcBody>("bugs.pic.file"), {
  max: 1 << 20,
});
const picIn = Object.assign(late<Pic>("bugs.pic.in"), {
  shape: { file },
});
```

Wrong: `import "./schemas"` in the page module
that loads later. It works, but the graph and
the trace do not show the load, and no call
waits for it.

## Measure one page load as one trace

Find the slow step before you change code.

- Send one span `page.load` for each load.
  Its children: the document (`dns`,
  `connect`, `tls`, `firstByte`, `download`),
  each file, the parse, and the app start.
- End it at an app mark: the first screen is
  shown.
- Send it in idle time
  (`requestIdleCallback`), not on the hot path.
- Read the route when the page loads, not when
  the span goes. The user can click on before
  it goes.
- Use the trace of a real, far user. A browser
  on the server host shows other costs.

easel (#107), a user at 250 to 400 ms round
trip: a route answered in 5 ms, a socket ask
in 2 ms. The wire was the cost, not the server.

## Put the first data in the HTML

A far user waits for the socket. The page
waits for no socket if the HTML holds the
first answers. The socket keeps the data live
after that. Prior art: TanStack Query
`dehydrate`/`hydrate`, Remix loaders, Meteor
fast-render.

easel (#107): a canvas page opened in 1.2 to
1.3 s, not 4.9 s. The home page showed in 0.5
to 1.0 s, not 4.7 s.

Server:

- Answer the page's asks through the same
  guards as the socket. Do not write a second
  read path.
- A capsule loads `transport.protocol` at
  start, keeps `protocol.routesOf(...)`, and
  calls `protocol.answer(...)` for each ask.
- Keep only the `ok` replies. A refused part
  is left out.
- Run it in the session of the request
  (`transport.request`), so the cookie guard
  applies.
- Write the replies in
  `<script type="application/json">`, with
  `<` escaped.
- Send `cache-control: no-store`: the data is
  for one user.

Browser: a link capsule wraps `ws.client` and
exports `{ call, watch }`
(`transport.Call`, `transport.Watch`). A board
takes it as `read`, an rpc as `remote`. The
board does not change.

- Key each reply by the address and the
  value, with the object keys sorted.
- `call`: a reply from the page answers once,
  with no network. Each other call goes to
  `ws.client`.
- `watch` of a part from the page: push the
  ask signal at once, then start the inner
  watch.
- Put in the HTML each page that people land
  on, and the next common step. easel put each
  page of a canvas in: about 260 B a frame,
  and a page switch needs no socket.

A board can take the first data itself:
`board({ read, initial })` (data skill,
"Start from the page's HTML"). Keep the link
when the app owns it, or when a page switch
must read from the HTML too.

## Open the socket early

On a far link, a socket open took 1.2 to 2.6 s.
An HTTP first byte took 0.3 to 0.8 s.

- Nothing that the first screen needs waits
  for the socket.
- Each part that is not in the HTML costs 2
  round trips: the server's signal, then the
  ask. A chain of parts pays 2 for each step.
- `ws.client` opens at the first call. Open it
  at the scope's start, or hand it a socket
  that the page head opened:

```ts no-check
ws.client({ url, connect: "eager" });

ws.client({
  url,
  socket: (url) => early ?? new WebSocket(url),
});
```

The `@tinkered/bun` README shows the head
script.

## Render while the scope starts

- Do not wait for `ready` before the first
  render. The React skill shows the root.
- A router context takes the scope as
  `Scope.Starting`, not a union with
  `Scope.Handle`: a union of the two fails to
  call `run` (TS2349).
- On a route that shows its own opening view,
  set `pendingMs: 0, pendingMinMs: 0`. The
  default hold cost easel 500 ms.

## A heavy page loads as its own document

A client move from a light page to a heavy
page reads each part on the socket, one after
the other (easel: 3.3 s). A TanStack Router
link with `reloadDocument` loads the heavy
page with its data in the HTML.

- Test: a document load in the vitest browser
  frame breaks the run. Block it with
  `history.block({ blockerFn })`.

## Schemas

Write schemas with `zod/mini` (ADR 0181). The
rpc skill shows how a chain maps to a call. A
contract a feature loads later: see "A
contract's schemas load with its feature".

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

### HIGH: the first screen waits for the socket

Wrong: the first page reads its parts over a
socket that opens at the first call.

Right: put the first answers in the HTML, and
open the socket at the scope's start. See "Put
the first data in the HTML" and "Open the
socket early".

Check: the `page.load` trace of a far user
shows no socket wait before the app mark.

## Completion

- A heavy library in page or cmd code sits
  behind a resource with `import()`.
- No value import of it is left in page or cmd
  code: `import type` only.
- Server code imports it at the top.
- A contract that a feature loads later holds
  keys and stand-ins. Each operation that calls
  it depends on its schemas resource.
- `tinker check` prints no `tinker/budget`.
- The first screen of each landing page reads
  its data from the HTML.
