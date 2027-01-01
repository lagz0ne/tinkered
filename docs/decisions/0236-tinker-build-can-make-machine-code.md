# 0236 `tinker build` can make machine code

> Superseded by [ADR 0242](0242-tinker-build-is-gone.md)
> (2026-12-30): `tinker build` is gone.

Decided on 2026-12-25, from #169, picked by Duke.
Adds to: ADR 0220, decisions 1 and 3.

## The need

`tinker build` made one kind of binary: bytecode. An
app whose servers use Bun's `--aot` had to choose
between that and the shortcuts of the graph.

## Precedent

- **Bun's own `compile.aot`**: one boolean. Bun calls
  it experimental, so it is off unless you ask.
- **GraalVM native image, .NET Native AOT**: the same
  source, a fast start and a small file, and no JIT.
  A project turns it on in its config
  (`PublishAot`).

## The decision

1. `"aot": true` in the `build` of `tinker.json`
   makes the server as machine code:

   ```json
   {
     "build": {
       "server": ["cmds/host.ts"],
       "aot": true
     }
   }
   ```

2. All else stays: the page is inside, and so are the
   shortcuts and the app's own Bun plugins.
3. The binary reads a `.env` in its folder, as the
   bytecode one does. Bun's default is not to do so
   with AOT. The key changes how the code runs, and
   nothing else.
4. Bun checks the types before it makes machine code,
   and a type error stops the build. A fault prints as
   `tsc` prints one: the file, the line, the reason.
5. An app with content mappers (ADR 0216) gets
   `dist/tsconfig.json`: its own, with no mapper. In
   the check of AOT, Bun 1.5.0 starts no mapper, and
   stops with TS18068. The app's Bun plugin reads
   those files, and `tinker check` checks their types.

## Found on the way

`dist/linked.ts` had a type error that no one had
seen, as nothing checked that file: a `createScope()`
with no options, in the file that serves the rpc,
stopped the built server with a `TypeError`. A scope
with no capsules serves no call, so it now gets no
shortcut, and is ready at once, as in dev.

## Proof

The server of the template, bytecode against machine
code, on a quiet machine of 4 cores:

- first answer after the start, median of 15 starts:
  68 ms against 32 ms;
- CPU of the server for one rpc call, four runs of
  12,000 calls each, after 4,000 to warm up: 87 to
  98 µs against 52 to 57 µs;
- memory after some pages: 57 MB against 45 MB;
- the file: 168 MB against 88 MB;
- the build: 5 s against 9 s.

Both gave the same pages and the same answers, and
their telemetry worker sent the same bytes. The mail
app builds with 58 kept answers, starts, and serves
its pages. The tests ask the binary of each kind for
the page, for a kept answer, and for a new answer
after a write.

## Limits

- It needs Bun 1.5. An older Bun does not know the
  option, so the build stops and says so.
- Bun makes machine code for the machine that runs the
  build. A server for another system is built there.
- Bun lists what does not work in such a binary, such
  as code made from a string.
