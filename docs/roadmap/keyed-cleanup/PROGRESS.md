# A keyed cleanup throws

Duke chose Core cleanup after the review on 2026-12-12.
The fix has its own card, `core/keyed-cleanup`.
The starting point is `ad2b76a9`, Core 0.44.0.

## Goal

Run every end once, last first, even when an end throws.
A held reader must get a new value after its last leave.
Keep the error at the same place the app saw it before.
Keep the API and size caps.

## Verify

Check ADR 0157 d5 at last leave, before a new build
and on close.
Run the state checks and the real path tests.
Run the Core ticket checks.

## Limits

This card covers a throwing end.
It leaves the lifetime of the scope's close hook
and the React changes for their own cards.

## Paths checked

A held reader is the object the caller already has.
The change stays inside Core.
No public symbol changed.

- Last leave stops every source in order.
  Then it runs each end last first.
  Stop reports the first throw, even `undefined`.
  The inputs reset after cleanup if the build had ends.
- A rebuild keeps the first failure for the reader.
  A read inside an end cannot start another build.
- Close reports all errors in order, per ADR 0027.
- Code review found a read inside the second source's end.
  It could rebuild the parent while it was stopping.
  The final check keeps that read on the current build.

The first four tests failed before the change.
Two more failed when the first fix reset the inputs early.
The reviewer's case failed before the read guard.
All seven pass in `tests/resource-keyed-life.test.ts`.
The reviewer cleared the fix before the rebase.
The source, tests and state checks stayed the same on
`568f6f17`.

## State checks

[Run the checks](../../states/keyed-resource/README.md#when-an-end-throws).

- `KeyedCleanup.tla` and `cleanup.cfg`.
  Five rules, 26 states, 0 breaks.
- `KeyedResource.tla` and `watch.cfg`.
  Six rules, 24,044 states, 0 breaks.

## Other paths

A new `scope.resolve(item).get()` inside an end
can create another entry before the old ends finish.
I saw it before and after the fix.
That path needs a separate check of when the map
drops an entry and what a new watch should join.
The guard in this card covers the held reader.

## Local proof

I checked the rebased code at `5ec13fd5`.

- `vp install` and `vp run -r build` passed.
- `vp check` passed with 101 warnings.
- `vp run -r test` passed all 13 tasks.
  Core passed 1,588 tests.
  Four tests in other packages were skipped.
- Core passed all 1,832 tests against the built files.
- The build check caught the word `leave`.
  The build renames a private field with that name.
  The final code uses `last stop`.
- The strict style check still flags existing code.
  No count rose for S02, S04, S10, S14, T07, P04 or P06.
  Jev had no key, so its advisory judges did not run.

The ticket ran its checks without a tag or a local
mutation run.
ADR 0170 puts mutation on the push.

```sh
scripts/ticket.sh --no-mutation --check-only \
  core 157 "Finish keyed cleanup"
```

All 22 checks in `pnpm validate` passed.
Both entries grew by 103 B gzip.

- Without rpc, 24,408 B of 24,684 B.
- With rpc, 35,339 B of 35,513 B.
