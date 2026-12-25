# Less work for each call and each mount

Asked by Duke on 2026-12-25: make Core and React as
fast as we can, then as small as we can.

## Where the time went

Flame graphs of Core and React named these:

- **An async run** put a promise in a `Set`, and took
  it out again. V8 pays for the set, for its hash of
  the promise, and for one more promise.
- **A run under a hook** made a promise chain for each
  body.
- **A call with a signal** made a full session, an
  async close, and a listener that stayed.
- **`ctx.closing`** joined all parents with
  `AbortSignal.any`. That was a third of an rpc call
  on the memory transport.
- **`useData`** made a `WeakRef` for each cell. The
  garbage collector pays for it later.

## What replaced it

- Work in flight is a count, as Go's
  `sync.WaitGroup`. The first waiter makes the one
  promise.
- A hooked run counts its bodies.
- A signalled call that has nothing to wait for ends
  in place, and takes its listener off.
- Each layer has its own closing controller. A close
  walks its children, as Go's `context` does.
- An rpc call has one record, in place of two.
- What the readers of one cell share holds no value.
  So a plain property can hold it, and no `WeakRef`
  is needed. Each component holds what it read.

## Numbers

Old and new in turns, 7 or 13 rounds, one core, the
lower quarter of the samples. Node 26 with a fixed
young space of 16 MB, and Bun 1.5. The box queue did
not run this.

In ns for one call, Node then Bun:

- plain run: 56 to 48, 41 to 40
- async run: 212 to 127, 199 to 132
- run under a hook: 900 to 260, 790 to 289
- session: 404 to 371, 470 to 420
- async run in a session: 622 to 395, 694 to 421
- call with a signal: 1,127 to 976, 1,048 to 647
- the same, sync: 1,139 to 504, 864 to 405
- rpc on memory: 24,972 to 17,761, 18,502 to 15,375
- one write, one scope start: no difference we can
  see

In us for 500 components, Chromium:

- mount in a new scope: 1,600 to 1,250
- mount of 500 rows of a keyed cell: 1,850 to 1,550
- a group of three, drawn again: 633 to 583
- mount again, a draw, an update: no difference we
  can see

Size, gzip: Core 25,475 to 25,469 B. With rpc 36,451
to 36,448 B. React about 10 B more.

## Smaller after the release

`pnpm run fields` in `packages/core` wrote the list of
private names again. It had missed 19 names that came
after the last list. Core: 25,469 to 25,397 B. With
rpc: 36,448 to 36,376 B. No code changed.

The tool also listed `discard`. React calls it on an
object of Core through a type of its own, so the tool
does not see the read. Two React tests went red. The
name is now on a short list in
`build/private-fields.ts`, and the build fails when a
person lists it.

Other long names cost 1 to 14 B each, and most are in
the public types. So this list is as far as names go.

## What it means in an app

One call saves 0.01 to 0.6 us, and one rpc call on
memory about 7 us. A page of 500 rows
mounts 0.3 ms sooner on this machine. So nobody sees
one call. A server with many calls uses less of its
processor.

## What the reviews found

All tests had passed each time.

- A closing signal that a `write` hook reads in a
  tagged call never aborted. I had removed one line
  as dead code, because no test reached it.
- A call on a unit with no capsule opened a session
  first, so a `session` hook ran for it.
- The first React design gave each component its own
  store. A switch that React dropped then ended a
  live entry on screen. A group of three got a new
  array for each try of a first mount, so a promise
  kept by that array never ended the wait. That
  design is out.
- The second React design kept the entries of a page
  that hydrates and suspends. A new read now
  suspends before anything keeps it, as before.

## Traps

- A hook of React costs 60 to 100 ns for each draw. A
  second `useMemo` made each draw 10 to 15% slower.
- React compares two lists of different size only up
  to the end of the shorter one.
- V8 sizes its young space by the load, so a small
  probe jumps by 30%. Fix the size.
- One page that runs many probes in turn heats the
  code for the first. Run a slow row alone before you
  believe it.
