# Testing

A test makes a real scope with the capsules the
cmd installs, and calls them through the
installs. It swaps time, chance and heavy parts.
Nothing is mocked.

## Time and chance

```ts
const clock = makeTestClock({ now: 0 });
const tide = sea({ size: 4 });
const scope = await createScope({
  clock,
  capsules: [tide],
}).ready;
const woke = scope.run(tide.nap);
clock.advance(1_000);
await woke;
```

`makeTestRandom({ seed })` makes chance repeat.

## Swap a part

Fill a slot with a test backend, as the cmd
fills it with the real one:

```ts
const memory = memoryMail();
const mailer = mail({ backend: memory.deliver });
createScope({ capsules: [memory, mailer] });
```

## Both sides, one process

The `memory` backend joins a server scope and a
client scope in one test:

```ts
const server = await createScope({
  capsules: [
    sea.api({ implement: seaOps }),
    memory.server({ services: [sea.api] }),
  ],
}).ready;
const client = await createScope({
  capsules: [
    memory.client({ peer: server }),
    sea.api({ remote: memory.client }),
  ],
}).ready;
await client.run(sea.api["wave.press"], {
  input: { room: "a", x: 1, y: 2 },
});
```

## Walk the real app

A test tries the calls its writer thought of.
`tinker walk` makes calls of every operation from
their own schemas, state by state, on the real
app and a test database.

`walk` in `tinker.json` names the file that opens
the app:

```ts
export default async ({ lane }: Walk.Lane) => {
  const { query, url } = await newDatabase(lane);
  return {
    world: await pgWorld(query, { url }),
    people: { ann, bob },
    operations: [notes],
    parts: ({ notes }) =>
      notes.map((note) => `done ${note.done}`),
  };
};
```

```bash
bunx --no-install tinker walk --lanes 4
bunx --no-install tinker walk --at-once --lanes 4
```

- It prints each rule that a call breaks, the
  shortest way to it, and its fix: a raw error, a
  "no" that writes, a row of someone else that
  changes.
- `--at-once` runs each two calls at the same
  time. They must end as one after the other.
- `--lanes 4` shares the work over four processes,
  each on a database of its own. It finds the same
  in less time.

It adds to your tests. It does not replace them.

## Two calls at once, in the graph

`tinker.graph` names each change of a status column
and each order in which a call locks two tables:

```text
state pr.status#draft>requested where{pr.request}
lock teams>users by{team.rename}
lock users>teams by{team.drop}
```

The two `lock` lines go opposite ways, so two calls
at once can deadlock. The lines cost time in a large
app. `tinker.json` can turn both kinds off:

```json
{ "graph": { "states": false } }
```
