# 0205 A closure that holds state passes

Date: 2026-12-13. Status: accepted (Duke,
2026-12-13: "A, but don't let that be
abused").
Adds to: ADR 0145 (`tinker/plain`), ADR 0149
(a call by name takes the pass away).
From: GitHub #134.

## What the user said

- "A, but don't let that be abused".

## Context

A named function passes `tinker/plain` when
Core, a library or React calls it, or when a
passing function returns it or hands it to a
call ("owned").

ADR 0149 says app code may call a closure by
name. That holds only for a function that
passes already.

So this is a finding (#134, seen on 0.46.0):

```ts
run: ({ items }, { input }) => {
  const live = () =>
    items.get().filter((one) => one.id === input);
  return live().length + live().length;
},
```

Add one line, `queueMicrotask(live)`, and it
passes. The line the check draws is not about
what the function is.

The rule also bends code:

- The reporter wrote the filter twice.
- The writer of the #124 fix had a function
  that reads a resource's own `let`. To pass,
  it became a member of the resource's value.
  Now each user of the resource can call it.
- ADR 0186 quotes a model's log: "inline
  closures to avoid plain functions".

The check has a test for a closure
(`closes`): the body names any name of a
function around it. A name alone as a
statement counts. A `const` of `2` counts.

## Precedent

- **`unicorn/consistent-function-scoping`.**
  "A function definition should be placed as
  close to the top-level scope as possible
  without breaking its captured values." A
  function that captures a value stays where
  it is. ADR 0149 took its rule from here.
- **ESLint `no-unused-expressions`.** "An
  unused expression which has no effect on
  the state of the program indicates a logic
  error." A name alone as a statement reads
  nothing.
- **TypeScript's constant enum expression.**
  A literal, or literals joined by operators,
  is a constant. It can live anywhere.
- **ADR 0186.** A function written inside a
  `run` is a node of the op's `tree`. Its
  branches count in `own` and `weight`.
  "Facts only, no threshold."
- **Where ours is simpler.** Syntax only, as
  ADR 0149. No data flow.

## Decision

1. A named function passes when it is inside
   a passing function and holds state of a
   function around it. It may be called by
   name.
2. State is one of these, of a function
   around it:
   - a parameter: a dep, `ctx`, the input;
   - a local that is not a `const`;
   - a `const` of a value made when the code
     runs: a list, an object, a `new`, a
     call, an `await`;
   - a `const` or a function made from any
     of those;
   - `this`.
3. A `const` of a constant is no state:
   literals, joined by operators or not, and
   another name for a top-level name.
4. A read counts when the body uses the
   value. These do not count: a name alone as
   a statement, a name under `void`, a name
   in a type, a key, a default parameter, and
   a name the function declares itself.
5. One test for both rules. The guard of
   ADR 0149 (a passing function that a call
   names) reads a closure the same way.
6. A function that holds no state stays a
   finding, as before.
7. A closure has no span. In an operation its
   branches and calls show in the op's
   `tree` as `fn(…)`, and count in `own` and
   `weight` (ADR 0186). So a `run` that grows
   closures shows in the diff of
   `tinker.graph`. No threshold is added.
8. The skill says when to use which: a
   closure for a small read of the unit's
   state; an operation for a step worth
   seeing in a trace.

## The trial

A copy of the check with decisions 1 to 5
(`trial-134-one.patch` in the hub folder):

- All 56 tests of the rule passed, with no
  edit.
- The site's `tinker check` said OK.
- 5 honest closures: 0 pass today, 5 pass
  with the pass.
- 16 tries to dress a helper as a closure:
  13 are findings. With a pass that takes
  the old test (`closes`), 8 are.

The 3 tries that pass:

- The value goes into a local that nothing
  reads.
- The value is multiplied by zero.
- The function reads only a list of
  constants.

A first form called every `const` of a value
with no state "no state". The site failed: a
method that fills a `const` list was a
finding. So a made value counts (decision 2).

## What the check does not see

- A value that is read and then not used.
  Review sees that, as ADR 0149 says.
- A resource has no `tree`. A closure in a
  factory does not show in the graph.

## Options considered

- **B, keep the rule.** Duke chose A.
- **A pass with the old test.** It lets 8 of
  the 16 tries through.
- **A cap on closures in a unit.** A
  threshold. ADR 0186 chose facts and no
  score that fails.
- **Only a closure with no branch.** It
  would refuse the reporter's wait loop
  written as a closure. The `tree` counts
  the branch.

## Consequences

- A closure that is only called by name
  passes. No app code has to change for it.
- The guard of ADR 0149 gets stricter. A
  passing function that a call names, whose
  only outer name is a constant or a name
  alone as a statement, is now a finding:
  "a helper, called by name". The site has
  none.
- The release is a minor one.
- The glossary row for "closure" says the
  new meaning.
