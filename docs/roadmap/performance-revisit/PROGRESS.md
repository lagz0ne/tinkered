# Stopped cell watchers

Compare `8e01b850` with `83666303`.
Run this in `packages/core`.

```sh
vp test tests/watch-lifetime.test.ts
```

## Three cases

Keep the stop function after calling it.
It used to hold both its listener and the cell.
The cell could hold a second listener.
The stop now drops both references.
Calling the same stop again still does nothing.

A cell can lose its last watcher during the equality check.
Core used to save the old value again after that stop.
Core now checks that a watcher remains before saving the value.

All three tests failed before the fix.
All 11 tests in the file passed after it.
In the built package, each group fell from 128 held objects to zero.
The groups were stopped listeners, other listeners and old values.

## Review

Keep the same fields on all watchers.
Keep the same call to each listener.
Eight calls on plain cells, keyed reads and built resources
kept their order, values and callback owners.
The public type files matched byte for byte.

These checks had zero breaks.

- Round ran 13 rules in 7,260 states.
- ScopeLife ran 13 rules in 127 states.
- KeyedResource with `watch.cfg` ran 6 rules in 24,044 states.
- KeyedCleanup ran 5 rules in 26 states.

The models check behavior.
The tests check which objects stay alive.

## Cost

The queue ran 61 pairs on Node 26.13.1.
Each pair compared both builds with the same probe.
Setup added 100 watches across 51 cells.
A write called one listener or 50 listeners.
All three ranges from rank 23 to 39 included a tie.
We saw no clear speed change.

Core grew by 6 bytes after gzip.
Core alone uses 24,683 bytes of 24,684.
Core with RPC uses 35,510 bytes of 35,531.

## Checks on `6397574f`

The Core ticket passed.
Core passed 1,683 tests on source and 1,927 on built files.
React passed 168 tests.
All 22 checks in `pnpm validate` passed.

- [CI](https://github.com/lagz0ne/tinkered/actions/runs/49676321527) passed all 3 jobs.
- [Mutation](https://github.com/lagz0ne/tinkered/actions/runs/49676321667) passed all 22 jobs.
