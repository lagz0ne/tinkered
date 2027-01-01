# 0220 `tinker build` and `tinker dev`

> Changed by [ADR 0242](0242-tinker-build-is-gone.md)
> (2026-12-30): `tinker build` and its `kept`
> stage are gone, and so are
> `@tinkered/core/linked` and the Bun shortcut
> path. `tinker dev` stays.

Accepted by Duke on 2026-12-23 (06:32 UTC,
option "The server and the page").
Follows: ADR 0160 decision 6. Changes: ADR 0190
(the graph needed Node), ADR 0218 (the file the
app commits, and the servers' `linked` option).

## What the user said

- "some of the underneath optimization can be
  done automatically in an unfair way, like prod
  mode and dev mode" (04:13).
- "we'd make it a part of the cli (build and dev)
  and to be embedded onto core" (04:13).

## The need

- The shortcuts of ADR 0218 ask an app for four
  steps: a file, an import, a capsule, an option
  on the server. Each one can be forgotten.
- A stale file could give an old answer in
  production.
- Each app keeps its own copy of the same build:
  the template has five scripts for it.

## Precedent

- **SvelteKit, TanStack Start, React Router**: one
  Vite plugin holds the framework's page
  settings. The app's `vite.config.ts` keeps its
  own.
- **GraalVM native image, Next.js**: the build
  sees the whole program, so the build is where
  the shortcuts go in. It prints what it did.
- **React Strict Mode**: development does the
  work twice, to show what is not pure.
- **Bun's `bunfig.toml`**: a list of paths names
  the app's own bundler plugins.

## Decision

1. `tinker build` makes the page, then the
   server, in `dist/`. `tinker.json` says what:

   ```json
   {
     "build": {
       "page": "cmds/index.html",
       "server": [
         "cmds/host.ts",
         "cmds/telemetry-worker.ts"
       ],
       "plugins": ["./scripts/runtime.ts"]
     }
   }
   ```

   - `server`: the entry, then its workers.
   - `page`: left out, there is no page.
   - `plugins`: the app's own Bun plugins, each
     the default export of a file.

2. The page is a Vite build with the app's
   `vite.config.ts`. `tinker()`, from
   `@tinkered/cli/vite`, gives it the root, the
   aliases, the output folder, the proxy to the
   server and the page guard.
3. The server is one Bun binary with bytecode, as
   before. The page's files go inside it.
   `pages` from `@tinkered/bun/pages` holds them:
   empty in dev and in tests.
4. The build reads the graph each time, so the
   shortcuts are never stale. It adds them to
   the file whose `createScope` serves the rpc.
   The app writes nothing and commits nothing.
5. The build writes what it linked to
   `dist/linked.ts`, to read. It prints how many
   calls and reads are short, and what stopped
   each other read.
6. The build stops when a page or a server holds
   test code, or a page holds server code.
7. `tinker dev` runs Vite and the server with
   `--hot`. Each operation runs in full: dev has
   no shortcut. It starts Vite by its own API:
   `vp dev` starts one more process, and a stop
   does not reach that one.
8. The logic is `shortcuts(linked)`, in the entry
   `@tinkered/core/linked`. The main entry does
   not load it, so a page does not carry it. The
   servers find the addresses through it. So
   `ws.server({ linked })` and
   `http.server({ linked })` go away.
9. The graph runs on Bun too. TypeScript 7's API
   needs the file numbers of its child's pipes,
   which Bun does not give. On POSIX, two named
   pipes give them. So a build machine needs no
   Node.
10. `tinker check` proves the kept answers, in an
    app with a `build`. In the tests each
    operation runs in full, and where the build
    keeps an answer, the two are compared. A
    difference is a finding, `tinker/kept`. The
    `exits` capsule each test scope has does it.
11. Steps only one app has, such as migrations
    made from a folder, stay in the app's own
    script before `tinker build`.

### A joined call ends its session as the full path does

- The run is the body of `scope.session`.
- A transaction commits before the reply.
- It rolls back when the run throws.
- A commit that fails makes the reply `failed`.

## What it gives

A copy of omarchy-mail with test mail, built two
times: with the shortcuts and without. Cloud
container, 3 rounds, the same answers. Wait per
call in ms:

```text
             without   with
mail + file     14.5    5.9
newsletter       6.6    4.7
reply            4.2    2.4
folder           2.8    2.1
mark             4.3    4.4
```

`mark` writes, so it gains nothing.

## What it costs

- The build waits for the graph: 1 s in the
  template, 6 s in omarchy-mail.
- Core's entry with rpc grows by 101 B. Duke
  allowed 130 B. Its cap is 36,254 B: 26 B of
  that are the fix of 0.51.3.
- One process must write the database (ADR 0218).
- Three files run only in a process of their own:
  `bundle.ts`, `dev-page.ts` and `bun-pipes.ts`.
  Planted faults cannot reach them there, so the
  mutation lanes leave them out, as `cli.ts`.
  `tests/build.test.ts` runs them for real: it
  makes a binary, starts it and asks it.

## Rejected

- **Compare in `tinker dev`.** It was the first
  plan. The list comes from the code as it was
  when the graph was read. After one edit it is
  old, and a right answer would look wrong. The
  check has just read the graph, and the tests
  run the same way each time.

- **A file the app commits.** It was Duke's first
  pick (2026-12-22). A build that reads the graph
  each time gives the same file with no way to go
  stale. `tinker.graph` still shows the facts in
  a diff.
- **Only the server.** Less work, but each app
  would keep its page scripts.
