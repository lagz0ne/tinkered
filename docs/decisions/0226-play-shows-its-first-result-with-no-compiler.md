# 0226 Play shows its first result with no compiler

Proposed on 2026-12-24. Asked by Duke on
2026-12-24: the code part of the playground is
slow, make it fast.

## What was slow

- The first result waited for esbuild-wasm:
  3.6 MB. On the live site that took 6.7 s of
  the 13 s until the result.
- Cloudflare did not keep that file, nor the
  preview's modules. It keeps a file by its
  extension: `.js` and `.bin`, but not `.wasm`
  or `.mjs`.
- Each edit asked the server again if the
  modules had changed (`no-cache`).

## Precedent

- Ahead-of-time compile: what does not change
  is compiled once, in the build.
- Names with a content hash and `immutable`, as
  Vite gives its own assets.
- `modulepreload`, so the browser asks for all
  the modules at the same time.

## Decision

1. The build compiles the two starter projects,
   with the same operation the page runs. A
   test holds the two results equal.
2. A project with no edit shows that result. A
   project with an edit is compiled in the
   page, as before.
3. After the first result, `play.warm` loads the
   editor and the library's texts, then the
   compiler.
4. The preview's modules and the compiler have
   a hash in their names, under `/assets/`. The
   compiler's file ends in `.bin`, and the
   server sends it as `application/wasm`.
5. The HTML of `/play` names the page's code and
   the preview's modules.

## Measured

Two simulated phones: HTTP/2 with TLS and gzip.
Before and after, middle of 5 loads (good link)
and one load (slow link):

- good link (20 Mbit/s, 150 ms), first result:
  3.6 s, 0.7 s;
- good link, an edit to its result: 0.65 s,
  0.4 s;
- slow link (1.6 Mbit/s, 100 ms), first result:
  24 s, 2.8 s.

What it does not change: the first edit needs the
compiler. On the slow link, an edit right after
the page opens still waits for that download,
about 18 s.
