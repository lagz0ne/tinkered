# Tinker site

The Tinker site: the guide and the playground in one app.
It replaces `apps/website` and `apps/playground`.

It is a tinker-app template app on the workspace packages.
Bun 1.5 runs the server and the socket.
Vite bundles the page.
The build is one binary.

## Run

```bash
bun run dev    # Vite + bun --hot
bun run check  # tsc, tests, orders, build, checks
bun run build  # page bundle, then one binary
bun run start  # the built server
```

## Pages

- `/`, `/guide/<slug>`: the guide, over rpc.
- `/llms.txt`, `/llms/<slug>.md`: the guide
  for agents, as plain markdown.
- `/play`: the playground. A frame runs the
  project. After an edit, esbuild-wasm
  compiles the tabs in the browser.
- `/live?room=<name>`: the playground's ocean,
  shared. Two frames of `/sea.html` (its own
  cmd, `cmds/sea.tsx`) on one room.
  `tide({ room })` sends each press to the
  server; every tab in the room lands it.
- `/bench`: @tinkered/react against other
  stores, in the visitor's browser. A frame of
  `/bench.html` (`cmds/bench.tsx`).

## Preact and React

The page draws with Preact, in the tab and on the
server (ADR 0228). The code imports `react`, and
the build gives it `preact/compat`.

- `/bench.html` has React itself: it compares
  React stores. `scripts/bench.ts` builds it.
- Play's preview has React itself: it runs the
  code that a visitor writes.

## Routes and the server draw

Each file in `src/routes` is a route. TanStack's
router plugin writes `src/routeTree.gen.ts` and
gives each page a code file of its own.
`check:routes` fails the build when a page is in
the start code (ADR 0222).

```text
GET /guide/rpc
   |
page.draw    the tab's capsules and routes
   |  its loaders call this server over rpc
HTML + each loader's answer
   |
the tab takes the page over, and asks for
nothing again
```

- `ssr: false` in a route: only a browser can run
  the page (`/play`, `/open/welcome`).
  The server sends the shell.
- `<route>.lazy.tsx`: the page's code, when it
  imports what the dev server cannot load, such
  as `?raw` texts.
- In dev, Vite serves the page and the tab draws.
- `tests/built.test.ts` opens `dist/server` in
  Chromium. Run `bun run build` first.

## Models

`tests/models` holds plain-data models of the
shared sea and of Play's tabs and history.

- `tests/*-model.test.ts`: fast-check makes
  random runs on the real code. Each answer and
  cell must equal the model's.
- `tests/models/*.tla.ts`: tla-ts checks each
  model's rules in every order of a few steps
  (`bun run check:orders`). In the sea it tries
  each way that a message can be late.

## How Play loads

The compiler is 3.6 MB, so the first result does
not wait for it (ADR 0226):

```text
/play       page code + preview modules
   |        the starter, compiled by the build
result
   |
editor, library texts, then the compiler
   |
an edit     compile, then the frame reloads
```

- `import code from "./main.tsx?bundle"` gives a
  project compiled (`scripts/starter-bundle.ts`).
  A test holds it equal to the page's compile.
- `bun run vendor` writes `public/assets/vendor`:
  the preview's one React, one Core, zod, and
  the compiler. Build and dev run it first.
- Each name there has a hash, so the browser and
  the CDN keep the file. The compiler is `.bin`:
  Cloudflare does not keep `.wasm` by default.

## Layout

- `cmds/`: the seams. Each one is a top-level
  `createScope({ capsules })`.
- `src/`: the site's features (`@/`).
- `tinker/`: the template base (`~/`), from
  tinker-app 0.24.6 (`tinkerApp` in package.json).

## Rules

The template's rules hold here:

- Config is a capsule key, filled by a cmd.
- Every function is an operation
  (`bun run check:plain`).
- No `useEffect`, `useState` or `useReducer`.
- The page talks to the server through rpc
  and remote data only.
