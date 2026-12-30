---
name: data
description: >
  Use when you add or change state in a Tinker
  app: a data cell, a keyed cell with members,
  a read of one member or one part, or where a
  write lands (session, namespace, scope). Also
  when a check prints tinker/cell-write.
metadata:
  purpose: >
    How to declare a cell, read it, write it
    through a controller, and keep an exported
    cell read only.
  type: sub-skill
  library: '@tinkered/core'
  library_version: '0.62.0'
requires:
  - core
sources:
  - 'lagz0ne/tinkered:packages/core/src/main.ts'
  - 'lagz0ne/tinkered:packages/core/README.md'
---

# Data

A cell holds one value. A keyed cell holds members
under keys. A write wakes only the readers of what
changed.

## Setup

A cell lives in a capsule's file. Others read it
through the capsule's install.

```ts
import {
  capsule,
  createScope,
  data,
  operation,
} from "@tinkered/core";

// src/theme/index.ts
const theme = data({ label: "theme", initial: "light" });

const flip = operation({
  label: "theme.flip",
  depends: { theme: theme.controller },
  run: ({ theme }) => {
    theme.update((t) => (t === "light" ? "dark" : "light"));
    return theme.get();
  },
});

const show = operation({
  label: "theme.show",
  depends: { theme },
  run: ({ theme }) => `theme is ${theme}`,
});

export const looks = capsule({
  label: "looks",
  exports: { theme, flip, show },
});

// cmds/main.ts
const ui = looks();
const scope = await createScope({
  capsules: [ui],
}).ready;
await scope.run(ui.flip);
scope.resolve(ui.theme).get(); // "dark"
```

- `depends: { theme }` gives the value.
- `depends: { theme: theme.controller }` gives
  `get`, `set`, `update` and `watch`.
- `ui.theme` is a read view: `get` and `watch`,
  no `set`. Change it through `ui.flip`.

## Core patterns

### Keep members under keys

```ts
import { operation, keyedData } from "@tinkered/core";
import { z } from "zod/mini";

const wave = z.object({
  room: z.string(),
  id: z.string(),
  hue: z.number(),
});

const waves = keyedData({
  label: "sea.waves",
  parse: wave,
  key: (w) => ({ room: w.room, id: w.id }),
});

const press = operation({
  label: "sea.press",
  input: wave,
  depends: { waves: waves.controller },
  run: ({ waves }, { input }) => {
    waves.set(input);
    const { room, id } = input;
    waves.set({ ...input, hue: 1 });
    const one = waves.of({ room, id }).get();
    const here = waves.where({ room }).get();
    waves.delete({ room, id });
    return { one, count: here.length };
  },
});
```

- `set(member)` adds or replaces one member. It
  is the one way to change a member: read it,
  then `set({ ...member, hue: 1 })`.
- Many rows: [`setMany`, not a loop](references/batch.md).
- `of(key)` reads one member.
- `where(part)` reads the members whose key
  holds those fields.
- A value that changes at run time, such as a
  room a person makes, is a key of a read:
  `where({ room })`. It is not a capsule config.
  A config is fixed when the capsule is
  installed (#108).
- `where(part, window)` names a window, such as
  `{ order: "-created", limit: 50 }`. The board's
  `load` gets the part and the window, and the
  store sorts and cuts. Core does not sort, so a
  window needs `remoteData` with a `load`.
- A write to one member wakes the readers of that
  member and of its parts. No other reader runs.
- `waves.keyed` is one member: `key`, `parse`
  and `eq`. Read the member schema there, not
  in `waves.parse`, which reads the whole list
  (#112).

### Compute a value from sources

A `resource` with a `config` is keyed. It builds
a value from cells, reads, capsule exports, and
resources. Its `config` is its key, as a
capsule's config is. Every reader of the same
config shares one build.

```ts
import { tag, keyedData, keyedResource } from "@tinkered/core";

const waves = keyedData({
  label: "sea.waves",
  key: (w: { room: string; id: string }) => w,
});

const room = tag<string>({ label: "sea.room" });

const count = keyedResource({
  label: "sea.count",
  config: { room: room.required },
  depends: (c) => ({
    here: waves.where({ room: c.room }),
  }),
  factory: ({ here }) => here.get().length,
});

const read = count({ room: "a" });
```

- The call is the read: `scope.resolve(read)`
  gives a reader. React reads it with `useData`.
- It builds again only when a source changed.
- Each build is a span with the label.
- The factory's second argument has `config`
  and `defer`. A deferred end runs before the
  next build, when the last reader leaves, and
  when the scope closes.
- An operation reads it too: name the read in
  `depends`.
- A config value is a string, a number, a
  boolean, `null`, or a slot: a cell, a read, a
  capsule export, a resource, or an operation.
- A key field holds a string, a finite number,
  a boolean or `null`: `true` is not `"true"`
  (#129). `undefined` raises `InvalidKey`:
  leave the field out of the part.
- An operation in a slot is a caller. It runs
  only when the factory calls it.
- A build that a reader starts must not write a
  cell: that raises `WriteInRead`. A build that
  a source's change sets off may write, so a
  keyed resource can react to a cell.
- The write goes in an operation: it loads and
  writes the cell, and the keyed resource only
  reads. A route loader or a capsule `start`
  hook runs the operation. Do not move the
  write into a microtask: that hides it from
  the rule (#128).
- With `config: {}` it has one key and still
  follows its sources.
- With no required key, the bare unit reads too.
  A resource with no `config` at all is no keyed
  unit: `useData` refuses it. Give it
  `config: {}` to read it in a page (#84).
- The last reader leaves, and the entry goes.

### Hold a remote part before the page reads it

A page that reads a part on mount shows an empty
list for a moment, then fills it. Do not wait in
a route loader with hand-made watches and timers
(#83). Hold the part ahead of time in a capsule,
and let the page read a `kind`, never bare rows.

```ts
import {
  capsule,
  createScope,
  remoteData,
  resource,
  tag,
  keyedData,
  keyedResource,
  withRemoteDataServer,
} from "@tinkered/core";
import { memory } from "@tinkered/core/testing";

type Mail = { box: string; id: string };

// src/mail/units.ts
const messages = keyedData({
  label: "mail.messages",
  key: (m: Mail) => ({ box: m.box, id: m.id }),
});
const board = remoteData({ messages });
const box = tag<string>({ label: "mail.box" });

// what the page reads: loading, ready, or fault
const inbox = keyedResource({
  label: "mail.inbox",
  config: { box: box.required },
  depends: (c) => {
    const part = board.messages.where({ box: c.box });
    return { rows: part, state: board.status(part) };
  },
  factory: ({ rows, state }) => {
    const now = state.get()?.status;
    if (now === "fault") return { kind: "fault" } as const;
    if (now !== "ready") return { kind: "loading" } as const;
    return { kind: "ready", rows: rows.get() } as const;
  },
});

// src/mail/warm.ts: hold the boxes ahead of time
const held = resource({
  label: "mail.held",
  depends: { inbox: inbox({ box: "inbox" }) },
  factory: ({ inbox }, { defer }) => {
    defer(inbox.watch(() => undefined));
    return true;
  },
});

export const warm = capsule({
  label: "mail.warm",
  exports: { held },
  hooks: {
    async start({ next, load }) {
      const done = await next();
      await load(held, {
        role: "worker",
        explain: "Holds the boxes the page opens first",
      });
      return done;
    },
  },
});

// cmds: the server, then a tab
const server = await createScope({
  capsules: [
    board({ serve: withRemoteDataServer() }),
    memory.server({ services: [board] }),
  ],
}).ready;

const tab = await createScope({
  capsules: [
    memory.client({ peer: server }),
    board({
      read: memory.client,
      refetchInterval: { messages: 30_000 },
    }),
    warm(),
  ],
}).ready;

// the page: useData(inbox({ box })) in React
const page = tab.resolve(inbox({ box: "inbox" }));
page.get().kind;

await tab.close();
await server.close();
```

- `depends` takes the config here, because the
  part follows the key. Plain values the build
  needs come from `config` in the factory.
- An empty box is `ready` with `[]`, so the page
  tells "empty" from "loading".
- A build alone does not keep a part in use. The
  holder watches each read and `defer`s the stop.
- `refetchInterval` asks again on a timer, so a
  held part stays fresh with no reader on screen.
- With the part held, the page's first read is
  `ready`. No route loader is needed.

### Start from the page's HTML

The server can put the first data of a page in
its HTML. Then the page draws before the socket
opens. The socket only brings the changes.

```ts no-check
// cmds/browser.tsx
const tag = document.getElementById("data");
const page = JSON.parse(tag?.textContent ?? "{}");

capsules: [
  ws.client({ url }),
  sea.board({
    read: ws.client,
    initial: {
      me: page.me,
      waves: [
        {
          read: "where",
          part: { room: page.room },
          members: page.waves,
        },
      ],
    },
  }),
],
```

- A plain key starts with its value. The start
  does not wait for its stream.
- A keyed part is `ready` at its first reader.
  Its stream then opens and asks, as before.
- A given part is ready once. A later reader
  of the part waits for an answer.
- A value or a part that fails the cell's
  parse is left out, with a warn log line.
  That key or part then waits for its stream.
- On the server, read the data through the same
  guards as a socket read.
- Escape `<` in the JSON, and send the page
  with `cache-control: no-store`.

### Say where a write lands

A write from a session stays in that session. The
edge says when it must go up.

```ts
import { data, operation } from "@tinkered/core";

const token = data<string | null>({
  label: "auth.token",
  initial: null,
});

const save = operation({
  label: "auth.save",
  depends: {
    own: token.controller,
    ns: token.atNamespace.controller,
    all: token.atScope.controller,
  },
  run: ({ own, ns, all }) => {
    own.set("this call only");
    ns.set("the caller's namespace");
    all.set("the whole scope");
  },
});
```

To let other code read a root cell but never
write it, export the cell from a capsule. The
export is a read view. A call in its own session
reads the root value through it, as long as that
session does not write the cell itself:

```ts
import { capsule, data, operation } from "@tinkered/core";

const findings = data<string[]>({
  label: "easel.findings",
  initial: [],
});

const easel = capsule({
  label: "easel",
  exports: { findings },
});

const count = operation({
  label: "check.count",
  depends: { all: easel.findings },
  run: ({ all }) => all.get().length,
});
```

## Common mistakes

### HIGH: a write through a capsule export [tinker/cell-write]

A cell that a capsule exports is read only. The
feature's own operations write it. Others call
those operations.

```ts expect-error
import { capsule, data, operation } from "@tinkered/core";

const waves = data<number[]>({
  label: "sea.waves",
  initial: [],
});
const sea = capsule({ label: "sea", exports: { waves } });

const sneak = operation({
  label: "other.sneak",
  depends: { waves: sea.waves.controller },
  run: ({ waves }) => waves.set([]),
});
```

Right: export an operation that does the write.
Read the cell with `depends: { w: sea.waves }`.

Check: the lint rule `tinker/cell-write`, and the
error `InvalidDependency` when the scope builds.

### HIGH: a `remoteData` part watched outside a unit [tinker/loose-watch]

A route loader that waits for a part with its own
`watch` and a timer holds the part with no owner.
No scope ends the watch. No trace or graph shows
it (#83).

Wrong:

```ts no-check
loader: async ({ context }) => {
  const rows = context.scope.resolve(part);
  const stop = rows.watch(() => undefined);
  await sleep(2_000);
  stop();
},
```

Right: hold the part in a capsule, and let the
page read a `kind`. See "Hold a remote part
before the page reads it".

Check: `tinker check` prints each watch and its
line.

### HIGH: a mutation in place

`update` must return a new value. A cell compares
by identity, so a changed old value wakes nobody.

Wrong:

```ts no-check
list.update((items) => {
  items.push(next);
  return items;
});
```

Right: `list.update((items) => [...items, next])`.

### MEDIUM: one big cell for a list

A reader of a single cell wakes on each change.
For rows that change one at a time, use
`keyedData` and read with `of` or `where`.

## Completion

- The lint prints no `tinker/cell-write`.
- A test writes through an operation and reads
  the cell after. Read
  [testing](../testing/SKILL.md).
