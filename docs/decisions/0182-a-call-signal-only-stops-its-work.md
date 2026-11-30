# 0182 A call's signal only stops its work

Date: 2026-11-30. Status: accepted (Duke,
2026-11-30 13:36 UTC, option A).
Changes: ADR 0090.
Issue: #86.

## What the user said

- 13:36: picked "A: a signal only stops work".

## Context

ADR 0090 gave a call with a `signal` a child
session.
The child owned the action and its cleanup.
It also kept the call's cell writes.
So the writes were gone when the call ended.

The repro: a capsule's start hook runs `pump`
with a signal.
`pump` adds 1 to a cell.
The root still read 0.
The same call with no signal gave 1.

A signal changed where data lands.
No reader of the call site can see that.

## Precedent

- **`fetch(url, { signal })`.** The signal
  stops the request. It changes nothing else.
- **Go `context.WithCancel`.** The new context
  stops work. It keeps the parent's values.
- **.NET `CancellationToken`.** A token only
  asks the work to stop.
- **ADR 0169.** A stream call already gives
  its signal to the stream, with no session.

## Decision

1. A call with a `signal` and no `tags` writes
   cells where its caller writes them.
   A write is seen at once, as with no signal.
2. The child still owns the action, its
   subflows, its session resources and its
   cleanup (ADR 0090).
3. An abort still seals the child's writes.
   A write after the abort fails, as before.
4. An already-aborted signal still starts no
   body (ADR 0090).
5. Such a child is a cancel scope, not a
   session. No `session` hook runs for it.
6. A call with `tags` opens a session of its
   own, as before (ADR 0038). With a signal
   too, that session keeps its writes and runs
   the `session` hooks.

## Why no session hook

A `session` hook may keep its own state in a
cell for each session.
remoteData does this for ADR 0180.
With decision 1, that write would land at the
caller.
A load with a signal then broke the next
session's commit.
A cancel scope opens no session, so the hook
has nothing to keep.
The writes of the call reach the caller's
session, and that session holds them.

## Code

```ts
const mail = capsule({
  exports: { tries, pump },
  hooks: {
    async start({ next, run }) {
      const done = await next();
      await run(pump, { signal }, meta);
      return done; // the root reads 1
    },
  },
});
```

## Cost

- No new API.
- The no-rpc chunk grows by 60 B.
  Its cap goes from 23,550 B to 23,610 B.
- It adds no module-level name, so the hot
  names keep their one-byte V8 slots.
- The run-life spec models the life of the
  call, not its data. It does not change.
