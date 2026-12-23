# The warm mutation runner

A Stryker test runner for a package on
Tinker. Core uses it (ADR 0170 d17).

Stryker makes the mutants, the report and
the score. This runner only answers, per
mutant: killed, survived or timeout.

## What it knows about Tinkered

- All of Core's state is in its scopes and
  its modules. New modules are a new Core,
  in about half a millisecond. So one
  process runs every mutant.
- Core reads the clock in one place
  (ADR 0034), and the tests use no mocks.
  So time is virtual: a wait takes none.
- Units are made when a module loads. So
  Stryker calls many mutants static, and
  asks for every test. The imports say
  which tests can see one.

## How a mutant runs

1. A new world: clock, Core, test files.
2. The likely killers run first: the last
   killers, then the tests that reach the
   mutant, then the most kills per ms.
3. A failure counts when that test alone
   fails with the mutant and passes
   without it.
4. If it does not, the order may be the
   cause. The tests run again in the order
   of `bun test`, and that answer counts.
5. A test that forces garbage collection
   must fail three times.

## What a static mutant skips

Every test runs, but for one kind: a test
over 20 ms whose file neither runs nor
imports the mutant's code.

## Files

- `runner.mjs`: the Stryker plugin (Node).
- `worker.mjs`: the warm process (Bun).
- `world.mjs`: one world and its tests.
- `clock.mjs`: virtual time.
- `compile.mjs`: modules as functions.
- `read.mjs`: TypeScript to CommonJS.

## Its limits

- It has the part of Vitest's API that
  Core's tests use. A test that needs more
  fails the dry run, so the lane is red.
- A test that a child process runs sees
  the built Core, never a mutant.

```bash
# In the package's folder, Bun 1.5:
npx stryker run --mutate src/memory.ts
node --test ../../scripts/warm-mutation/
```
