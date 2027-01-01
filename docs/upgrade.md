# Upgrade

```bash
tinker upgrade
```

It moves each `@tinkered/*` package to npm's
latest, installs, and rewrites the code each
new version changed. Then run
`tinker check --write`, read the diff, and run
`tinker check`.
The skills move with the code. What changed is
in the [changelog](../CHANGELOG.md).

## To the next version

1. **Write the graph once.** `tinker.graph` is
   format 6. It has one `serve` line per address
   (ADR 0218), and no `state` and no `lock` line
   any more (ADR 0239). Run
   `tinker check --write`, read the diff, and
   commit it.
2. **Take out `graph.states` and `walk`** if your
   `tinker.json` has them. They do nothing now.
   Delete the file that `walk` names too: `tinker
   walk` is gone (ADR 0240).
3. **Have Bun 1.5.** `tinker check` now checks
   the types with `bun check` (ADR 0241). With an
   older Bun, or none, it stops and says so. Run
   `bun upgrade`, also in your CI. To stay on
   `tsc`, set this in `tinker.json`:

   ```json
   { "types": "tsc" }
   ```

## To 0.38.0

`tinker upgrade` moves the versions. No
codemod runs. Then do one step by hand.

1. **Stop reversing a list slot.** A list slot
   (`tag.all`) now gives its items in the
   cmd's order: `a, b, c` for
   `items: [a, b, c]` (ADR 0193). It gave
   `c, b, a`. Remove each `toReversed()` that
   put the order right.

New, no step needed:

- `cell.keyed` is on the type of a keyed cell:
  `key`, `parse` and `eq` of one member.

## To 0.37.0

An app on 0.36 has no `tinker upgrade` yet. So
move the versions by hand, once, then let the
new CLI rewrite the code:

```bash
bun update --latest '@tinkered/*'
tinker upgrade --from 0.36.12
```

The codemod `0.37.0 event-target` moves
`event.op` and `event.cell` to `event.target`,
and `event.is(x)` to `isEventFor(event, x)`. A
destructure such as `const { op } = event` it
leaves to you: it prints the place.

0.37.0 removes `event.op`, `event.cell`
and `event.is`. An app that skips the
codemod gets type errors.

Then do these in order, and run `tinker check`.

1. **Give each hook a `govern` record.** A
   capsule with a `run` or `write` hook names
   the units it sees, or sets
   `governance: true` (ADR 0187). Else start
   raises `GovernsNothing`.
2. **Write the graph once.** `tinker.graph` is
   format 4, with erosion facts and capsule
   lines (ADR 0186, 0187). Run
   `tinker check --write`, read the diff, and
   commit it.
3. **Drop `--bun` from `check:plain`.**
   `bun --bun tinker check` becomes
   `tinker check`. The check reads types
   through the TypeScript 7 API, which runs
   only on Node. Under Bun it stops with exit
   `2` (ADR 0190).
4. **Keep `Bun.*` out of Vite plugins.** The
   budget build runs in the check's runtime,
   so now on Node. A plugin that calls
   `Bun.write` fails there. Use `node:fs`:
   `mkdirSync` and `writeFileSync`.

New, no step needed:

- Two installs of one capsule, each in its own
  `{ ns }` (ADR 0191).
- `"types": "tsrs"` in `tinker.json` runs
  `tsrs` for the types stage (ADR 0190).
- With `"types": "tsrs"`, lint and the graph
  use the app's `tsrs` too. Add `tsrs` to the
  app's `devDependencies` (ADR 0190).
- `tsrs-lint` reports `no-meaningless-void-operator`;
  tsgolint does not. An app that sets that rule
  to `error` gets new lint errors with `tsrs`.
