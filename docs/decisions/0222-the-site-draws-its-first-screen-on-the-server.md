# 0222 The site draws its first screen on the server

Proposed on 2026-12-23. Asked by Duke on
2026-12-19: the playground gets what the
template gets (property tests, model tests,
routes that stay fast). The server draw is the
template's too, asked on 2026-12-23.

## Precedent

- TanStack Router's file routes, with its
  plugin's `autoCodeSplitting`.
- TanStack Router's SSR (`createRequestHandler`,
  `RouterClient`) and its per-route
  `ssr: false`. It marks this API as
  experimental.
- QuickCheck's state machine tests (fast-check
  `commands`), and Amazon S3's small model
  beside the real code (SOSP 2021).

## Decision

1. Each file in `src/routes` is a route. The
   plugin gives each page its own code file.
2. `check:routes` fails the build when a page is
   in the start code.
3. The server draws each route. Its loaders call
   the server over rpc, as a tab does, and the
   router sends the answers in the HTML.
4. `/play`, `/bench` and `/open/welcome` have
   `ssr: false`. The first keeps its session in
   the browser. The second loads a store that
   patches React. The third goes to StackBlitz.
   The server sends the shell for them, and
   their code stays out of the binary.
5. A page's code goes in `<route>.lazy.tsx` when
   the dev server cannot load it (`?raw` texts,
   the editor). Bun then never reads it in dev.
6. The router holds Pending for 500 ms once it
   shows. The site sets that to 0.
7. The two sea frames load after the page runs
   (`ClientOnly`). In the server's HTML they
   made the sea show 1 s later on a phone.
8. The shared sea and Play's tabs have a model
   each (`tests/models`). fast-check runs it
   beside the real code. tla-ts checks its rules
   in every order (`check:orders`).

## Measured

A simulated slow phone: HTTP/2 with TLS and
gzip, 100 ms round trip, 1.6 Mbit/s, CPU 4 times
slower. Middle of 5 to 9 loads. First content,
before and after:

- `/`: 2.5 s, 0.9 s;
- `/guide/rpc`: 2.5 s, 0.8 s;
- `/live`: 2.1 s, 0.8 s; the sea itself 2.7 s,
  2.5 s;
- `/bench`: 2.1 s, 2.0 s;
- `/play`: 3.8 s, 3.4 s.

The page answers a click at 1.8 s, not 2.1 to
2.7 s, on the first three.

- Start code: 159 KB gzip, was 174 KB.
- The server draws 500 to 1,400 pages a second
  on the machine that ran the test.
- 12 bugs planted: the model tests find 12, the
  tests written by hand find 7.
