# Core cleanup after the review

Mission page: `docs/missions/core-react-review.md`.

## Mission

Keep a failed end from skipping another end
or giving a closed value to the next reader.
Duke accepted the first Core fix on 2026-12-12.

## Success

Run the ends last first.
Report the failure and rebuild on the next watch.

## Not in

Keep unrelated review items on separate cards.

## Must not

Keep the public API and size caps.
Coordinate the board and push with the UI lead.

## Verify

Read [the cleanup checks](../roadmap/keyed-cleanup/PROGRESS.md).
Run [the lifetime checks](../roadmap/lifetime-fixes/PROGRESS.md).

## Lifetime fixes

Duke asked to fix all nine findings on 2026-12-14.
Use [the card](../roadmap/lifetime-fixes/TODO.md).
Keep the public types, close rules and size limits.
Check the public cases before and after each fix.

## Five follow-up fixes

Duke requested all five fixes on 2026-12-15.
Read [the checks](../roadmap/five-fixes/PROGRESS.md).
Keep the performance trials local.

## Three more fixes

Duke asked to fix the three measured cases on 2026-12-15.
Read [the card](../roadmap/three-fixes/TODO.md).
Keep the public API and both size limits.
Check lines in the built files before and after the change.

## Closed React views

Duke asked to fix both cases and continue.
Follow the [idle card](../roadmap/idle/TODO.md).
Check both provider types before another render.
Keep the public API and compare timings on the queue.

## Provider imports

Duke asked to continue after the idle fix.
Compare [single provider imports](../roadmap/split/TODO.md)
with 4505e592 and the build before the idle fix.
Keep the same behavior and public types.

## Playground benchmark

Duke asked for versions and fair work across all candidates.
Read the [results](../roadmap/split/PROGRESS.md).
Build the site after the packages.
Check the installed versions before a run and in the sorted results.
Use a test clock for page checks.
Use the queue for speed claims.

## Repeat the performance review

Duke asked for more rounds until the review finds no high issue.
Follow the [review card](../roadmap/sweep/TODO.md).
Recheck retained values and repeated work on built Core and React.
Keep the public API and the size caps.

## Stopped cell watchers

Duke approved the small Core fix.
Keep the React trial private.
A used stop must release the listener and the cell.
The last stop must release the old value even inside `eq`.
Run `vp test tests/watch-lifetime.test.ts` in `packages/core`.
Check the Core ticket and both hosted runs.

## Release 0.48.2

Duke approved the patch release for stopped cell watchers.
Include the keyed build fix on main.
Keep the React trial private.
Run `node scripts/release-check.mjs 0.48.2`.
Check all six packages on npm after CI and mutation pass.

## Release grouped reads

Duke requested release and continued trials on 2026-12-16.
Target 0.49.0 for the new read form.
Keep the size caps and use the current release workflow.

### Impact

The React hook accepts fixed tuples of two or more sources.
Each position has its own value type.
Existing single reads keep their signatures.
The CLI graph must follow each source it can name.
The site can read both cells during render.
Core may expose an internal check only if it fits the size caps and passes review.
The release check covers all six packages.

Use the grouped read in ADR 0213.
The CLI follows lists in the call, including lists wrapped in a type check.
The release keeps the earlier Core.
The counter missed both caps.
Run future trials in a pinned tree with the same playground subjects.
