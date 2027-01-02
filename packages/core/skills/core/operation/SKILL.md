---
name: operation
description: >
  Use when you add or change an action in a
  Tinker app: its label, input shape, deps, run
  body, how to call it, or how it fails. Also
  when a check prints tinker/plain,
  tinker/floating, tinker/graph or
  tinker/graph-rule, or for a Workflow SDK flow.
metadata:
  purpose: >
    How to write, call and fail an operation,
    and why a plain helper function is not
    allowed in app code.
  type: sub-skill
  library: '@tinkered/core'
  library_version: '0.69.0'
requires:
  - core
sources:
  - 'lagz0ne/tinkered:packages/core/src/main.ts'
---

# Operation

An operation is an action: a label, an input
shape, its deps and a `run`. Each call is a span.

## Setup

An operation lives in a capsule's file. Others
reach it through the capsule's install.

```ts
import {
  capsule,
  createScope,
  data,
  operation,
} from "@tinkered/core";
import { z } from "zod/mini";

// src/wave/index.ts
const hues = data<number[]>({
  label: "wave.hues",
  initial: [],
});

const press = operation({
  label: "wave.press",
  input: z.object({ x: z.number(), y: z.number() }),
  depends: { hues: hues.controller },
  run: ({ hues }, { input, clock, random }) => {
    const hue = Math.floor(random.next() * 360);
    const at = clock.currentTimeMillis();
    hues.update((list) => [...list, hue]);
    return { hue, at, x: input.x };
  },
});

export const wave = capsule({
  label: "wave",
  exports: { hues, press },
});

// cmds/main.ts
const sea = wave();
const scope = await createScope({
  capsules: [sea],
}).ready;
const { hue } = await scope.run(sea.press, {
  input: { x: 1, y: 2 },
});
```

- `label` is the span's name. Write it as a plain
  string, one per operation.
- `input` checks the raw input at the door. Bad
  input fails with `DataValidationFailed`.
- Take time from `clock` and chance from
  `random`. A test swaps both.

## Core patterns

### Call an operation from an operation

Name it in `depends`. Then call it.

```ts
import { operation } from "@tinkered/core";
import { z } from "zod/mini";

const double = operation({
  label: "math.double",
  input: z.number(),
  run: (_, { input }) => input * 2,
});

const quad = operation({
  label: "math.quad",
  input: z.number(),
  depends: { double },
  run: ({ double }, { input }) => {
    const twice = double.run({ input });
    return double.run({ input: twice });
  },
});
```

A dep that is an operation has `run` and
`settle`, as a scope has. A dep on the same
capsule's unit names it bare, in the same file.
A dep on another capsule's op is a slot the cmd
fills from an install (see the capsule skill).

### Read the result without a throw

```ts
import {
  capsule,
  createScope,
  operation,
} from "@tinkered/core";

const risky = operation({
  label: "job.risky",
  run: () => 1,
});

const job = capsule({
  label: "job",
  exports: { risky },
});

const work = job();
const scope = await createScope({
  capsules: [work],
}).ready;
const result = await scope.settle(work.risky);
if (result.status === "success") result.value;
if (result.status === "failed") result.error;
if (result.status === "cancelled") result.reason;
```

- `run` answers the value or throws.
- `settle` answers one of three: `success`,
  `failed` or `cancelled`.

### Put a call's facts on its span

A span holds the op's own `tags`. The `tags`
of a call are not on it. The run writes them:

```ts no-check
if (obs.span) obs.span.attributes["tenant.id"] = tenant;
```

`obs` is the run's `ctx.obs`. Its `span` is
unset when nothing observes the scope.

### A durable flow: the Workflow SDK

The [Workflow SDK](https://workflow-sdk.dev) finds
a workflow and a step by a directive, so they are
plain functions. Put them in a flow file: a name
that ends in `.flow.server.ts` (or `.flow.ts`).
There, `tinker/plain` lets them pass (ADR 0148).

```ts no-check
// src/naming/naming.flow.server.ts
export async function nameFlow(idea: string) {
  "use workflow";
  return await suggest(idea);
}

async function suggest(idea: string) {
  "use step";
  return callOperation("naming.suggest", { idea });
}
```

- Keep a flow function thin: it awaits hooks,
  sleeps, and calls operations by name.
- The logic stays in operations. A step cannot
  import a cell: the SDK bundles it on its own.
- A step can run again after a crash. Make each
  step safe to repeat.
- The directive is first in the body. A helper
  beside it in the file still fails.

## Common mistakes

### HIGH: a plain function [tinker/plain]

A helper has no span and no deps. A trace cannot
show it, and a tool cannot draw it.

Wrong:

```ts no-check
function nextHue(seed: number) {
  return Math.floor(seed * 360);
}
```

Right: make it an operation and name it in `depends`,
as `double` above, or a closure: see below.

Check: `tinker check` prints each one's file and line.

### HIGH: a helper, called by name [tinker/plain]

A function that Core, a library or React calls
passes. If your code calls it by name, it is a
helper again.

Wrong:

```ts no-check
const add = useCallback((a, b) => a + b, []);
add(1, 2);
```

Right: make `add` an operation. Or keep a
closure, which may be called by name:

```ts no-check
const live = () =>
  items.get().filter((one) => one.id === input);
return live().length + live().length;
```

A closure sits in a `run`, a factory or a component
and uses its state: a dep, `ctx`, the input, a `let`,
a value it made, or the `this` of a function around
it. A `let` nothing assigns again is read as a `const`.
A constant is no state, nor a name alone as a
statement or under `void`. Use a closure for a small
read of the unit's state, an operation for a step worth a trace.

Check: `tinker check` prints the helper and its call.
A callback takes a dep's `run`: `setTimeout(flip.run)`.

### HIGH: `name` in place of `label`

```ts expect-error
import { operation } from "@tinkered/core";

const bad = operation({
  name: "wave.press",
  run: () => 1,
});
```

### HIGH: a call that nobody awaits [tinker/floating]

A scope answers each call with a promise. A call
with no `await` loses its error.

Wrong:

```ts no-check
scope.run(sea.press, { input: { x: 1, y: 2 } });
```

Right: `await scope.run(...)`, or keep the
promise and await it later.

### HIGH: the code graph differs from tinker.graph [tinker/graph]

`tinker.graph` holds one line per operation: its
exits, the faults its calls of a contract member
can end with (`faults{}`), the cells and
operations its `run` reads, writes and calls,
the resources its `depends` names
(`uses{}`), what `run` takes from outside
(`needs{}`) and the tables it touches
(`tables{}`), then its tree of branches and calls,
its weight, depth and reach. The lines are facts.
`tinker check` builds them from the code. Each
line that differs from the file is a finding.
The first line names the format
(`# tinker.graph 8`). A file of an older format
is one finding: run `tinker graph --write` once.
The graph ends with one `outside` line per
top-level folder of code outside `src/`, `cmds/`
and `tinker/`: its files and lines of code.

The finding never judges the change. You judge
it.

An empty set means "none". A `?` means the graph
could not see: a dep handed on (passed to a
function, put in an array, given another name),
the deps handed on whole, a call it does not
know, a dep it cannot name (a member of a bare
`rpc` const, a member through a capsule whose
`label` or `exports` object is not written in
the call, a key not written in the code or not
in the contract, a capsule export it cannot
read, a label not written as a string), a tag
that holds a cell or a read, or a `run` passed
by name. A tag
that holds a union of unit kinds, or a held cell
that `run` never uses, may show no `?`.

What each part names, and the view, hook, serve
and mark lines: [graph lines](references/graph-lines.md).

Wrong: a move now writes a cell it did not, and
nobody read that.

```ts no-check
list.set({ ...now, state: input.state });
audit.set({ id: input.id, by: me });
```

```text
issue.move.do: writes{issues.audit.set,
  issues.list.set}, tinker.graph says
  writes{issues.list.set}
```

Right: read the change. If you meant it, run
`tinker graph --write` and commit the file. The
reviewer reads its diff. If you did not mean it,
fix the code.

### HIGH: one check written in two operations

`tinker.graph` shows each place that reads a
cell. Read it before you write a check, and
again in the diff after `tinker graph --write`.

- Before: find the lines that read the cell your
  check needs. If an operation already makes
  that check, call it.
- After: a cell in `reads{}` on a new line, for
  the same check, is a copy. Move the check into
  one operation, and call it from each.

Wrong: each change reads the lock itself.

```text
doc.edit.do reads{docs.locked.of, ...
doc.share.do reads{docs.locked.of, ...
doc.delete.do reads{docs.locked.of, ...
```

Right: one operation reads it. The others call
that operation.

```text
docs.canEdit reads{docs.locked.of}
doc.edit.do calls{docs.canEdit}
doc.share.do calls{docs.canEdit}
doc.delete.do calls{docs.canEdit}
```

The rule then changes in one place. A copy that
a later change misses is a bug.

When a rule changes, the graph lists each
operation that reads its cell or calls its
check. Change each one.

Then write the rule in `tinker.json`. The check
holds it from then on (ADR 0167):

```json
{ "graph": { "rules": [
  { "writes": "docs.title",
    "calls": "docs.canEdit",
    "except": {
      "doc.create.do": "No doc yet."
    } },
  { "writes": "docs.body",
    "calls": "docs.canEdit" },
  { "uses": "drizzlePg.tx",
    "calls": "perm.canLead",
    "except": {
      "workspace.create.do": "No lead yet."
    } }
] } }
```

- `writes`: a cell pattern. `*` stands for one
  label part or more. `docs.*` holds
  `docs.locked`, not `docs`.
- A `*` pattern holds every cell under it, the
  page's own cells too. `docs.*` holds
  `docs.me`, which a sign-in op writes in the
  page: a finding. Name the server cells, as
  above, or put the page op in `except` with its
  reason.
- `uses`: a resource pattern, in place of
  `writes`. A server op that keeps its rows in a
  database writes through a resource: its
  `writes{}` is empty, its `uses{}` is not.
- A rule has `writes` or `uses`, never both.
- `calls`: the operation that makes the check.
- `except`: an operation, with its reason.

### HIGH: an operation writes a cell or uses a resource but skips its check [tinker/graph-rule]

A graph rule in `tinker.json` names a cell
pattern (`writes`) or a resource pattern
(`uses`), and an operation. Each operation that
writes a cell or uses a resource that matches
must reach that operation in `calls{}`, directly
or through an operation it calls. The rule's own
operation is exempt.

A `?` or a `slot:` call in `calls{}` on the way
is a finding too: the check cannot see which op
runs, so the rule cannot be proved.

An op the graph has no line for, such as an rpc
member, ends the way: the graph does not follow
the call to the server.

Wrong: a new change writes the doc, and skips
the check.

```text
src/docs/ops.server.ts:40 tinker/graph-rule
  doc.rename.do writes{docs.title.set},
  calls has no docs.canEdit
src/members/ops.server.ts:12 tinker/graph-rule
  members.invite uses{drizzlePg.tx},
  calls has no perm.canLead
```

Right: call the check from the operation, as a
dep. If the operation must not make the check,
add it to the rule's `except`, with the reason.
For a `?`, write the call so the graph can see
it.

### MEDIUM: a long run body

Wrong: one `run` holds each step, inline or in a
callback. It grows, and no span shows a step.

Right: move a step to its own operation, named in
`depends` (Fowler's Extract Function), when one
is true:

- two or more units use it;
- it is a step of its own: a query, a write,
  a call to another system, one case of a set;
- its caller goes over 15 without it.

Else keep its lines in the caller. Here the write
`join` is a step. The age check has one user: it stays.

```ts no-check
const signup = operation({
  label: "user.signup",
  input: z.object({ name: z.string(), age: z.number() }),
  depends: { join },
  run: ({ join }, { input }) => {
    if (input.age < 13) return { kind: "young" as const };
    join.run({ input: input.name });
    return { kind: "joined" as const };
  },
});
```

Check: read the op's `own{}`, `tree{}` and
`weight{}` in `tinker.graph`, and their diff.

- Over 15 in `own{}`: split the body. 15 is
  SonarQube's bar for one function (S3776).
- Each step you move gets its own line. The
  op's `own` gets smaller; its `weight`
  through calls stays.
- A high `depth{}`: return early in place of
  a nested `if` (Fowler, Replace Nested
  Conditional with Guard Clauses).
- A `copy` line: move the shared part into one
  op, and call it from each. That op counts
  once in each caller's `weight` and `reach`.

`tinker check` warns over 15, or a copy in over 2
ops (`limits` in `tinker.json`). It stays OK.

### MEDIUM: `Date.now()` or `Math.random()` in a run

The run then gives a new answer in each test. Use
`clock` and `random` from the run's second
argument.

## Completion

- `tinker check` prints `tinker check: OK`.
- The lint prints no `no-floating-promises`.
- A test calls the operation through a scope.
  Read [testing](../testing/SKILL.md).
