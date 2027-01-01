# 0176 A test reads the answer of each exit it calls

Date: 2026-11-29. Status: accepted (Duke,
2026-11-29 00:13 UTC, option A: a gate in
`tinker/exit`, not a fact only).
Adds to: ADR 0159 (the exit gate).
Uses: ADR 0147 (the execution id),
ADR 0154 (its own field on the wire),
ADR 0175 (the run store of the `exits`
capsule).
Changed by: ADR 0244. `exits` reads from the run
event that the root still starts. It has no
`start` hook of its own.
Page: Tinker Test Check, v2.

## What the user said

- 2026-11-28 10:04: "golden test, non
  erosion".
- 2026-11-29 00:11: "What was the question".
- 00:13: picked "A. Gate in tinker/exit":
  `tinker check` fails when a test reaches an
  exit and no test reads its answer.

## Context

The exit gate counts reach only.
This test reaches `stale` and checks nothing:

```ts
await rename("Lost edit", 2);
```

This one reads the answer:

```ts
expect(await rename("Lost edit", 2))
  .toEqual({ kind: "stale", version: 3 });
```

Both pass every gate today.
`tinker.effects` (ADR 0175) does not see the
change: a loosened assert changes no write.

In the golden tree, 28 of 49 read exits are
read at one test line only. One loosened line
makes each one unread.

## Precedent

- **Checked coverage** (Schuler and Zeller,
  ICST 2011): count what the asserts read,
  not what ran.
- **Data-flow testing** (Rapps and Weyuker,
  1985): each value made has a later use.
- **Trace context** (W3C): an id on the wire
  links the two sides of one call.
  Ours is the execution id (ADR 0147).

Ours is simpler: one bit per call.
The test got at least one field of the
answer, or it did not.

## Proof

Lab: the golden app of chain step ck12,
0.34.19, its server tests (194 pass, 8 skip).
A `Proxy` on each test call's answer; the
execution id links a call to its server run.
Script: project files
`plans/test-check/lab3/`.

- All tests stay green with the wrap.
- 76 exits in `tinker.graph`:
  - 45 read by a test;
  - 25 not judged: an inner run, or no
    test's call (start hooks, the sweeper,
    the mail pump);
  - 5 plain values (void, boolean): not
    judged;
  - 1 not reached (a page-only operation).
- So 0 findings on the golden tree.
- `issue.rename.do` runs only over a real
  socket. The execution id links each of its
  runs to the test's call.
- The loosened case above, at
  `tests/issues-feature.test.ts:240`: one
  finding, `issue.rename.do stale`.
  The tests still pass.

## Decision

1. `tinker check` fails when a test calls an
   operation, the call reaches an exit, and no
   test reads the answer of that exit.
   The finding is `tinker/exit`, in the exits
   stage, as ADR 0159.
2. A test's call is a run with no run above
   it that a test file starts. The first frame
   of the app's or the tests' own files on its
   start stack is in a test file: a name with
   `.test.`, or a path under `tests/`.
   A start hook, a timer or a socket's message
   is no test's call.
3. A server run answers the call it is inside.
   In one process the run above links them.
   Where a backend's message breaks that chain
   (a real socket), the call's execution id
   links them: the client puts it in the
   call's input, and the server's run of that
   call has it (ADR 0147, 0154).
   The server run's exit must be the call's
   exit. So a read of the call's answer is a
   read of the server run's exit.
   Any op input with a string `execution`
   field gives a link. When more than one open
   call holds one id, the server run links to
   none, and is not judged.
4. A test reads an answer when code in a test
   file (point 2) gets a field of it: a string
   key. `then`, `asymmetricMatch`, `$$typeof`,
   `nodeType`, `constructor` and `toJSON` are
   not reads: `await` and the matchers look for
   them.
   One field is enough: `kind` alone counts.
5. Only an answer that is a plain object or an
   array is judged. A plain value (void, a
   boolean, a number, a string) is not.
6. An inner run is not judged: its answer goes
   to its caller's code. The caller's answer
   and `tinker.effects` judge it.

6a. A lifecycle hook is not judged:
`onStart`, `onSuccess`, `onError`,
`onFinish`. Its answer goes to the
call's lifecycle, not to the caller.
A hook is an op whose input is one of
`transport.hook`'s schemas, as the rpc
skill writes it. A hook with its own
schema is not seen as a hook.

7. One finding per operation and exit, at the
   operation's line. It names the first test
   line, sorted, that called it:

   ```text
   src/issues/ops.server.ts:204 tinker/exit
     `issue.rename.do` answers `stale`, and
     no test reads the answer
     (tests/issues-feature.test.ts:240)
   ```

   One read in any test clears it.

8. The wrap is a `Proxy` of the answer the
   test gets. Only when the check asks
   (`TINKER_READS`, set by `tinker check` as it
   sets `TINKER_EFFECTS`), and only on a test's
   call. The proxy is the one change: a test
   that compares the answer with `toBe` to the
   object itself would see a new object.
   `structuredClone`, `postMessage` and
   `v8.serialize` throw on the proxy: a test
   that clones the answer, or sends it to a
   worker, fails under the check.
   A green test must stay green on the golden
   tree and the template.
9. The facts go to their own file,
   `reads.tsv`, beside `effects.tsv`.
   The check reads them after the tests pass.
10. A page test gives no fact: a page has no
    run store and no file frame (ADR 0175
    point 13). An exit that only page tests
    call is not judged.
11. A scope that does not list `exits` gives
    no fact, as ADR 0173 point 7.
    The call's scope and the server's scope
    each list it.
12. No file to commit, and `--write` does not
    change. This is a gate, not a compare.
13. The testing skill says it: a test reads
    the answer of each call. `await op()`
    alone, or `toBeDefined()`, is a finding.

## Not in this decision

- Reads beyond the first field: which fields,
  and whether a matcher checks them.
- A read by a page test.
- An exit of an inner run that its caller's
  answer does not carry.
