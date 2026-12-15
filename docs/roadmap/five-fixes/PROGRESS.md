# Five follow-up fixes

All five cases failed on `ee420ebf`.
The public types and size limits stay the same.

## Repeat the checks

Use Node 26 from the root.

```sh
vp run -r build
cd docs/roadmap/five-fixes
node --test verify.mjs
```

To repeat the failures, copy this folder to the same path
in a tree at the starting commit.
Build that tree first.

## What the checks cover

- Stop the last watch of each of 128 keyed builds.
  Each end runs once.
  The open scope keeps none of the values.
  A new watch registers a new end.
- Miss 128 times on a cell with one row.
  All misses share one empty list.
  A later write can still fill a missed part.
- Set and delete a member with 31, 32, 33 or 64 fields.
  The exact reader goes first.
  Matching filters follow in field order.
  Probe small keys directly when there are more active reads
  than possible filters.
  Otherwise check only the active filters.
  Skip missing fields before reading their values.
- Hold one request across 128 polls and 40 overlapping refreshes.
  Keep one record per finished part and wait for every open request.
  A newer answer wins.
  The old build kept 949 links after the burst.
  The new build kept one until the first request finished.
  A plain cell name that repeats an ask address still fails at start.
- Suspend a view on its first render.
  After unmount, the open scope keeps no old snapshots.
  The check holds the promise open during collection.
  A live view keeps its own store.

## Repeat the review

Run the tests from the repository root.

```sh
vp check
vp run -r test
pnpm validate
```

The independent review cleared `546c81e7`.
It checked the burst, duplicate addresses and missing fields.
Each of those cases failed on an earlier build.
The tests now cover all three.

## State checks

Run each model as its folder in `docs/states` describes.
The same rules passed before and after the changes.
No rule broke.

- KeyedCleanup checked 26 states.
  Ends run last first and finish before a new build.
- KeyedResource checked 24,044 states.
  The last reader leaves no entry.
- RemotePart checked 2,860 member states and 409,215 hold states.
  The last ask wins.
- Poll checked 16 states.
  Slow answers can finish.
  A closed scope stops polling.
- UseDataScope checked 36 states.
  A new scope mounts its own view.
- UseResource checked 22 query states.
  An old scope supplies no result.
