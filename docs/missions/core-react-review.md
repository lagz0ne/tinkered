# Core and React review

State: done 2026-12-14

The review is on `review/core-react-review` at `0fad4258`.
It made no package change.
Duke picked the first Core fix on 2026-12-12.

## Done when

1. Every end runs and a closed value stays closed.
   The [cleanup card](../roadmap/keyed-cleanup/PROGRESS.md)
   checks ADR 0157 d5 for a throwing end.
   The API and caps stay the same.
2. All nine lifetime cases pass on the built packages.
   See the [checks](../roadmap/lifetime-fixes/PROGRESS.md).
3. Repeat the performance checks and compare the trials.
   The local report at `6f6367db` records the results.
   The trials stay off main.

## Nine lifetime fixes

Duke requested the nine fixes on 2026-12-14.
See the [card](../roadmap/lifetime-fixes/TODO.md).
