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
