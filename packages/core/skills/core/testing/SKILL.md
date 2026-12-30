---
name: testing
description: >
  Use when you add or fix a test in a Tinker
  app: a test of an operation, a cell, a
  capsule, time or chance, or a server and a
  client in one process.
metadata:
  purpose: >
    How to test through a real scope: swap the
    clock, the random source and heavy parts,
    and join two scopes with the memory backend.
  type: sub-skill
  library: '@tinkered/core'
  library_version: '0.62.0'
requires:
  - core
sources:
  - 'lagz0ne/tinkered:packages/core/src/testing.ts'
  - 'lagz0ne/tinkered:packages/core/README.md'
---

# Testing

A test makes a real scope with the capsules the
cmd installs, and calls their exports through the
installs. It swaps time, chance and heavy parts.
Nothing is mocked.

Test helpers come from `@tinkered/core/testing`.
The main entry has none.

## Setup

```ts
import {
  capsule,
  createScope,
  data,
  operation,
} from "@tinkered/core";
import {
  makeTestClock,
  makeTestRandom,
} from "@tinkered/core/testing";

const stamps = data<number[]>({
  label: "stamps",
  initial: [],
});

const stamp = operation({
  label: "stamp",
  depends: { stamps: stamps.controller },
  run: ({ stamps }, { clock }) => {
    stamps.update((l) => [...l, clock.currentTimeMillis()]);
    return stamps.get();
  },
});

const stamper = capsule({
  label: "stamper",
  exports: { stamps, stamp },
});

// the test
const clock = makeTestClock({ now: 1_000 });
const marks = stamper();
const scope = await createScope({
  clock,
  random: makeTestRandom({ seed: 42 }),
  capsules: [marks],
}).ready;

await scope.run(marks.stamp);
clock.advance(500);
const seen = await scope.run(marks.stamp);
// seen is [1000, 1500]
await scope.close();
```

- One scope per test. Close it at the end.
- Assert on what a caller can see: a return
  value, a cell, an error.

## Core patterns

### Swap a part

A preset replaces one heavy unit in one scope.
Name it through the install.

```ts
import {
  capsule,
  createScope,
  resource,
} from "@tinkered/core";
import { preset } from "@tinkered/core/testing";

const compiler = resource({
  label: "build.compiler",
  factory: () => ({ build: (src: string) => src }),
});

const builder = capsule({
  label: "build",
  exports: { compiler },
});

const kit = builder();
const scope = await createScope({
  capsules: [kit],
  presets: [
    preset(kit.compiler, () => ({
      build: () => "fake",
    })),
  ],
}).ready;
```

### Test a capsule as the cmd installs it

```ts no-check
const tide = sea({ size: 4 });
const app = await createScope({
  capsules: [tide],
}).ready;
expect(app.run(tide.press, { input: { x: 9 } })).toBe(1);
await app.close();
```

### Join a server and a client

The `memory` backend joins two scopes in one
process. No socket, no port.

```ts no-check
import { withRemoteDataServer } from "@tinkered/core";
import { memory } from "@tinkered/core/testing";

const server = await createScope({
  capsules: [
    sea.board({ serve: withRemoteDataServer() }),
    sea.api({ implement: seaOps }),
    memory.server({
      services: [sea.board, sea.api],
    }),
  ],
}).ready;

const client = await createScope({
  capsules: [
    memory.client({ peer: server }),
    sea.board({ read: memory.client }),
    sea.api({ remote: memory.client }),
  ],
}).ready;

await client.run(sea.api["wave.press"], {
  input: { room: "a", id: "1", hue: 7 },
});
```

A remote read starts when it has a reader. In a
test, `watch` the read first, then wait for the
value:

```ts no-check
const read = client.resolve(
  sea.board.waves.where({ room: "a" }),
);
const stop = read.watch(() => {});
// after the write arrives
expect(read.get()).toHaveLength(1);
stop();
```

### Ship test tooling with a capsule

A capsule's author puts test tooling in a plain
capsule in a `*.testing.ts` file. Only test files
import it. The build check refuses that file in a
prod bundle.

## Common mistakes

### HIGH: a mock of a module

`vi.mock` hides the graph that the test must
prove. Swap one unit with `preset`, or pass a
fake as capsule config.

### HIGH: a test of a private function

A test that calls an inner function breaks on
each refactor. Call the operation through a scope
and assert on the result.

### HIGH: real time in a test

`setTimeout` and `Date.now()` make a slow test
that fails by chance. Use `makeTestClock` and
`clock.advance`.

### HIGH: an exit that no test reaches [tinker/exit]

An operation's `run` type declares its exits:
each answer `kind`, a hook's refusal, and a plain
return. `tinker check` runs the tests and names
each exit that no test reached.

Wrong:

```ts no-check
// run answers "moved" | "stale" | "gone"
const out = await tab.run(api["issue.move"], call);
expect(out).toEqual({ kind: "moved", version: 2 });
// no test gets "stale" or "gone"
```

Right: a test for each exit the check names. The
test makes the state that gives that answer, runs
the operation through a scope, and asserts on the
answer. The check reads the declared return type:
if the code never gives that answer, no test can,
so make the type smaller. The scope lists the
`exits` capsule first:

```ts no-check
import { exits } from "@tinkered/cli/test";

const scope = createScope({
  capsules: [
    exits({ file: process.env.TINKER_EXITS }),
    board.api({ implement: ops }),
  ],
});
```

In a browser test the scope has no file. It
passes the page's store:
`exits({ store: localStorage })`.

Name each package a browser test imports in
the browser project's `optimizeDeps.include`.
A package that Vite finds mid-run reloads the
page, and a test file fails to import. The
rerun passes, so the run is red by chance
(#130).

If the code has the answer but no state can give
it, remove it from the operation.

An op that returns another op's answer whole
gets each of that answer's kinds as its exits,
also kinds it never reaches. Give it a kind of
its own, with the answer in a field:
`{ kind: "stepped", step }`.

### HIGH: no test reads the answer [tinker/exit]

A test reads the answer of each call. A test
call reaches an exit, and then `tinker check`
asks: did code in a test file get a field of
that answer? `await op()` alone, or
`toBeDefined()`, reads nothing. That is a
finding. It names the exit and the first test
line that called it.

Wrong:

```ts no-check
// reaches "stale", and checks nothing
await tab.run(api["issue.rename"], call);
expect(await tab.run(api["issue.rename"], call))
  .toBeDefined();
```

Right: assert on the answer the test gets.
Compare the whole answer, or read one field of
it:

```ts no-check
const out = await tab.run(api["issue.rename"], call);
expect(out).toEqual({ kind: "stale", version: 3 });
```

One read in any test clears the exit. Only an
answer that is a plain object or an array is
judged. A run inside another operation of the
graph is not judged: its caller's answer is.

### HIGH: an exit that writes other cells [tinker/effect]

`tinker.effects` holds, for each exit a test
reached, the cells written inside that run. A
write by an op it runs counts too. `tinker check`
compares the tests' runs to the file. Each op
and exit whose write sets differ is a finding:

```text
src/issues/ops.server.ts:204 tinker/effect
  issue.rename.do stale:
  writes{issues.events,issues.list},
  file says writes{}
  writes{issues.events,issues.list}:
    tests/issues-feature.test.ts:240
```

The finding is a fact. It does not say which side
is right.

Each set the runs gave has a line under the
finding. It names the test lines that gave it:
sorted, the first 3, then `N more`.
`no test's call` means a start hook, or a timer
that no test's call set, gave it.

A set can also change with no change to the code.
Then a write depends on time or order: a timer,
a queue, a loop that the first caller starts.
One test run has the write inside the run, and
the next has it outside. Start at the test line
that the set names: run that test alone, and see
where the write lands.

Wrong: delete the assert that reads the cell,
then write the file again, so the finding goes
away. The bug stays, and no test can see it.

Right: if the change is meant, run
`tinker check --write` and let the diff of
`tinker.effects` be reviewed. If not, fix the
code. Do not delete an assert and write the file
again to make a finding go away. A set that comes
and goes with no change to the code is a write
that depends on time or order: writing the file
again does not help, so fix that code or its test.
Start at the test line under the finding, when it
names one.

```text
tinker check --write
```

### MEDIUM: code that only tests use [tinker/unused]

A test keeps an operation alive that no user can
reach. With `entries` in `tinker.json`, the files
that start the app, `tinker check` warns of it:

```text
src/doors.ts:17 tinker/unused
  door.count: only tests/doors.test.ts uses it
```

Wrong: write one more test for an exit of such an
operation. The check is green, and nobody uses it.

Right: delete the operation with its tests. If
another file starts it, such as a preview page,
add that file to `entries`:

```json
{ "entries": ["cmds/*.{ts,tsx}"] }
```

### HIGH: a kept answer that a test sees change [tinker/kept]

`tinker build` keeps the answer of an operation
that only reads, until a table it reads is
written. The graph says which ones.

When `tinker.json` has a `build`, `tinker check`
proves each one in your tests. The operation
runs in full, and its answer is compared with
the kept one. A difference is a finding:

```text
src/mail/store.server.ts:40 tinker/kept
  store.list: its answer changed, and no
  operation wrote what it reads
  (tests/mail.test.ts:31)
```

Wrong: a test writes the table with its own SQL,
after the first read. In production only an
operation may write it, so the kept answer is
old there:

```ts no-check
await app.run(list);
db.run("insert into mail values ('hi')");
expect(await app.run(list)).toEqual(["hi"]);
```

Right: write through the operation the app has,
or put the rows in before the first read. If the
test does no write of its own, the operation
reads something the graph does not see, such as
a file. Give that value to it as an input:

```ts no-check
await app.run(list);
await app.run(add, { input: "hi" });
expect(await app.run(list)).toEqual(["hi"]);
```

### MEDIUM: a held transaction waits on a second one

A call with `signal` or `tags` runs in a child
session. A session resource, such as a
transaction, is a second one there. A step that
holds a transaction and calls such a step takes
two connections. With a full pool, it waits
forever (#111).

Test with a pool of one connection. A held
transaction that waits on a second one then
hangs, and the test timeout finds it. One short
transaction per step passes.

```ts no-check
createScope({
  capsules: [bunSql({ url, max: 1 })],
});
```

### MEDIUM: a scope that stays open

An open scope keeps timers and sockets. Close
each scope, and each side of a memory pair.

## Completion

- The test fails without the change and passes
  with it.
- `bun run test` passes.
- `bun run build` passes: its check finds test
  code in a prod bundle.
