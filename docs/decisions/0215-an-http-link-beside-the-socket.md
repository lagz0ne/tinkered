# 0215 An HTTP link beside the socket

Accepted by Duke on 2026-12-20.
The HTTP link: Duke, 2026-12-19 (option A).
The server shape: Duke, 2026-12-20 (option D).

## The need

Some pages have no account yet.
Some networks block WebSocket.
A first call waits for a socket to open.
Measured: first todo over the socket 1053 ms.
The same call as one POST: 685 ms.
(100 ms round trip, median of 15, 2026-12-01.)

Until now `@tinkered/bun` had one link:
the socket.

## Precedent

The client: tRPC links.

- `httpLink`: each call is one POST.
- `httpSubscriptionLink`: a stream over SSE.
- `wsLink`: all on one socket.

The server: a socket on an HTTP server.

- `ws`: `new WebSocketServer({ server })`,
  or `noServer` with `handleUpgrade`.
- Vite: `server.hmr.server`.
- Fastify, Hono, Bun: the upgrade is one
  route of the HTTP server.

Ours is simpler: no batch, no `splitLink`.
The app picks the link per feature, at install.

## Options we weighed

- A: `ws.server({ http: true })`
  (Connect, Phoenix: one adapter, wires by
  option). Least code. The socket capsule
  stays even in a guest-only app.
- B: rename to `rpc.server`. Every app
  renames.
- C: two capsules, one services list each
  (tRPC, oRPC adapters). Measured faults:
  - on one path, the socket server answers a
    plain POST with 404 first;
  - two lists drift: the socket answers a
    key, HTTP fails `missing` (the ADR 0214
    fault).
- D: the socket attaches to the HTTP
  server. Picked.

## Decision

1. `http.server` in `@tinkered/bun`.
   It owns the path and the route table.
   It is a `serve` handler with no
   `websocket`.

2. `ws.server({ server: rpc })` attaches to it.
   - One path: `GET` upgrades, `POST` calls.
   - One route table, one codec, one origin.
   - A plain POST passes on to `rpc`.
   - Bytes stay on the socket's own POST.
   - `ws.server({ path, services })` stays,
     for an app with the socket only.

   ```ts
   const rpc = http.server({ path: "/rpc", services });
   serve({
     websocket: ws.server({ server: rpc }),
     handlers: [rpc],
   });
   ```

3. `http.server` exports its `table`.
   The socket loads it at start, so a missing
   `http.server` fails with `CapsuleMissing`
   in any capsule order. The socket reads the
   table at its first request.

4. `http.client` in `@tinkered/bun/client`.
   Same config as `ws.client`: `url`, `meta`,
   `renew`, `codec`, `headers`.

   ```ts
   http.client({ url: "/rpc" })
   guide.api({ remote: http.client })
   sea.board({ read: ws.client })
   ```

5. The wire.
   - call: `POST <path>/<address>`.
     The body is the value's text.
     `x-meta` holds the meta.
   - watch: the same POST with
     `accept: text/event-stream`.
     One `data:` event per push.
     Then `event: end` or `event: missing`.
   - A stream cut before its end is `link`.
     remoteData's back-off asks again.
   - The client reads SSE with `fetch`, not
     `EventSource`: `fetch` sends `x-meta`,
     and `EventSource`'s own retry fights
     remoteData's back-off.

6. Guards, before the body is read:
   - 403: a foreign Origin;
   - 400: no `x-meta`
     (a cross-site form cannot set it);
   - 431: `x-meta` over 2 KiB;
   - 413: a body over `maxBody` (1 MiB);
   - 404: bytes (`x-input`) on `http.server`.

## Changed

- `ws.server` checks `path` and `services`
  at start, not at `createScope`: they are
  optional when `server` is set. The fault is
  still `MissingConfig` with the key.

## Not in this step

- Bytes over `http.client`.
- A split per call (`splitLink`).
- A batch of calls per tick (`httpBatchLink`).
- A client that starts on HTTP and moves to
  the socket (Engine.IO upgrade).

## Proof

- `packages/bun/tests/http.test.ts`: 8 tests.
  - a call over POST;
  - one server answers both links;
  - a guest-only server: HTTP answers, no
    upgrade;
  - the guards (400, 403);
  - `missing` for a key the server lacks;
  - a board watch over SSE sees each write;
  - a reader that stops ends the server's
    stream.
- Site `tests/server.test.ts`: the real server
  command serves the guide over HTTP; a call
  from another origin gets 403.
