# One submission

See proposed ADR 0210.
Decision 1 gives Single and Pending.
Decision 2 gives KeepsDraft.
Decision 3 gives RetryKey.

The two id values distinguish a replacement id
from one reused after a lost answer.
A busy press changes nothing.
An edit after success starts a new draft.
The model covers one form and one live scope.
It leaves out validation, display, storage and shutdown.
A reply may take forever.
The proof makes no claim about eventual delivery.

Run in this folder.

```sh
statechart Submit.tla --config Submit.cfg \
  --view view.ts --out "$(mktemp -d)"
```

The run reached 14 states and 32 steps.
No rule broke.
The chart leaves out steps that stay in one state.
