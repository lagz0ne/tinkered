# Lifetime fixes

## Done

- **core-react/lifetime**. Owner is core-react-review.
  Duke accepted all nine cases on 2026-12-14.
  All nine failed on `408acd0b` and passed on `2941fb0b`.
  [CI](https://github.com/lagz0ne/tinkered/actions/runs/49302564569)
  and [mutation](https://github.com/lagz0ne/tinkered/actions/runs/49302564313)
  passed on the pushed commit.
  The tests cover stopped watches, empty filters, session close,
  late builds, reconnect, overlapping polls, timer settings,
  unmounted queries and raw snapshots.
  The charts, package tests, entry sizes and Core ticket passed.
  See [the results](PROGRESS.md).
