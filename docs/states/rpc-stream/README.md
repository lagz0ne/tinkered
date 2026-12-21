# rpc-stream

One rpc stream call and its reader.

- A call stopped by its own signal is cancelled
  for its caller
  ([ADR 0133](../../decisions/0133-a-call-stopped-by-its-own-signal-is-cancelled-for-its-caller.md)).
- `failed` means a throw, a bug
  ([ADR 0154](../../decisions/0154-core-keeps-the-meaning-the-backend-keeps-the-bytes.md)
  d2,
  [ADR 0141](../../decisions/0141-a-fault-says-who-spoke.md)).
- A stream call keeps its signal and tags
  for its stream: the fetch rule
  ([ADR 0169](../../decisions/0169-a-stream-call-keeps-its-signal-and-tags-for-its-stream.md)).

The spec: one stream call,
to a server (memory) or run here (`implement`),
with or without a caller's `signal`,
with or without `tags`.
The op sends 1 value.
Steps: the call answers, values come,
the op ends, the reader breaks,
the signal aborts, the link closes.

The constants `Fetch` and `Release` pick the code:

- `RpcStream.cfg` sets both to `TRUE`.
  The stream ends if the session closes
  or the caller's `onFinish` throws.
- `RpcStream-before-release.cfg` sets only
  `Fetch` to `TRUE` (main `699718ad`).
- `RpcStream-before.cfg`: `Fetch = FALSE`,
  the code before (main `74211a57`).

The lines it models:

- `packages/core/src/rpc.ts`:
  `pull`, `runKey`.
- `packages/core/src/index.ts`:
  `runHookCall`.
- `packages/core/src/rpc-protocol.ts`:
  `watchOver`, `bug`.
- `packages/core/src/memory.ts`: `open`.

## Rules

With `RpcStream.cfg`, TLC reached 406 states.
0 rules break.

- **OwnStopIsNotFailed** — holds,
  since `b0b86a5e` and `62b3364f`
  (card `core/own-signal-stream-failed`).
  ADR 0133 d1; ADR 0154 d2 and ADR 0141.
- **CallerSignalEndsStream** — holds.
  ADR 0133 d4.
- **BreakEndsStream** — holds.
  ADR 0133 d4 and its proof.
- **LinkCloseIsLink** — holds.
  ADR 0141 table, ADR 0154 d2.
- **AnswersAtOnce** — holds.
  ADR 0169 d1: the call answers at once.
- **AnswerKeepsStream** — holds.
  ADR 0169 d1: the answer never stops
  the stream.
- **SignalEndsClean** — holds.
  ADR 0169 d2: the signal ends the loop clean.
- **OwnerReleasesStream** — holds.
  ADR 0028 and ADR 0169 d1, d5.
  A forced session close stops the op
  and removes the caller's signal listener.
- **FailedCallReleasesStream** — holds.
  ADR 0133 d4 and ADR 0169 d5.
  If the caller's `onFinish` throws,
  no reader remains to own the stream.
  The op stops and the listener goes.
- **NoDeadlock** — holds. From the tool.

With `RpcStream-before.cfg`, TLC reached
411 states. 3 rules break.
Card `core/stream-call-session` fixed all 3.

## Chart

```mermaid
---
title: "An rpc stream call and its reader (ADR 0133, ADR 0169)"
---
stateDiagram-v2
  state "Legend" as legend {
    lg0: remote
    lg1: here
  }
  class lg0 blue
  class lg1 teal
  state "Call run here (implement)" as s0 {
    s1: Call sent
    s2: Call sent, with a signal or tags
    s3: Op stopped, listener gone
    s4: Reading
    s5: Reader left (break)
    s6: Reading, the op stopped
    s7: Loop ended clean
    [*] --> s1
    [*] --> s2
  }
  state "Call to a server" as s8 {
    s9: Call sent
    s10: Call sent, with a signal or tags
    s11: Op stopped, listener gone
    s12: Reading
    s13: Reading, the op stopped
    s14: Reader left (break)
    s15: Loop threw link
    s16: Loop ended clean
    [*] --> s9
    [*] --> s10
  }
  [*] --> s0
  [*] --> s8
  s1 --> s4: the call answers
  s9 --> s12: the call answers
  s2 --> s4: the call answers
  s10 --> s12: the call answers
  s2 --> s3: onFinish throws
  s10 --> s11: onFinish throws
  s9 --> s13: the call answers
  s10 --> s13: the call answers
  s2 --> s6: the call answers
  s1 --> s6: the call answers
  s4 --> s5: the reader breaks
  s4 --> s6: the op ends or the caller's signal aborts
  s12 --> s13: the link closes or the op ends or the caller's signal aborts
  s12 --> s14: the reader breaks
  s13 --> s14: the reader breaks
  s13 --> s15: the loop reaches the end
  s6 --> s7: the loop reaches the end
  s6 --> s5: the reader breaks
  s13 --> s16: the loop reaches the end
  s4 --> s3: the session closes
  s12 --> s11: the session closes
  class s1 teal
  class s2 teal
  class s3 teal
  class s4 teal
  class s5 teal
  class s6 teal
  class s7 teal
  class s9 blue
  class s10 blue
  class s11 blue
  class s12 blue
  class s13 blue
  class s14 blue
  class s15 blue
  class s16 blue
```

The chart hides `Done`: a step that changes nothing,
true only in the end states.

## Before the stream fix

With `RpcStream-before-release.cfg`,
TLC reached 406 states.
Two rules break on these paths.
The caller's signal stays live on both.

- **FailedCallReleasesStream**.
  The op starts.
  The caller's `onFinish` throws.
  The caller gets no reader.
  The op keeps running.
- **OwnerReleasesStream**.
  The call answers.
  The op sends a value.
  The reader takes it and pauses.
  The session closes.
  The local op keeps running.
  Over memory the op ends,
  but the listener stays.

The model stops at these exits.
It does not say what another read would return.

## Before ADR 0169: a signal or tags cut the stream

Card `core/stream-call-session`.
It also closes card `core/local-stream-signal`.

A call with a `signal` or `tags`
ran in its own child session (ADR 0090).
That session ended when its body returned,
as a transaction callback does.
A stream call returns its reader at once.

### Path 1: AnswersAtOnce

1. You call a stream run here with tags.
   The op runs.
   The call cannot answer:
   its session waits for the op to end.

### Path 2: AnswerKeepsStream

1. You call a remote stream with a signal.
2. The call answers.
   Its session ends and stops the watch.
   The reader gets only what came before.

### Path 3: SignalEndsClean

1. You call a stream run here with a signal.
   The call waits.
2. The caller's signal aborts.
3. The call answers.
4. The loop reaches the end.
   It throws Core's `AbortError`.

The fix (ADR 0169):

- A stream key's call opens no child session
  (`runHookCall` in `index.ts`).
- The caller's signal aborts the stream's leave,
  as a break does (`leaving` in `rpc.ts`).
- The call's tags bind the stream's own run.

## Path tests

- `packages/core/tests/rpc-lifecycle.test.ts`:
  both paths above, here and over memory.
  All four fail on `699718ad`.

- `packages/core/tests/statechart/rpc-stream-paths.test.ts`:
  - path 1 of bug 14 (OwnStopIsNotFailed);
  - a stream run here with a signal
    answers at once, and the signal ends it
    clean (paths 1 and 3);
  - an aborted signal runs nothing (ADR 0169 d4);
  - a stream that ends drops its listener
    on the caller's signal (ADR 0169 d2);
  - a stream run here with tags answers at once,
    and its op reads the tags (ADR 0169 d3);
  - a stream call's tags reach its lifecycle
    hooks, here and remote (ADR 0169 d3).
- `packages/core/tests/kit/backend.ts`,
  on memory and on ws (path 2):
  - a stream with a signal reads until
    the signal aborts;
  - a stream with tags reads until
    the reader leaves;
  - an aborted signal reads nothing,
    and the server runs nothing.

Each one fails before the fix.

Run:

```sh
cd packages/core
bun test tests/rpc-lifecycle.test.ts
bun test tests/statechart/rpc-stream-paths.test.ts
```

## What the spec leaves out

- `stop()` from outside the loop
  (the same end as a break).
- A fault from the server (refused, invalid),
  and a throw in the op.
- Two loops on one reader (the one-waiter `wake`).
- A signal that aborted before the call
  (ADR 0169 d4; tested, not modelled).
- More than 1 value.

## Rerun

```sh
cd docs/states/rpc-stream
statechart RpcStream.tla \
  --config RpcStream.cfg \
  --view view.ts --out "$(mktemp -d)"
```

Exit 0: every rule holds.
With `--config RpcStream-before-release.cfg`:
exit 1, 2 rules break.
With `--config RpcStream-before.cfg`:
exit 1, 3 rules break.
