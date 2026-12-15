# One write per row

Proposed ADR 0210 decisions 6 to 8.
The model has two row ids, three row actions and two lists.
Two pairs give the same string when joined with a slash.

- SingleWriter checks the row lock.
- Explicit checks that only Retry starts an unknown call again.
- OneTarget checks that a reply cannot change a second form.

Run from this folder.

```sh
statechart Address.tla --config Address.cfg
```

The run reached 1,072 states with no breaks.
The tool draws no chart above 500 states.
The submit chart in ADR 0210 covers one form.
Allowing two actions on one row broke SingleWriter.
Counting a retry as a new write broke Explicit.
Sending a reply to two forms broke OneTarget.

This is a safety check.
It allows a step that changes nothing.
It does not prove that a call ends.
The app tests check request ids, values and late replies.
