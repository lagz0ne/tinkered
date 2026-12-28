# 0229 A walk of the real app checks each call

> Superseded by [ADR 0240](0240-tinker-walk-is-gone.md)
> (2026-12-28): the walk is gone.

Accepted by Duke on 2026-12-24 (17:10 UTC, option
"Real app walk, plus two calls at once").
Adds to: ADR 0156 (the check), ADR 0219 (state
and lock lines).

The command `tinker walk` came later: ADR 0231.

## What the user said

- "I want the "end-game" tooling for now, so,
  don't rush, take your time, give me the best"
  (2026-12-24 08:05).
- "And are we including pbt and mbt into the
  play?" (08:10).

## The need

A test tries the calls its writer thought of. In
a trial on two apps, 944 small faults went into
the server of one app. Its 251 tests saw 599.

The faults that stay are of three kinds:

- a state that nobody set up;
- a row of another person that a call changes;
- two calls that run at the same time.

## Precedent

- **QuickCheck, fast-check**: a property test. The
  input is made from a description of it.
- **Quviq, Hypothesis stateful tests**: a model
  test. It makes a row of calls and holds each
  answer to a small model.
- **AFLFast**: a fuzzer gives more time to what
  few runs reach.
- **Pairwise tests (AETG)**: most faults need two
  things at once. So the next test is the one that
  brings the most new pairs.
- **Delta debugging (Zeller)**: a long way to a
  fault is made short by leaving out one step at
  a time.
- **Metamorphic tests**: nobody writes the right
  answer. The test knows how two answers relate.
- **Linearizability (Herlihy, Wing), CHESS**: two
  calls at once must end as one after the other.
  The search cuts one call at each of its steps.

## Decision

`@tinkered/cli/walk` gives `walk`, `pgWorld` and
`sqliteWorld`.

1. `walk` starts from the rows in a test database.
   In each state it makes calls of every operation
   from its own input schema. A call that gives a
   new state gives the next place to search.
2. `parts` says what tells two states apart. The
   app writes it, because only the app knows that
   a status matters and a note does not.
   The state with the rarest part goes next. Of
   those, the one with the most new pairs of parts.
3. These rules hold for any app, with no line
   from its writer:
   - no call ends in a raw error;
   - a call that says no writes nothing;
   - a call changes no row that its input and its
     answer do not lead to;
   - a call that names a row does not change
     another one;
   - a call gives the same with other people's
     rows beside it.
4. `always` and `judge` add the app's own rules:
   what must hold of the rows, and a model.
5. `atOnce` runs each two calls at the same time.
   The first call stops after each of its
   statements, and the second one runs there. The
   end must be the end of one of the two orders.
   Each pair runs in a few states. Each way that
   two calls can meet comes first: the same row,
   or two rows in opposite order.
6. The app is not changed. For two calls at once,
   its database address goes through a gate that
   reads the Postgres wire.

## What follows from it

- An operation that is new joins the walk with no
  line of test.
- A schema that says too little of a field needs
  a value from the app: an id, an email, a name.
- `fast-check` is an optional peer: only an app
  that walks installs it.
- It needs a database of its own. The walk writes
  over all rows in it.
- The gate reads the real clock, for it waits for a
  real database and the walk has no scope. That one
  read is marked `@ambientSource`.

## Limits

- It is a large sample, not a proof. It cuts one
  call once. Three calls, or two cuts, are not
  tried.
- Two calls at once work on Postgres only. SQLite
  lets one writer in at a time.
- A read-only call is held to the first and the
  last of the shared rules only.
- It does not see a wrong value that is the same
  each time. For that the app writes a model.
- It adds to the tests and does not replace them.
