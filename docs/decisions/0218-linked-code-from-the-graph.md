# 0218 Linked code from the graph

Direction accepted by Duke on 2026-12-22
(14:12 UTC, option "Write a file at build").
Slice 1 is built. The order of the next slices is
open: see "Who gains".
Adds to: ADR 0161 (the graph file), ADR 0187
(the capsule lines).

## What the user said

- "Unfair speed optimization, especially when we
  have the graph to refer to" (12:30).
- "from the graph, that we can generate ... so
  the graph of runtime or aot will always be
  optimized for the graph of execution" (14:05).
- "Write a file at build", over "Link at start"
  (14:12).

## The need

A server call finds the same path again on every
call: its deps, its hooks, its session. One move
of an issue is five runs. The graph already
holds that path.

Measured in the cloud container (4 cores, Bun
1.5.0), server CPU per socket call, middle of
three rounds. Spans on, sent by the worker, as
in production:

- greet: 57 µs today, 14 µs linked.
- issue.move: 126 µs today, 53 µs linked.

Spans off:

- greet: 31 µs today, 3 µs linked.
- issue.move: 61 µs today, 18 µs linked.

The linked code is a prototype. It keeps a span
per app operation. It has no `ws.serve` span and
no `rpc.answer` span. It does not count calls in
flight, and it does not end a call when its
socket closes. So some of the gain comes back.
These are not `benchd` numbers.

3,000 random calls gave the same answers and the
same final board as Core. That check ran on the
generated code with no spans.

## Precedent

- **Dagger 2** writes the wiring of a dependency
  graph as code at build time. A person reads
  it, and a debugger steps through it.
- **Svelte** compiles a component to the updates
  it needs.
- **GraalVM native image** needs a closed world:
  what it cannot see, the app must name.
- **Lockfiles**: a file made from the code is
  committed, and a check compares it.

## Decision

1. `tinker check --write` writes
   `tinker.linked.ts` at the app's root, beside
   `tinker.graph`. The app commits it.
2. The file holds the path of an address, not
   the bodies: it imports each operation and
   calls its `run`.
3. An address is linked only when the graph
   knows its whole reach: no `?` in its serve
   line, nor in any operation it calls. Every
   other address keeps Core's own run. The file
   names each one, with the reason.
4. A path whose operation uses a tool the linked
   code does not give (`raise`, `signal`,
   `defer`, `obs`, `log`) is not linked, until
   the linked code gives that tool. The CLI
   reads this from the body while it writes the
   file. It is not a part of `tinker.graph`.
5. The check compares the file with the code, as
   it does for `tinker.graph`. A stale file is a
   finding.
6. Core takes the file on the scope:
   `createScope({ linked, capsules })` (Duke,
   2026-12-22 15:02 UTC, over `ws.server`). It
   must keep app spans, presets, run hooks, the
   close that waits for calls in flight, and the
   end of a call when its socket closes. Core is
   at its size cap: a raise is Duke's call.

## Found before slice 2: who gains

Counted on 2026-12-22 with the graph's reader.
A served address fits decisions 3 and 4 when
nothing it reaches is a resource or a `?`:

- the template: 9 of 9;
- omarchy-mail: at most 2 of 27;
- Hedl: at most 1 of 34 (33 use a resource,
  all 34 are async).

The gain, step by step, spans on, server CPU per
socket call:

- greet: 61 µs; 34 with `ws.serve` and
  `rpc.answer` joined and all else kept; 17 with
  no request session.
- issue.move: 136 µs; 112 joined; 97 with no
  request session; 63 with its operations
  linked.

The first step needs no file, and it fits every
address of every app. So the order of the slices
is open again: Duke picks.

## Slices

1. **Serve lines** (built). `tinker.graph` says
   what the command connects:

   ```text
   serve cmds/server.ts#issue.move
     runs{issue.move.do}
     onStart{issues.demoSignIn}
     onSuccess{} onError{} onFinish{}
     retry{}
   ```

   The hook lists keep the order they run. The
   format goes from 4 to 5.

2. **The file.** The generator, and the check
   that keeps it fresh. Nothing runs it yet.
3. **The seam.** Core runs a linked path. The
   proof: the same random calls on both paths,
   with throws, a close during a call, and a
   socket that closes.
4. **Cell writes.** About half of what is left
   in `issue.move` is the keyed write.

## As built, slice 1

- An address is read by type, through a `const`,
  an import, a spread and `as const`.
- All addresses are fully known in three apps:
  Hedl 34, omarchy-mail 27, the template 9.
- A remoteData board gives no serve line.

## As built, the work facts

Duke's goal on 2026-12-23: "generate shortcut
path for the work based off the graph" and "spot
peformance, duplication better with tinker
check", with no blind spot.

- `needs{}`: what a `run` takes from outside its
  deps and its input. Empty, with empty `reads`,
  `writes` and `uses`, says the operation is
  pure. In omarchy-mail 71 of 418 are, in Hedl
  86 of 683.
- `tables{}`: what its SQL or drizzle calls
  touch. A kept answer is right until one of its
  tables is written.
- `twice` lines: work that two operations below
  one address both call.

In omarchy-mail, with the pure operations taken
from these facts alone and called with no run of
their own, opening a newsletter takes 23% less
CPU. Every answer was the same.

## Found: a file cannot import every operation

41 of the 71 pure operations in omarchy-mail are
not exported. So the file names an operation by
its label, which is unique in both apps, and not
by an import.

## Rejected

- **Link at start.** The same speed, and never
  stale. Duke picked the file: a person reads it
  and sees it change in a diff.
