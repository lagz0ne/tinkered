# Batch

Members that arrive together go in one `batch`.
The data and performance skills link here.

Each `set` on a keyed cell builds every reader
of its part again. A socket frame of 10 rows
for one part made 10 builds and 10 spans; an
app counted 450 spans a second while its list
scrolled (#137). In one `batch`, each reader
of a part hears once, and a keyed resource that
reads it builds once, when the work ends
(ADR 0207).

```ts
import { batch, data, operation } from "@tinkered/core";
import { z } from "zod/mini";

const line = z.object({
  room: z.string(),
  id: z.string(),
  text: z.string(),
});
const spot = z.object({ room: z.string(), id: z.string() });

const lines = data({
  label: "chat.lines",
  mode: "keyed",
  parse: line,
  key: (l) => ({ room: l.room, id: l.id }),
});

const page = operation({
  label: "chat.page",
  input: z.object({
    gone: z.array(spot),
    rows: z.array(line),
  }),
  depends: { lines: lines.controller },
  run: ({ lines }, { input }) => {
    batch(() => {
      for (const key of input.gone) lines.delete(key);
      for (const row of input.rows) lines.set(row);
    });
  },
});
```

Use it for members that arrive together:

- a page of rows;
- a replace: deletes, then sets;
- the events of one frame, across cells.

What it promises:

- A read inside the work sees each write made
  before it.
- A watcher hears each cell once: the value from
  before the batch, and the last one. A cell
  that ends where it began tells no one.
- `set` stays the one way to change a member:
  there is no `setMany`.
- Only the writes before the work returns wait.
  A write after an `await` in it is told at once.
- Give it a sync function. The promise of an
  `async` one goes nowhere, so its rejection
  reaches no one.
- A batch is not a transaction: when the work
  throws, the writes it made stay, and their
  readers are told.

Where it does not fit:

- With a `remoteData` board, `load` and the
  paged read bring rows in. `batch` is for a
  source that is not a board.
- On a served cell nothing changes on the wire:
  the writes of one call already make one signal
  for each reader of a part.

Wrong: a cell that holds nothing, written to
make the real writes in its watcher. That is the
workaround `batch` replaces.
