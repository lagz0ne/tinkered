# 0228 The site draws with Preact

Accepted by Duke on 2026-12-24: "Move the
playground to Preact, and keep Bench on real
React?" "Yes, Bench on its own React page".

## Precedent

- ADR 0225: `@tinkered/react` runs on Preact 11,
  with an alias in the app's bundler. Three apps
  use it.
- `/sea.html`: a page of its own in a frame.

## Decision

1. The site's build gives `preact/compat` to each
   `react` import, in the page and in the server
   (`vite.config.ts`, `scripts/build-server.ts`).
   Both must draw the same HTML.
2. The tab waits for the router's `hydrate`
   before the first draw. TanStack's
   `RouterClient` waits inside the draw, and
   Preact cannot do that.
3. A scope that still starts has a `<Suspense>`
   above it.
4. The benchmark compares stores on React.
   `scripts/bench.ts` builds `/bench.html` with
   React itself, and `/bench` shows it in a
   frame. The server draws the title of the page.
5. Play's preview keeps React: it is the code a
   visitor writes for React.

## Measured

A simulated slow phone: HTTP/2 with TLS and gzip,
100 ms round trip, 1.6 Mbit/s, CPU 4 times
slower. React, then Preact:

- start code, gzip: 159 KB, 101 KB;
- the page's code takes over at `/`: 1.3 s,
  1.0 s;
- the same at `/play`: 2.4 s, 1.7 s;
- first content: the same, 0.5 to 0.6 s.

One walk of clicks through Play, the sea and
Bench gives the same results on both.

## What it costs

- `autoFocus` works once in the life of a page.
  Focus from a `ref`.
- A way back to React: remove the alias in both
  files.
