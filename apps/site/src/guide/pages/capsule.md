# Capsule

A capsule holds a feature's config, its exports
and its hooks. A cmd installs it with values,
and code reaches each unit through the install.

## Write one

```ts
export const sea = capsule({
  label: "sea",
  config: { size: size.required },
  exports: { waves, press },
});
```

- `config`: the keys the feature reads. A
  missing key fails start with `MissingConfig`.
- `exports`: what others may touch. An op is
  called. A cell is read only: `get` and
  `watch`, no `set`.
- `hooks`: `start`, `run`, `write`, `resolve`,
  `close`, `session`.

## Install it

The cmd is the seam. It reads env and fills each
key by name:

```ts
const tide = sea({ size: Number(env.SEA_SIZE) });
const app = createScope({
  signal: stop.signal,
  capsules: [tide],
});
const live = await app.ready;
await live.run(tide.press, { input: { x: 9 } });
```

- `ready` throws if the start fails.
  `app.settled` gives the same end as a value:
  `success`, `cancelled` or `failed`.
- Config goes in the call, never as root
  `tags`.
- Keep the install in a const, and reach a unit
  through it: `tide.waves`. Never a bare unit,
  never a raw import from its file.
- A feature that needs another feature's op
  takes it in a slot, filled from an install:
  `welcome({ send: mailer.send })`.
- A list slot (`tag.all`) gives its items in
  the cmd's order: `signup({ on: [a, b] })`
  runs `a` first (ADR 0193).
- The cmd is one top-level `createScope`. No
  wrapper function builds it.

## A hook sees what it governs

A `run` or `write` hook sees only its capsule's
`exports` and its `govern` record.
`isEventFor(event, unit)` matches by identity
and types the event:

```ts
export const audit = capsule({
  label: "audit",
  govern: { charge },
  hooks: {
    run(event) {
      if (isEventFor(event, charge)) {
        event.input.cents;
      }
      return event.next();
    },
  },
});
```

- `governance: true` sees every op and write.
- A hook with nothing to see raises
  `GovernsNothing`.
- Each capsule gets a line in `tinker.graph`:
  its `exports`, `governs`, `config` and
  `hooks`.

## Two installs

A capsule installed twice in one place raises
`DuplicateCapsule`. Give the second its own
namespace:

```ts
const slack = namespace();
const capsules = [
  throttler({ gapMs: 100 }),
  throttler({ gapMs: 1000 }, { ns: slack }),
];
await live.run(post.send, { ns: slack });
```

A call in `slack` uses the second install. A
call with no `ns` uses the first.

## No barrel

A file exports only what it declares. Import a
name from the file that declares it:
`import { sea } from "@/sea/contract"`.
