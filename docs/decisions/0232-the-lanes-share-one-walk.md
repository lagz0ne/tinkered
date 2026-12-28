# 0232 The lanes share one walk

> Superseded by [ADR 0240](0240-tinker-walk-is-gone.md)
> (2026-12-28): the walk is gone.

Decided on 2026-12-25, from Duke's question (02:55
UTC): "how long is the walk, and how might we speed
it up". Duke's standing rule: "if we can fix and
make it faster, do that autonomously".
Changes: ADR 0231, decision 5 and its second limit.

## The need

A walk of 60 states took 100 s on one app, and one
of 100 states took 24.5 s on another. That is long
for a check of each push.

Where the time of the first one went, for each
call:

- the app itself: 3.0 ms;
- reading the database after it: 1.9 ms;
- the rules: 0.26 ms;
- putting the rows back: 0.13 ms.

Two more facts:

- About 30% of the calls in a state were a call
  made there before. The rows are put back before
  each call, so it could show nothing new.
- With `--lanes 4`, each process made the whole
  walk, and only the pairs were shared.

## Precedent

- **Bulk synchronous parallel** (Valiant, 1990):
  each process does its part of a step, all trade
  what they have, and then all go on.
- **SPMD, as MPI programs do**: each process runs
  the same program and makes the same choices, so
  no process has to give out the work.
- **Stored functions**: Postgres keeps the plan of
  a function for the connection.

## Decision

1. A walk makes each call once in a state. Two
   calls are the same when the person, the
   operation and the whole input are. Two files
   with one name are two inputs.
2. A call is made again beside other people's rows
   as often as before. When each call had its turn,
   it goes on beside the rows of the next state.
3. `pgWorld` makes a function in the database,
   `tinker_walk.read()`, and reads all rows with it.
   Its schema is its own, so the walk does not take
   it for a table of the app.
4. `--lanes <n>` shares the walk too, and it works
   with no `--at-once`. Each lane makes a part of
   the calls of a state. Then the lanes trade what
   they saw, and go to the next state together.
5. The output is the same for any number of lanes.
6. Lanes that are not alike stop the walk, with the
   first thing that differs: the people, the
   operations, the first rows, or a call. A time in
   a row may differ.

## Proof

Alone on a machine with 4 cores, before and after:

- An app on Postgres, 60 states: 105 s; now 75 s with one
  lane and 32 s with four.
- An app on files, 100 states: 23.8 s; now 19.2 s with one
  lane and 12.0 s with four.
- The first app, 20 states and 10 pairs at once,
  four lanes: 67 s; now 25 s.

It sees as much as before:

- Both apps: the same findings before and after.
  One lane and four give the same bytes.
- The app on files, the six hardest planted faults, four
  seeds each: 19 of 24 found before, 19 of 24 now,
  with the same count for each fault.
- The first app with each of its 14 locks taken out
  alone: 14 of 14 found, after what the unchanged
  app reports is taken away.

## Limits

- The app's file must give each lane the same
  people and the same first rows. A random name for
  a person stops the walk.
- An app that answers by what it did before, and
  not by its rows, may answer in another way with
  another number of lanes.
- Four lanes are not four times as fast. The lanes
  wait for the slowest one in each state, and the
  app's start and the last steps are not shared.
- The time of the app itself stays.
