# 0196 A worker run from a start hook is its own trace

Date: 2026-12-09. Status: accepted (Duke,
2026-12-09 05:42 UTC, option B).
Issue: #113.
Changes one line of ADR 0187 decision 6: "A run
inside start is a child of its span, while the
span is open." That line still holds for every
role but `worker`.

## What the user said

Duke, 2026-12-09 05:42 UTC, on the two options
for #113: "#113 watch spans share the start
trace: B".

The reporter, on #113: "A watch (or any loop
that a capsule's start opens and that outlives
the start) is the root span of its own trace,
with a link to the start span that opened it."

## Context

- Since 0.37.0 a capsule's start is a span, and
  a run inside start is its child (ADR 0187 6).
- remoteData opens one stream per key in its
  start. A stream lives as long as the client.
- So each `ws.watch` span is a child of a start
  span that ended in milliseconds.
- The start trace grows to the whole life of
  the client. Every watch of one client is in
  that one trace.
- A search by duration or by error finds the
  start trace, not the watch that failed.
- A stream that opens again after a lost link
  has no open start span. Its span is a root.
  So the first round of a stream and a later
  round differ today.
- The reporter's test counted one trace per
  watch. It passed on 0.36.12 and fails on
  0.37.0.

## Precedent

- **OpenTelemetry, links between spans.** A
  span can link a span of another trace that
  caused it. Its messaging rules link a receive
  to its send.
- **Tinker's own push.** `remoteData.receive` is
  a root with a `link` event that holds the
  `traceparent` of the `remoteData.send`.
- **A POSIX daemon.** A process that runs on
  leaves the session of the shell that started
  it. The shell's job ends without it.

Ours is simpler: no new option. The role that
a hook already gives says which run goes on.

## Decision

1. **A worker run from a start hook is a root.**
   A hook's `run` with `role: "worker"`, called
   while the capsule's start span is open, opens
   its span with no parent. It is the first
   span of a new trace.

2. **Its span links the start span.** The span
   has one `link` event. Its `traceparent` names
   the start span, in the text a transport
   sends (ADR 0076). The `capsule` attribute
   stays.

3. **Every other role stays a child.** A run
   with `setup`, `handler` or `state` is a child
   of the start span, as ADR 0187 6 says. A log
   inside start still goes on the start span.

4. **A close hook follows the same rule.** A
   worker run from a close hook is a root that
   links the close span.

5. **A run hook does not.** A worker run that a
   run hook starts stays a child of the run it
   is in. That run is the work; it has not
   ended.

6. **remoteData's stream runs are workers.** The
   run that keeps a plain key's stream open,
   and the run that keeps a keyed part's stream
   open. So the first round and a later round
   of a stream are both roots.

## Code

```ts
const pump = capsule({
  label: "pump",
  hooks: {
    async start({ next, run }) {
      await run(warm, {}, {
        role: "setup",
        explain: "Warms once",
      });
      await run(beat, {}, {
        role: "worker",
        explain: "Runs on",
      });
      return next();
    },
  },
});
```

- `pump.warm` is a child of `pump.start`.
- `pump.beat` is a root. Its `link` event names
  `pump.start`.

## What changes for `role`

- Until now `role` was only what devtools show
  (the glossary row "meta").
- Now `worker` also means: this run goes on
  after the hook that started it.
- A capsule that says `worker` for a short run
  in start gets a root for it. It says `setup`
  to keep the child.
- A capsule that starts a long run in start
  with another role keeps today's trace until
  it says `worker`.

## Options considered

- **Keep ADR 0187 6 as built.** No bytes. Not
  chosen: the start trace of a client is as
  long as the client, and the first and later
  rounds of one stream differ.
- **A new option on `run`, such as `apart`.**
  Not chosen: a new name for what `worker`
  already says.
- **Every run in start is a root.** Not chosen:
  a setup run is part of the start. ADR 0187
  made it a child for that reason.
- **Cut the parent when the start span ends.**
  Not chosen: a span's parent is set when the
  span opens, and a sent span cannot change.
- **Only remoteData, by a private path.** Not
  chosen: a capsule of an app or of another
  package that starts a loop has the same need.

## Cost

- **Size, measured on a test build** (branch
  `spike/113-worker-root`, on main `4d7844c8`):
  95 B more without rpc, 118 B more with rpc.
- Main today is 24195 B of 24684 B without rpc
  and 35097 B of 35513 B with rpc. The card
  measures both again.
- `core/paged-read` (ADR 0195) draws on the
  same room after this.
- **One test in this repo changes**: the site's
  O3 goes back to one trace per watch.
- **An app's trace view changes at upgrade**
  for each worker run in a start hook: it
  leaves the start trace. A test that counts
  on the old parent changes with it.
- On the test build, the Core, bun and devtools
  tests pass with no other change.

## Not in this decision

- `load` and `settle` with `role: "worker"`.
  They are as before.
- A run that a resource or an op starts, with
  no hook.
- A link from the start span to its workers.
  The link goes one way, from the worker.
- A real OTel link in an exporter. The `link`
  event is what Core has today, for a push too.

## Terms

- **worker (a role)** — A run that goes on
  after the hook that started it. From a start
  or close hook it is the root of its own
  trace, with a link to that hook's span.

## Tickets

1. **core/worker-root** — the rule in Core, the
   two remoteData runs, one test per decision
   1 to 6, the site's O3, the glossary row
   "meta", the `core/capsule` skill, the
   changelog; both sizes on the card.

## As built

Card core/worker-root, 2026-12-09.

- A hook's `run` with `role: "worker"` hands
  Core the hook's own span. Core opens the run
  with no parent, and the run's first span takes
  one `link` event to that span.
- A run hook has no span of its own. So its
  worker run gets no link and stays a child of
  the run it is in (decision 5).
- The link holds after the hook's span ended
  too. A keyed part opens its stream when a
  reader joins it, after start. A plain key's
  stream opens again after start. So every
  round of a stream, plain or keyed, links the
  start span. Decision 1 speaks of an open span
  only; a run after the span ended was a root
  already.
- The link's last field is the hook span's
  sampled flag, as `transport.protocol` writes
  a `traceparent`. The test build wrote `01`
  always.
- remoteData installs its rpc wire first, so
  its cells' capsule is `remoteData[2]`. The
  stream runs link `remoteData[2].start`.
- A root that joined a remote trace
  (`createScope({ trace })`) gives that trace
  to every span with no parent. A worker run
  there has no local parent, but it stays in
  the remote trace. It is not a new trace.
- Size: 24195 B to 24305 B without rpc, 35097 B
  to 35236 B with rpc. The test build cost less;
  it had no close hook path and a fixed flag.
