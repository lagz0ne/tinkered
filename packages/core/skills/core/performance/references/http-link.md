# Read over HTTP when no socket is needed

A page with no live data needs no socket.
`http.client` sends each call as one POST
(ADR 0215). A watch over it is one SSE
stream. Pick the wire per feature:

```ts no-check
http.client({ url: `${location.origin}/rpc` }),
ws.client({ url: `${wsOrigin}/rpc` }),
guide.api({ remote: http.client }),
sea.board({ read: ws.client }),
```

On the server, the socket attaches to the
HTTP server: one path, one services list.

```ts no-check
const rpc = http.server({ path: "/rpc", services });
const socket = ws.server({ server: rpc });
serve({ port, websocket: socket, handlers: [rpc] });
```

- A guest-only server installs `http.server`
  alone.
- Each call is its own request, so the first
  call pays no socket open. A page with many
  calls or live parts keeps the socket.
