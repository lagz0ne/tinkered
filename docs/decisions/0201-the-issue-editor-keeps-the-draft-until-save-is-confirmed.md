# 0201 The issue editor keeps the draft until save is confirmed

Date: 2026-12-12. Status: proposed.
Builds on ADR 0200 decisions 3 to 6.
Applies to the first component in `@tinkered/ui`.

## Why

A user changes an issue title.
The server saves it, but the reply gets lost.
The user cannot tell if the change went through.
A second write could hide someone else's edit.
Waiting forever also keeps the dialog locked.

```mermaid
flowchart TD
  A[Submit version 7] --> B[Server saves version 8]
  B --> C[Reply gets lost]
  C --> D[30 seconds pass since submit]
  D --> E[Could not confirm the save]
  E --> F[Keep the draft and allow close]
```

## Precedent

The template's `issue.move` compares the
version the user saw with the current one.
This follows the version check in ADR 0048 d4.
The draft belongs to the tab.
It does not replace the server's title.

ADR 0141 tells a call that never left
from one that may have reached the server.
ADR 0034 gives an op a clock and a way to
stop waiting.

## Proposed decisions

1. **One editor per tab.**
   Open takes the reason `edit` and the issue.
   Keep its team, id, version and title.
   Each key updates the draft in the cell.
   Close takes `cancel`, `escape` or `outside`.
   Close while editing discards the draft.
   A confirmed save also closes and clears it.
   Refuse a second open while active.
   Refuse changes, submit and close while closed.
   A refused op leaves the cells alone.

2. **One save call per submit.**
   Trim the title and require 1 to 200 characters.
   Check it in the tab and on the server.
   A bad title stays in the form.
   While saving, refuse another submit, an open,
   a change to the draft or a close.
   The editor never sends a retry by itself.
   Core can renew a session after a refusal
   inside one call.
   A stale answer never changes the version
   the editor opened with.
   Only a fresh open can take a new version.

3. **The UI server checks and writes the title.**
   The app supplies a guard for team access.
   The guard has no default.
   Run it before reading an issue.
   Use the UI server's keyed issue cell by default.
   An app can supply its own cell at install.
   Read the issue by team and id.
   If absent, return `gone`.
   If its version differs, return `stale`.
   Otherwise set the title and add one to the
   version in the same step.
   Keep every other field.
   Return `saved` with the new version.
   A lost reply can hide a completed write.

4. **Keep the draft on every fault.**
   Keep the save fault separate from the reason
   for opening or closing.
   Show `stale`, `gone`, `refused`, server `invalid`
   and `missing` as distinct results.
   For a local fault with `sent: false`,
   say the call did not leave.
   A server decode failure rejects the input.
   A lost reply, a client decode failure,
   a server encode failure or a throw can leave
   the result unknown.
   Say “Could not confirm the save.”
   Keep the text available to copy.
   Warn that closing discards it.

5. **Stop waiting after 30 seconds.**
   Start the wait with the submit.
   Use the op's clock and cancel the timer
   if the call finishes first.
   On expiry, signal the call to stop.
   End the wait even if the server never replies.
   Treat the result as unknown.
   Let the user edit or close again.
   A late reply cannot change this draft
   or a later one.
   Stopping the wait cannot undo a write.

## Example

Ana opens issue 9 at version 7.
She types “Fix the clock” and saves.
The server stores version 8.
The reply never arrives.

After 30 seconds Ana sees this message.

> Could not confirm the save.
> Check the issue before trying again.
> Copy your title before closing.

The field still reads “Fix the clock”.
A second submit still names version 7.
It gets `stale` and cannot replace version 8.

## Checks

The [editor model](../states/issue-editor/README.md)
checks the order of steps.
The clock must advance.
The server need not respond.

The package tests must use the public entries.
Use a controlled clock for the deadline.
Test a late reply after a fresh open.
Use two tabs to test the version check.
Run the same save tests with the default cell
and an app cell with extra fields.

## Cost

The deadline adds one timer per pending save.
It gives the user a way out on a broken link.
A very slow save can finish after the wait ends.
The user must check the current title before
starting another edit.
