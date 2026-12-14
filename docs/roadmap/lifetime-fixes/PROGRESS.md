# Core and React lifetime fixes

Duke requested these fixes on 2026-12-14.
All nine cases failed on `408acd0b`.
All nine passed with `4b72e95a`.

## Repeat the checks

Run from the root with Node 26.

```sh
vp run -r build
cd docs/roadmap/lifetime-fixes
node --expose-gc verify.mjs
```

To see the failures, copy this folder to the same path
in a tree at the starting commit.
Build that tree first.

## What changed

- Drop the old value when the last watch stops.
  Keep the value while another watch still needs it.
- Use one empty list for every empty filter and window.
  Check the key before returning it.
- Give a session one leave per active remote part.
  Stop or close can take that leave once.
- Check that a key still owns its entry before a late build.
  A reader can watch again after it leaves.
- Keep one listener for the current stream or wait.
  Stop a stream that opens after its reader leaves.
- Keep one overdue tick on the latest load.
  A new load can replace it.
  A reader can poll while its stream opens.
- Accept whole delays from 1 to 2147483647 ms.
  Zero and an omitted delay turn polling off.
- Share one pair of callbacks per pending promise.
  Drop each React owner when its view leaves.
- Detach the raw store when its last view leaves.
  A mounted view keeps its last value across a close.

The key and its remote copy use the same list of reads.
The public types and the size caps stay the same.

## Review

Four more cases failed during review.
A new reader can poll while an old load waits.
A manual refresh can replace a slow load.
A slow stream start lets given rows refresh.
A manual refresh during that start also permits a poll.
All four passed on the final check.

## State checks

Each chart had 0 breaks.

- UseDataScope checks closed scopes in 36 states.
- UseResource checks pending queries in 22 states.
- KeyedCleanup checks last leave in 26 states.
- KeyedResource checks watch and close in 24044 states.
- RemotePart checks member faults in 2860 states.
- RemotePart checks shared reads in 409215 states.
- Poll checks one listener and one overdue tick in 16 states.

See [the timer model](../../states/remote-part/Poll.tla).
