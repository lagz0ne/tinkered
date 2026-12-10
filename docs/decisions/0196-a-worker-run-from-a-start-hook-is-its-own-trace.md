# 0196 A worker run from a start hook is its own trace

Date: 2026-12-09. Status: accepted (Duke,
2026-12-09 05:42 UTC, option B). Duke changed
decisions 1 and 2 on 2026-12-10 (pick A, the
wide link).
Issue: #113.
Changes one line of ADR 0187 decision 6: "A run
inside start is a child of its span, while the
span is open." That line still holds for every
role but `worker`.

## What the user said

Duke, 2026-12-09 05:42 UTC, on the two options
for #113: "#113 watch spans share the start
trace: B".

Duke, 2026-12-10, on the two picks of the
review:

- "#113 pick 1: which stream rounds get the
  link: A"
- "#113 pick 2: a scope that was given an
  outside trace: A"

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
   A hook's `run` with `role: "worker"`, from
   a capsule's start hook, opens its span with
   no parent. It is the first span of a new
   trace. This holds after the start span has
   ended too: a stream that opens again, or a
   keyed part's stream that opens when a reader
   joins. One exception: a root that was given
   a trace (see "Not in this decision").

2. **Its span links the start span.** The span
   has one `link` event. Its `traceparent` names
   the start span, in the text a transport
   sends (ADR 0076). The `capsule` attribute
   stays. The link is written after the start
   span has ended too, so every round of a
   stream looks the same.

3. **Every other role stays a child.** A run
   with `setup`, `handler` or `state` is a child
   of the start span, as ADR 0187 6 says. A log
   inside start still goes on the start span.

4. **A close hook follows the same rule.** A
   worker run from a close hook is a root that
   links the close span, also after that span
   has ended.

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
- **The strict link: only while the hook's span
  is open.** 1 B more. A round that opens again
  and each keyed round would be roots with no
  link. Not chosen, by Duke's pick on
  2026-12-10.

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
- A root made with `createScope({ trace })`.
  It gives that trace to every span with no
  parent. A worker run there has no parent and
  has its link, but it stays in the given
  trace. A known limit (Duke, 2026-12-10,
  pick 2).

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
  start span.
- The link's last field is the hook span's
  sampled flag, as `transport.protocol` writes
  a `traceparent`. The test build wrote `01`
  always.
- remoteData installs its rpc wire first, so
  its cells' capsule is `remoteData[2]`. The
  stream runs link `remoteData[2].start`.
- A worker run in a root made with
  `createScope({ trace })` stays in that trace
  (see "Not in this decision").
- Size: 24195 B to 24305 B without rpc, 35097 B
  to 35236 B with rpc. The test build cost less;
  it had no close hook path and a fixed flag.
