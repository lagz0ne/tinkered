# round

A write in a round waits for the round
([ADR 0152](../../decisions/0152-a-write-in-a-round-waits-for-the-round.md)).
A build a reader starts must not write a cell
([ADR 0157](../../decisions/0157-a-resource-with-config-is-keyed.md)
d7).
`batch` tells readers once, when its work ends
([ADR 0207](../../decisions/0207-batch-tells-readers-once-when-its-work-ends.md)).

The spec: one scope, cells A and B.
Watchers a1 and a2 hear A; b1 hears B.
a1 may write B; b1 may write A, so a chain grows.
Any watcher may throw. The cell's eq may throw.
`LIMIT = 1` stands for the code's 100.
The app makes at most 2 calls.
A call may be `batch`:
it opens a round, as a release does,
and its work makes at most 2 writes.
Each write waits, as a watcher's does.
The work may throw,
or run inside a reader's build.
A batch inside the work,
or inside a watcher,
runs its work at once,
so its writes are the work's or the watcher's.

It describes main at `e61783fb`,
the round in `packages/core/src/index.ts`,
after the fix `0ebef947`,
with `batch` next to `tell`.

## Rules

TLC reached 7,260 states.
13 rules, 0 break.

- **RoundEndsAtRest** — holds, since `0ebef947`
  (card `core/round-stuck-after-eq-throw`;
  the spec showed the break before it).
  ADR 0152 d3 (and d1).
  A round that waits runs after the rounds before it.
  So when no call runs, no round waits,
  and the round flag is off.
- **EveryWatcherTold** — holds, since `0ebef947`
  (card `core/round-stuck-after-eq-throw`).
  ADR 0152 d1, d3.
  Each watcher hears each write, in order.
  Excused, as the ADR allows:
  - the later watchers of a round where one threw (d8);
  - the watchers of rounds that UpdateDepth cut (d6);
  - the watchers of a round whose own eq threw.
- **NoRoundPastLimit** — holds. ADR 0152 d5, d6.
- **DepthRaises** — holds. ADR 0152 d6.
  Past the limit, the first write gets UpdateDepth.
- **FirstErrorToFirstWrite** — holds. ADR 0152 d8.
  Checked only where d6 does not also apply
  (see "No rule yet").
- **NoWriteInRead** — holds. ADR 0157 d7
  (was ADR 0152 d7).
  The spec copies the code's check,
  so this check cannot fail;
  `rounds.test.ts` pins it.
- **NoTellInWork** — holds.
  ADR 0207 d3, d7.
  No watcher hears while the work runs,
  nor at the end of a batch inside it.
  Each hears before `batch` returns:
  EveryWatcherTold, at rest.
- **BatchTellsOnce** — holds. ADR 0207 d4.
  In the batch's own rounds
  a watcher hears its cell once at most.
- **BatchTellsLastOnly** — holds. ADR 0207 d4.
  A watcher hears once when its cell
  ends the work on a value
  other than the one last told,
  and not at all when it ends where it began.
  Checked where no watcher wrote.
- **BatchOrder** — holds. ADR 0207 d6.
  Two cells are told
  in the order of their first write.
- **WorkErrorToCaller** — holds.
  ADR 0207 d8, with ADR 0152 d8.
  The work's error is the first,
  so it goes to the caller,
  after the rounds that wait.
  Checked where ADR 0152 d6 does not also apply.
- **BatchWriteInRead** — holds.
  ADR 0207 d11, ADR 0157 d7.
  A batch in a reader's build
  still raises WriteInRead.
- **NoDeadlock** — holds. From the tool.

A run with each batch rule turned around
reached each of them:
two cells told, a watcher told once,
a cell set away and back,
the work's error, and WriteInRead.
So no batch rule holds for want of a path.

## Chart

`Round.cfg` reaches more than
the chart budget of 500 states,
so the chart is drawn from `Round-chart.cfg`:
the same spec, with one call.
TLC reached 380 states there.
A release needs a write before it,
so the chart shows no release.

```mermaid
---
title: "A write in a round waits for the round (ADR 0152), and so does a batch's (ADR 0207): cells A and B"
---
stateDiagram-v2
  state "Legend" as legend {
    lg0: rest
    lg1: work
    lg2: round
  }
  class lg0 blue
  class lg1 teal
  class lg2 yellow
  s0: Nothing runs
  s1: A write's round: its watchers hear it
  s2: A batch's work runs: its writes wait
  s3: A batch in a reader's build: its work runs
  s4: Waiting rounds run, an error is held
  s5: Waiting rounds run
  s6: A write's round: its watchers hear it, an error is held
  [*] --> s0
  s0 --> s1: you write a cell
  s0 --> s2: you call batch
  s0 --> s3: you call batch in a reader's build
  s1 --> s6: the cell's eq throws: the error is held or a watcher throws
  s2 --> s5: the work returns
  s2 --> s4: the work throws: the error is held
  s3 --> s4: the work writes a cell: WriteInRead is held or the work throws: the error is held
  s3 --> s5: the work returns
  s4 --> s0: the last round ends: the call throws the first error or a round past the limit: UpdateDepth
  s5 --> s0: the last round ends: the call returns or a round past the limit: UpdateDepth
  s6 --> s0: the last round ends: the call throws the first error
  s5 --> s4: the cell's eq throws: the error is held or a watcher throws
  s1 --> s0: the last round ends: the call returns
  s1 --> s5: the next waiting round runs
  s6 --> s4: the next waiting round runs
  class s0 blue
  class s1 yellow
  class s2 teal
  class s3 teal
  class s4 yellow
  class s5 yellow
  class s6 yellow
```

The chart hides `Done`: a step that changes nothing,
true only in the end states.
Steps inside one chart state are not drawn,
such as "a watcher hears the write"
or "the work writes a cell".

## The bug (bug 5)

Card `core/round-stuck-after-eq-throw` fixed it
(`0ebef947`).
Before the fix the spec showed 2 breaks:
RoundEndsAtRest and EveryWatcherTold.
When a cell is made, Core wraps its own eq once,
for the telling only.
In the telling, a throw from that eq
goes to `watcherThrew`.
That ends the round and turns the flag off.
The default `Object.is` cannot throw,
so it is not wrapped.
The write's own compare, before its round,
still calls the eq as it is.
The lines below name the code before the fix.

`tellWrite` sets `inRound = true`
with no `finally` (`index.ts:8845-8849`).
The eq calls in `flushOne` (`:1902`)
and `pendingNsWatchers` (`:1991`)
sit outside every catch.
A throw there leaves the flag on.

Then each later write only queues (`:8843`).
The flag is a module global,
so this hits every scope in the process.

The cold path (a release, `tell`, `:8877`)
catches the same throw.
The spec shows that path holds.

### Path

1. You write cell A. Its first round starts.
2. The cell's eq throws in that first round.
   The write throws. The round flag stays on.
3. You write cell B, in another scope.
   The value lands.
   B's watcher never hears it.

The path test sets it up this way:

- Cell A's eq is `(x, y) => x.id === y?.id`.
- A namespaced watcher of A last heard `null`.
- So the write calls `eq(null, null)`
  in the telling, and it throws.
- Before the bug, B's watcher hears `1`.

## Path tests

- `round-stuck.test.ts` — now in
  `packages/core/tests/statechart/`.
  It passes since `0ebef947`.
  It failed before: that showed the bug.
- `round-eq-throw.test.ts`, next to it,
  holds 4 more cases:
  - an eq throw in a namespaced write
    (it failed before the fix too);
  - an eq throw in a waiting round;
  - an eq throw in a watcher's write,
    before that write's round;
  - a watcher catches that throw:
    its round goes on, in order.
- `paths/round-no-rule-yet.test.ts.txt` — today
  both tests pass. They pin what the code does
  for the 2 cases with no rule yet.
  It waits for Duke's rule
  (card `core/states-rules-undecided`).

Run:

```sh
cd packages/core
bun test tests/statechart/
```

## A batch's chain is one write shorter

A batch's writes wait in its round,
so each is a round of depth 1.
A plain write's own round is depth 0.
So a chain of watcher writes
set off by a batch
raises UpdateDepth one write sooner:
99 watcher writes deep, not 100.
ADR 0207 d11 says only that the limit holds.

## No rule yet

Two cases where no ADR names a winner.
Duke picks a rule
(card `core/states-rules-undecided`).
The third case is in
[resource-life](../resource-life/README.md#no-rule-yet).

### 1. UpdateDepth drops a watcher's error

ADR 0152 d6 says the first write raises UpdateDepth.
d8 says the first error goes to the first write.
When a watcher throws and then the chain
passes the limit, both cannot hold.

What the code does today:
`tooDeep` throws before `failed`
(`index.ts:8898`, `:8912`).
So the watcher's error is lost.

1. You write the cell.
2. Watcher 1 writes the cell again.
3. Watcher 2 throws.
4. The rounds run to depth 101.
5. The write throws UpdateDepth.
   The watcher's error is gone.

Test: `round-no-rule-yet.test.ts.txt`,
the first test. It passes today.

It holds for a batch too.
The work throws,
then a watcher's chain passes the limit.
The call gets UpdateDepth;
the work's error is lost.
ADR 0207 d8 sends the work's error
to the caller; d11 keeps UpdateDepth.
WorkErrorToCaller is checked
only where UpdateDepth is not raised.

### 2. An equal write in a reader's build

ADR 0157 d7: a build a reader starts
"must not write a cell".

What the code does today:
it drops an equal write before the check
(`index.ts:1929` before `:1931`).
So an equal `set` in that build is silent:
no WriteInRead.

Duke decides if an equal `set` is a write.

Test: `round-no-rule-yet.test.ts.txt`,
the second test. It passes today.

## What the spec leaves out

- Layers and sessions: one scope.
  `flushCell` walks child layers;
  a throw in a parent skips the children too.
- Namespaced watchers as their own kind.
  The spec folds them into
  "the cell's eq" and "a watcher".
- Keyed resources woken by a change.
  A woken build may write (ADR 0157 d7);
  a1 and b1 stand for it.
- Write hooks (ADR 0050) and `update`.
- Async watchers and async loops.
  ADR 0152 does not cover them.
- The labels in UpdateDepth (the last 8 cells).
- Equal writes: every write flips the value.
- A release from inside a watcher.
- The eq call in `writeCell` before the round:
  a throw there only fails that write.
- Keyed cells, their parts,
  and the keyed resources that read them
  (ADR 0207 d5): Core's tests pin them,
  `resource-keyed.test.ts` :728 and :746.
- An `async` work (ADR 0207 d9):
  a write after its first `await`
  is a plain write.
- A batch's work that writes the same cell
  in a chain the watchers set off:
  BatchTellsLastOnly skips those calls.

## Rerun

```sh
cd docs/states/round
statechart Round.tla \
  --config Round.cfg \
  --view view.ts --out "$(mktemp -d)"
```

Exit 0: every rule holds.
The batch rules' tests sit in
`packages/core/tests/rounds.test.ts`.
For the chart, run it again
with `--config Round-chart.cfg`.
