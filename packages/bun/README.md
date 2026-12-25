# @tinkered/bun

The parts of a Tinker app that run on Bun
(ADR 0130).

- `@tinkered/bun`: `serve`, `Bun.serve` as a
  capsule; `run`, the host; `http.server`,
  rpc over HTTP; and `ws.server`, rpc over
  one WebSocket.
- `@tinkered/bun/client`: `http.client` and
  `ws.client`, the browser halves.
- `@tinkered/bun/sql`: `bunSql`, Postgres on
  `Bun.SQL`, with a pool.
- `@tinkered/bun/sqlite`: `bunSqlite`, SQLite
  on `bun:sqlite`.

## Install

```bash
bun add @tinkered/core @tinkered/bun
```

Each release also attaches tarballs to its
GitHub release; the
[changelog](../../CHANGELOG.md) lists them.

## Serve and run

`serve` is a capsule: `Bun.serve` for the
life of the scope (ADR 0132). The cmd gives
it its values; it reads no `process.env`.

```ts
const socket = ws.server({
  path: "/rpc",
  services: [api],
});

export default defineMain(({ env, signal, stdout }) => {
  // `routes` is the template's request table.
  const table = routes({
    stop: signal,
    table: { "GET /api/health": health },
  });

  return createScope({
    signal,
    capsules: [
      serve({
        port: Number(env.PORT ?? 4318),
        pages: { "/*": page },
        websocket: socket,
        handlers: [table],
        stdout,
      }),
      api({ implement }),
      socket,
      table,
    ],
  });
});
```

- `serve` goes first: its start wraps the
  rest, so it listens once all started.
- On close it stops the port first.
  Then it drains, as Go's `Shutdown` does:
  1. Each handler's `close` runs. The
     socket handler ends its watches there.
  2. The calls in flight answer. A new call
     gets 503, and the tab reads it as
     `link`, `sent: false`: nothing ran.
  3. Each socket closes with 1001.
- So a blue/green swap does not wait on an
  open tab. The tab's next call opens a
  new socket.
- `hostname`: the address it listens on,
  such as `127.0.0.1`. Unset, it listens on
  every interface (Bun's `0.0.0.0`). The
  `url` cell names the address.
- `pages`: static files, Bun's own routes.
  Every path no handler takes gets them.
- `websocket`: the one handler with Bun's
  `websocket` (Bun takes one per server).
- `handlers`: asked in order; the first
  `Response` wins.
- `/api/*`, `/rpc` and `/rpc/*` go to the
  handlers; `paths` adds more.
- Each handler reads a body up to its own
  `maxBody`, 1 MiB when unset. Past it,
  `serve` answers 413.
- Before a reply that leaves the body
  unread goes out, `serve` reads the rest
  and drops it (nginx's lingering close).
  So a proxy that is still sending the body
  gets the 413, not a reset and a 502.
- This holds for a handler's reply, and
  for `serve`'s own 404 and 413.
- It reads for up to 30 s. Past that, the
  reply closes the connection.
- A body up to 64 KiB with a `Content-Length`
  within each handler's `maxBody` is not
  counted: the handler gets Bun's own request.
- A handler's `request.signal` aborts when
  the client leaves, body or not.
- `server.requestIP(request)` and
  `server.timeout(request, s)` work in a
  handler, body or not.

A handler is a capsule whose start returns
Bun's own shape, `{ fetch, websocket? }`.
`fetch` gives a `Response`, `null` (it
upgraded the request), or `undefined` (not
its own: the next handler gets it).

`run` runs one cmd. It owns the signals and
the exit code.

```ts
import { run } from "@tinkered/bun";

import main from "./server";

await run(main);
```

- A config error at start exits 78.
- Any other throw at start exits 1.
- A failed root exits 1.
- A signal exits 128 plus its number.

## The socket

The server is a handler: give it to `serve`
as `websocket`.

```ts
const socket = ws.server({
  path: "/rpc",
  services: [api],
});
```

Its `fetch` upgrades the socket's path, then
takes a bytes POST. Each answer:

- `undefined`: not this path;
- `null`: upgraded, Bun owns the request;
- a `Response`: refused (a foreign origin
  gives 403), or the POST's reply.

A bytes POST is for a key with a
bytes field. A POST it refuses before it
reads the body closes the connection. On
`serve`, the rest of the body is read
first.

A client that offers permessage-deflate
gets it (RFC 7692). A frame of 1 KiB or
more goes compressed; a smaller one goes
as is. Browsers and Bun offer it.

Two services with one address fail the start
with `DuplicateAddress`. The fault names both:

```
two boards, each with a cell named "flows":

DuplicateAddress
  address: "flows"
  services: ["approvals.flows", "admin.flows"]
```

- The fix is a rename of one cell.
- `strict: false` lets the first in the list
  win, with a warning at start.

The client:

```ts
import { ws } from "@tinkered/bun/client";

const tab = await createScope({
  capsules: [ws.client({ url: "wss://host/rpc" }), api({ remote: ws.client })],
}).ready;
```

The socket opens at the first call.
Two options change how it opens, and a third
[finds a dead link](#a-link-that-goes-silent):

- `connect: "eager"` opens it at the
  scope's start.
- `socket` makes each socket, in place of
  `new WebSocket(url)`.

The page can open the socket before the
app code loads. The app then takes it:

```ts
// in the page head
window.early = new WebSocket("wss://host/rpc");

// in the app
let early = window.early;
const socket = (url: string) => {
  const s = early ?? new WebSocket(url);
  early = undefined;
  return s;
};

ws.client({ url: "wss://host/rpc", socket });
```

- A socket that still opens is used when it
  opens.
- An open socket is used at once.
- A closed socket is spent: the client asks
  `socket` once more.
- After `reset`, the client asks `socket`
  for a new one.

### A link that goes silent

A phone in a lift loses its network, and no socket
closes. The page waits for TCP, and that can take
almost as long again as the silence. With
`keepAlive`, the page asks the server and drops a
dead link:

```ts
ws.client({
  url: "wss://host/rpc",
  keepAlive: { every: 5000, wait: 1000 },
});
```

- `every`: after this many ms with nothing from the
  server, the client sends a ping.
- `wait`: with still nothing after this many ms, it
  drops the socket.
- Any frame counts, so a busy link sends no ping.
- Its calls and watches then fail as `link`. Remote
  data opens again by itself.
- A socket that does not open in 10 s is dropped too.
- It is off when not given. The server needs no
  change.

How to choose the times:

- A game: `{ every: 1000, wait: 1000 }`.
- A page that is often silent: a longer `every`, such
  as 25,000. Each ping costs a phone some battery.
- One frame must cross within the two together, in
  each direction. Give more time when a page gets
  large frames or sends large calls on a slow
  network: else a working link is dropped. Files
  sent as bytes have their own request, so they do
  not count.

### The state of the link

The client has no cell for the state of its
link. A page that reads remote data sees a lost
link as data:

- the key's fault in `board.faults` is `link`;
- the reader opens the stream again by itself;
- the fault clears when the fresh value is in.

The `core/rpc` skill has the code.

## HTTP, and the socket attached

`http.server` answers rpc over HTTP
(ADR 0215). It owns the path and the route
table. The socket attaches to it, as the
`ws` package's `{ server }` option does:

```ts
const rpc = http.server({
  path: "/rpc",
  services: [api, board],
});
const socket = ws.server({ server: rpc });

serve({ port, websocket: socket, handlers: [rpc] });
```

- One path: `GET /rpc` upgrades;
  `POST /rpc/<address>` is a call.
- One services list: the socket reads the
  HTTP server's route table.
- A page with no live data installs
  `http.server` alone.
- An attached socket whose `http.server`
  is not installed fails the start with
  `CapsuleMissing`, in any order.

The wire:

- a call: the body is the value's text;
  `x-meta` holds the meta;
- a watch: the same POST with
  `accept: text/event-stream`; one `data:`
  event per push, then `event: end`;
- a stream cut before its end is a `link`
  fault; remoteData asks again.

Guards, before the body is read:

- 403: a foreign Origin;
- 400: no `x-meta` (a cross-site form
  cannot set it);
- 431: `x-meta` over 2 KiB;
- 413: a body over `maxBody` (1 MiB).

The client picks the wire per feature:

```ts
import { http, ws } from "@tinkered/bun/client";

createScope({
  capsules: [
    http.client({ url: "https://host/rpc" }),
    ws.client({ url: "wss://host/rpc" }),
    guide.api({ remote: http.client }),
    todo.board({ read: ws.client }),
  ],
});
```

Bytes stay on the socket server's own POST.

## Shortcuts from the graph

`tinker build` (see `@tinkered/cli`) reads the
app's graph, and puts in the shortcuts it can
prove. Your code does not change.

- An address with no hook around it is one run.
  Its answers, refusals and logs stay the same.
  Its trace has no `ws.serve` and no
  `rpc.answer`.
- An operation that only reads keeps its answer,
  for its input, until a table it reads is
  written. Kept answers are frozen. Its span
  stays in the trace.

Only one process may write the database: another
one's write does not end a kept answer.

## The page inside the server

`pages` holds the page's files. `tinker build`
fills it; in dev and in tests it is empty.

```ts
import { serve } from "@tinkered/bun";
import { pages } from "@tinkered/bun/pages";

createScope({
  capsules: [serve({ port: 3000, pages })],
});
```

- Each file has its own path. A file in
  `/assets/` is kept by the browser for good.
- Every other path gets `index.html`, so a deep
  link works.

## Databases

Each gives a Drizzle connection.
`drizzle-orm` is an optional peer.

```ts
import { bunSql } from "@tinkered/bun/sql";
import { bunSqlite } from "@tinkered/bun/sqlite";

capsules: [bunSql({ url: new URL(env.DATABASE_URL) }), drizzlePg({ driver: bunSql.connection })];
```

- `bunSql`: `url` (secret), `max` (10).
- `bunSqlite`: `file` (`:memory:`).
- The file is in WAL mode, with foreign
  keys on.
- On a file, `db` is a read-only reader.
- A read on `db` sees committed rows only.
- Write through the `tx` of `begin`.
- `:memory:` has one connection.
- `begin` takes the write lock at once.
- Each closes with the scope.

## Guards

- The Origin check at upgrade.
- A frame over `maxPayload`, or of more than 32
  messages, closes the socket.
- More than `maxWatches` live watches answers 429.
- More than `maxUploads` bytes POSTs at once
  answers 503 with Retry-After.
- A socket quiet for 60 s closes.
