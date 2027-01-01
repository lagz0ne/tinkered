# 0244 A run hook reads that the root still starts

Decided by Duke on 2027-01-01 (22:41 UTC, option
"Core gives exits the fact").
Changes: ADR 0176 decision 2, as built: how `exits`
knows a run that a start hook makes.

## The need

Under `tinker check`, the capsule `exits` notes which
answers a test reads. A run that a start hook makes is
no test's call (ADR 0176 decision 2). So `exits` must
know that the root still starts.

It did that with a `start` hook of its own. But Core
gives a root with a start hook a start timeout: one
`sleep` of 10 s on the scope's clock (ADR 0119).

So a test that counts the sleeps of its clock saw one
more, in `tinker check` only. Four tests of an app of
212,000 lines passed alone and failed in the check,
on 0.60.0.

## Precedent

- systemd: a unit is `activating` until its start job
  ends, then `active`. A reader asks for the state. It
  does not join the job.
- Kubernetes: a startup probe holds the other probes
  until the container has started.
- Tinker's start gate (ADR 0127): while a root starts,
  a call from outside waits for `ready`.

## The decision

1. A `run` event has `starting`, a boolean.
2. It is true while the root's start hooks run.
3. A call from outside waits for `ready` (the start
   gate), so its run reads false. That holds on a
   starting handle too.
4. It is false on a root with no start hook, and after
   the start ended: ready, failed, closed or timed out.
5. `exits` has no `start` hook. Its `run` hook reads
   `event.starting`. So it adds no start timer.
6. Only the `run` event has the field. No other hook
   asked for it.

In `exits`, a run with no run above it is a test's
call only when the root does not start:

```ts
const { starting } = event;
const at = up || starting ? undefined : testLine();
```

## As built

- Core keeps no new state. The root's list of start
  hooks is dropped when the start ends. The event
  reads from that list.
- Core grows by 15 B: 25,670 B and 37,844 B with rpc.
  Both caps stay as they are.
- The start machine has no new state and no new step:
  `docs/states/scope-life` stays as it is.
- Impact (ADR 0065): `Capsule.Details["run"]` gains
  one member. Core's `makeRunEvent` is the only
  maker. `packages/cli/src/test.ts` is the only
  reader.

## A limit

A worker run that a start hook leaves going can make
a new run after `ready`. That run reads false. The
old mark followed such work. ADR 0176 decision 2
still reads the stack there: with no frame of a test
file, it is no test's call.

## Not taken

- **Core arms the timer later**, only when a start
  hook waits for more than the hooks inside it. It
  changes the start machine, and Core would guess
  what a hook waits for.
- **Leave it.** A test that counts sleeps sets
  `startTimeout: 0`. Each app finds the trap again.
