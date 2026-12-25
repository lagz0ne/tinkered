---
name: walk
description: >
  Use when you write or read a walk of an app:
  `tinker walk` and the file it opens, the
  function `walk` of `@tinkered/cli/walk`, or a
  rule that either says is broken.
metadata:
  purpose: >
    How to walk the real app by its own schemas,
    and how to fix what the walk finds.
  type: core
  library: '@tinkered/cli'
  library_version: '0.60.0'
requires:
  - '@tinkered/core#core/testing'
sources:
  - 'lagz0ne/tinkered:packages/cli/src/walk/run.ts'
  - 'lagz0ne/tinkered:packages/cli/src/walk-command.ts'
  - 'lagz0ne/tinkered:packages/cli/README.md'
---

# Walk

A walk makes real calls on the real app, state by
state (ADR 0229, 0231). The inputs come from the
operations' own schemas. Each call is held to
rules that any app must keep.

It adds to the tests. It does not replace them.

## Write one

One file, `tests/walk.ts`, named in `tinker.json`
as `"walk": "tests/walk.ts"`. It opens the app on
a database of its own: the walk writes over all
its rows.

```ts
import { DatabaseSync } from "node:sqlite";

import { type Walk, sqliteWorld } from "@tinkered/cli/walk";
import { createScope, operation } from "@tinkered/core";
import * as fc from "fast-check";
import { z } from "zod";

const db = new DatabaseSync(":memory:");
db.exec(`CREATE TABLE notes (
  id integer PRIMARY KEY, text text, done integer)`);

const add = operation({
  label: "note.add",
  input: z.object({ text: z.string().max(80) }),
  run: (_deps, { input }) => {
    db.prepare("INSERT INTO notes (text, done) VALUES (?, 0)")
      .run(input.text);
    return { kind: "added" as const };
  },
});

const finish = operation({
  label: "note.finish",
  input: z.object({ id: z.int() }),
  run: (_deps, { input }) => {
    const { changes } = db
      .prepare("UPDATE notes SET done = 1 WHERE id = ?")
      .run(input.id);
    return { kind: changes ? "done" : "failed" } as const;
  },
});

export default function open(): Walk.App {
  const scope = createScope();
  return {
    world: sqliteWorld({
      rows: (sql) => db.prepare(sql).all(),
      exec: (sql) => db.exec(sql),
    }),
    people: { ann: scope },
    operations: [{ add, finish }],
    values: { id: fc.integer({ min: 1, max: 3 }) },
    parts: ({ notes }) => notes.map((note) => `done ${note.done}`),
    close: () => scope.close(),
  };
}
```

Then run it:

```bash
bun add -d fast-check
bunx --no-install tinker walk
```

Exit 0 is no finding, 1 is a finding, and 2 is an
app that did not start. `tinker check` does not
run it: put it in the CI.

`bunx --no-install tinker walk --lanes 4` shares it
out over four processes, with the same findings. The
file then runs once in each: open another database by
`lane`, and give each the same people and first rows.

- `operations`: an `rpc` definition, or an object
  or a module that holds operations. With an
  `rpc`, the scope of each person has its client.
- `people`: what the rows call each person, and
  that person's scope.
- `values`: a field that must meet a row that is
  there. Keep few ids: 1 to 3. The longest name
  wins: `pr.link.id`, then `link.id`, then `id`.
- `parts`: what tells two states apart. Name each
  status, and small counts. A note's text is no
  part.
- `leave`: an operation left out, and why.

## Two calls at once

On Postgres, give `pgWorld` the database's `url`.
Then connect the app to `world.gate.url`.

```ts no-check
export default async function open({ lane }: Walk.Lane) {
  const url = await newDatabase(`walk_${lane}`);
  const world = await pgWorld(query, { url });
  const app = await startApp(world.gate.url);
  return { world, …, close: () => app.close() };
}
```

```bash
bunx --no-install tinker walk --at-once --lanes 4
```

- `query` must go straight to the database, not
  through the gate.
- Give each lane another database, by `lane`. Drop
  the one of the last run first: Ctrl-C does not
  call `close`.
- A test can do the same: `walk(options)` gives
  `broken`, and `await found.atOnce()`.

## Read a broken rule

- **`threw: <op>`** — a raw error. Refuse the
  input in the schema, or answer with a `kind`.
- **`says no but writes: <op>`** — put the check
  and the write in one transaction.
- **`touches a row it does not name: <op>`** — a
  lost or wrong `where`. When the row is linked by
  a column with no foreign key, name it in
  `links`.
- **`names one row and changes another: <op>`** —
  a wrong column in the `where`.
- **`… beside others: <op>`** — a read with no
  `where`, or with no `order by`. When a table
  rules everyone, name it in `shared`.
- **`mixed: <op>`** — two calls at once gave an
  end that no order gives. Read with a lock, or
  put the condition in the `where` of the write.
- **`stuck: <op>`** — two calls did not end.

Do not name a table or an operation only to make
a finding go away.

## Look at what it did not see

- `no row in any state:` these tables. Add rows
  to the start, or a part for them.
- `changed nothing:` these operations. A read
  belongs there. A write does not: its `values`
  never meet a row.

Then remove one lock, or one `where`, and see the
walk go red. A walk that never failed proves
nothing yet.
