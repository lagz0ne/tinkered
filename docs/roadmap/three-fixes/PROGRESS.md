# Three performance fixes

Start at `de4abcd9`.
Keep the API and size limits.
The three cases failed before the fixes.

## Repeat the checks

Run from the root on Node 26.

```sh
vp run -r build
p=docs/roadmap/three-fixes
export NODE_ENV=production
node --expose-gc --test "$p"/*.mjs
```

Run the package tests in a fresh shell.

```sh
vp check
vp run -r test
pnpm validate
```

## Results

- A held filter remembers the cell version on a miss.
  Reading 128 times on 512 rows took 512 field reads.
  It took 65,536 before.
  A new reader without a watch still scans each time.
  Insert and delete both reached the watch.
- A full refresh covers the finished row reads.
  The first stalled request kept one link, down from 130.
  Open requests still wait.
  Without the full refresh the reader kept 129 links.
  All 360 reply orders in review kept the newer answers.
- Select a value and switch to a raw read.
  After five more renders the view kept no old values.
  It kept 128 before.
  A raw read that suspends leaves the current slice in place.
  React can still hold the prior render until the next one.

## Built code

Print both builds with the TypeScript 5.9 printer.
Drop comments, empty lines and the testing entry.
Core grew from 1,804 lines to 1,815.
React fell from 641 lines to 609.
The two packages lost 21 lines in all.

Core with RPC fell from 35,531 to 35,530 B gzip.
Core alone used 24,677 B of 24,684 B.
React fell from 8,512 to 8,213 B gzip.

## State checks

Run each check before and after the change.
All rules held with zero breaks.

- UseDataScope had 4 rules and 36 states.
- RemotePart had 5 rules on each run.
  The member run had 2,860 states.
  The holds run had 409,215 states.
- Poll had 4 rules and 16 states.
- Round had 13 rules and 7,260 states.

## Separate finding

A pending switch between selectors can hide an update.
Read field A, then suspend a switch to B.
Change only A.
The visible view can still show the old A.
The reviewer saw this on both builds.
