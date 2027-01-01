---
name: slots
description: >
  Use when the cmd picks one backend by env, when
  a wrapper adds a step around a backend, or when
  a check prints tinker/unit-spread. Also before
  you copy a unit with a spread to change one of
  its deps.
metadata:
  purpose: >
    Strategy and Decorator as slots: the cmd fills
    a slot, a keyed resource wraps the backend.
  type: sub-skill
  library: '@tinkered/core'
  library_version: '0.64.2'
requires:
  - core
  - capsule
sources:
  - 'lagz0ne/tinkered:packages/core/src/index.ts'
---

# Slots

A slot is a config key that a tag holds. The cmd
fills it. The unit that reads it never sees which
value the cmd gave. So one unit serves each
backend, and the graph has one line for it.

## Core patterns

### Strategy and Decorator

Two known patterns, one shape:

- **Strategy:** the cmd picks one backend by
  env. The op takes it in a slot.
- **Decorator:** a wrapper adds a step, then
  calls the backend it wraps. It is a keyed
  resource: its key is the backend.

```ts
import {
  capsule,
  createScope,
  data,
  operation,
  resource,
  tag,
  type Data,
  type Resource,
  keyedResource,
} from "@tinkered/core";

type Sink = { ingest: (batch: string) => void };

// src/ops/sinks.server.ts: two backends
const local = data<string[]>({
  label: "sink.local",
  initial: [],
});
const browser = resource({
  label: "sink.browser",
  depends: { to: local.controller },
  factory: ({ to }): Sink => ({
    ingest: (b) => to.update((l) => [...l, b]),
  }),
});
const remote = data<string[]>({
  label: "sink.remote",
  initial: [],
});
const thread = resource({
  label: "sink.thread",
  depends: { to: remote.controller },
  factory: ({ to }): Sink => ({
    ingest: (b) => to.update((l) => [...l, b]),
  }),
});

// The decorator: keyed by the sink it wraps
const next = tag<Resource.Handle<Sink>>({
  label: "sink.next",
});
const seen = data<string[]>({
  label: "sink.seen",
  initial: [],
});
const sighted = keyedResource({
  label: "sink.sighted",
  config: { next: next.required },
  depends: (c) => ({
    next: c.next,
    seen: seen.controller,
  }),
  factory: ({ next, seen }): Sink => ({
    ingest: (b) => {
      seen.update((l) => [...l, b]);
      next.ingest(b);
    },
  }),
});

// src/ops/route.server.ts: one route, a slot
const sink = tag<Data.Built<Sink>>({
  label: "ops.sink",
});
const route = operation({
  label: "ops.route",
  input: (raw: unknown) => String(raw),
  depends: { sink: sink.required },
  run: ({ sink }, { input }) =>
    sink.get().ingest(input),
});
export const ops = capsule({
  label: "ops",
  config: { sink: sink.required },
  exports: { route },
});

// cmds/server.ts: the env picks the backend
const env = { SINK: "thread" };
const backend = env.SINK === "thread" ? thread : browser;
const feature = ops({ sink: sighted({ next: backend }) });
const app = createScope({ capsules: [feature] });
const live = await app.ready;
await live.run(feature.route, { input: "b1" });
live.resolve(remote);
await live.close();
```

- One route, so one graph line and one test set.
- The env check is in the cmd, the seam. The
  feature never sees it.
- `sighted({ next: thread })` and
  `sighted({ next: browser })` are two values of
  one keyed resource: one decorator, two keys.
- An op slot in `depends` is a subflow: `run`
  and `settle`, no `label`, `tags` or
  `input`. A `start` hook's `config` holds the
  op itself. A list slot has one order in both,
  so an index pairs them.
- A list slot (`tag.all`) gives its items in
  the cmd's order. A tag bound in several
  layers reads the nearest layer first, each
  layer in the order it was bound (ADR 0193).
- A keyed read in a tag slot reaches `run` as its
  reader: type the tag `Data.Built<T>`, and call
  `.get()`.
- The key is a plain resource. A keyed read as a
  key, such as
  `sighted({ next: logged({ next: thread }) })`,
  fails the start with `InvalidKey`.

## Common mistakes

### HIGH: a unit made from a spread [tinker/unit-spread]

A spread of a unit copies its fields: its `run`,
and its internal fields too. The copy is a
second unit. No graph line says the two share
code.

Wrong:

```ts no-check
const threadRoute = operation({
  ...route,
  label: "ops.threadRoute",
  depends: { ...route.depends, sink: thread },
});
```

Right: keep one unit, and put the part that
changes in a slot. The cmd fills the slot. See
"Strategy and Decorator".

Check: `tinker check` prints each unit made from
a spread, and the unit it copies.

## Completion

- `tinker check` prints no `tinker/unit-spread`.
- The cmd holds each env check. A feature does
  not read env.
- The graph has one line for the unit, not one
  line for each backend.
