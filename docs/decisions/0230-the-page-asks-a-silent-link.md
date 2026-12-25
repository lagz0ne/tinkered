# 0230 The page asks a silent link

Picked by Duke on 2026-12-25, from three options:
"keepAlive in ws.client".

## The need

A network can go away and close no socket: a lift,
a tunnel, a change from Wi-Fi to mobile data. The
server's Bun socket sends pings and closes a dead
socket after 60 s. A page has no such check. The
browser answers those pings by itself and shows
them to no script.

So the page waits for TCP. TCP asks again after
0.3, 0.6, 1.2 s, and so on, twice as late each
time. After a silence of 10 s the page stayed on
old data for 8 more seconds. Calls made in that
time arrived up to 19 s late.

## Precedent

- **tRPC `wsLink`**: `keepAlive` with a time between
  pings and a time to wait for the answer. Off when
  not given. We take the name and the two times.
- **TCP keep-alive** (RFC 9293, 3.8.4): the probe is
  a segment that the other side must answer. Ours is
  a message with no address, which the server
  already refuses with 400.
- **Socket.IO** and **partysocket** also limit how
  long a socket may take to open (20 s and 4 s).

## Decision

1. `ws.client({ url, keepAlive: { every, wait } })`,
   in ms. Not given, nothing changes: no ping and no
   timer.
2. When no frame came for `every`, the client sends
   `{ i: 0 }`. When no frame came for `wait` after
   that, the client drops the socket as `reset`
   does. Any frame counts, so a busy link sends no
   ping.
3. A dropped socket fails its calls and watches as
   `link`. `sent` says if the message had left.
   `remoteData` opens its streams again by itself.
4. With `keepAlive`, a socket that does not open in
   10 s is dropped too. See "The limit to open".
5. The server does not change. It answers a message
   with no address with `{ i: 0, e: 400 }`. So a new
   page keeps its link to an older server.
6. The timers use the scope's clock. They end with
   their socket, and when the scope's closing begins.

## The limit to open

A socket that starts to open on a dead network waits
for TCP too. With no limit, a page could wait half as
long again as the silence. A model of cuts from 3 to
60 s gave these times, from "the network is back" to
an open socket:

- no limit: 7 to 10 s in the middle, 32 s at worst;
- 4 s: about 1 s, and 6 s at worst;
- 10 s: about 1 s, and 4.6 s at worst.

`every + wait` is not that limit. A game wants a
short time there, and an open on a far link took
2.6 s (the `core/performance` skill). Such a page
could never open its link.

## Options considered

- **A helper in the app**, by the `socket` option: a
  socket that closes itself when quiet. No change
  here, but it is wrong for an app that is often
  silent, such as mail.
- **A timer in the app that calls `reset`.** It runs
  in step with the 5 s back-off and closes each new
  socket just after it opens. In three of four runs
  the page did not come back.
- **On by default.** A ping each few seconds costs
  battery on a phone, and a large first frame on a
  slow network could be cut. The app knows; we do
  not.
- **A pong of its own from the server.** One more
  form on the wire, and a new page would drop its
  link to an older server.

## Measured

A real page and server over a test link with 60 ms
there and back. The link goes silent, then comes
back. From "back" to fresh data:

- silent 10 s: 8.2 s without `keepAlive`, 0.4 to
  2.5 s with it;
- silent 25 s: 11.8 s without, 1.0 to 1.9 s with it.

## Limits

- One frame must cross within `every + wait`, either
  way. A page that gets large frames, or sends large
  calls, needs more time on a slow network. A call of
  600 KB at 60 KB/s failed with 5000 and 1000, and
  worked without `keepAlive`.
- A graceful close waits for its calls, also on a
  silent link, as it did before.
- `remoteData` waits up to 5 s between two tries.
  This does not change here.
