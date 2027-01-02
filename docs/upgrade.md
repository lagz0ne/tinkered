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

## To 0.69.0

`tinker.graph` is format 8 (ADR 0248).

1. Run `tinker check --write` once.
2. Read the diff. A new line that starts with
   `near` names two look-alike functions, and an
   input where their answers differ.
3. Commit the file.

A near line is a fact. It fails no check. Read
each pair once: is the one other spot meant?

The CLI now has tla-ts (`tla` on npm) as a
dependency. The install grows by about 80 MB.

## To 0.68.0

No step. A new copy fails the check only from 50
tokens and 5 lines (ADR 0247). A smaller one is a
line that `--write` takes.

## To 0.67.0

A new copy of a function fails the check
(ADR 0246). From 0.66.0 there is no step.

From an older version, do the steps of 0.66.0
below. That first write takes each copy that the
app has.

After that, a finding `tinker/same a new copy`
means: the code of one function went into one
more place. Keep one of the functions, and use it
in each place. `--write` does not take the new
line.

## To 0.66.0

`tinker.graph` is format 7 (ADR 0245).

1. Run `tinker check --write` once.
2. Read the diff. Each new line starts with
   `same`: it names a function whose code is in
   two places or more.
3. Commit the file.

A function in three places or more is a warning
now, `tinker/same`. It does not fail the check.

## To 0.64.0

`tinker build` is gone (ADR 0242).

### First: the old build keys

Skip this when `tinker.json` has no
`build.plugins` and no `build.aot`. 0.64.0
stops on them, and so does `tinker upgrade`.
So before you upgrade:

1. Make the server with a script of your own
   (below).
2. Take `plugins` and `aot` out of `build`.
   Keep `server` and `page`: `tinker dev` and
   the Vite plugin still read them.
3. Commit. The upgrade refuses a tree with
   changes.

Ran `tinker upgrade` first, and it stopped at
`tinker.json`? The versions moved already. Do
the three steps, then run the upgrade below.

### The build script

Make the page with `vp build`: it writes
`dist/client`. Then make the server with
`bun scripts/build.ts`.

With no plugin and no AOT, the script is:

```ts
await Bun.build({
  entrypoints: ["cmds/host.ts"],
  compile: { outfile: "dist/server" },
});
```

With the old keys, add what they said:

```ts
import runtime from "./runtime";

await Bun.build({
  entrypoints: ["cmds/host.ts"],
  compile: { outfile: "dist/server", aot: true },
  plugins: [runtime],
});
```

- `plugins`: the default export of each file
  that `build.plugins` named.
- `aot: true`: what `build.aot` did. It needs
  Bun 1.5.

To serve the page from the server, give
`pagesOf` of `@tinkered/bun/pages` each file of
`dist/client`, and pass the result to
`serve({ pages })`.

`tinker check` has no `kept` stage now. Nothing
to do for it.

### Shortcuts and `pages`

0.64.0 also drops `@tinkered/core/linked` and
the `pages` const of `@tinkered/bun/pages`.
Each call now runs its full path. The answers
stay the same.

Take the shortcuts out:

1. Delete each import of
   `@tinkered/core/linked`.
2. Take its `shortcuts(...)` capsule out of
   `createScope`.
3. Take its `comparing(...)` hooks out of your
   test capsules.

This scope:

```ts
createScope({
  capsules: [shortcuts({ routes, keeps })],
});
```

becomes:

```ts
createScope();
```

Keep your other capsules in the list.

The `pages` const was empty unless
`tinker build` filled it. Give `pagesOf` your
page's files in its place:

```ts
import { pagesOf } from "@tinkered/bun/pages";

const pages = pagesOf({
  "/index.html": "dist/client/index.html",
});

serve({ pages, handlers });
```

No page to serve, as in dev? Leave `pages` out
of `serve`.

### Then: upgrade

Run this with the new CLI:

```bash
tinker upgrade --from 0.63.0
```

The codemod `0.64.0 size-split` changes only
code from the `@tinkered/core` package. A
folder of your own called `packages/core`
stays as it is.

- `observe: { ... }` of a scope becomes
  `observe: withTrace({ ... })`.
- `data({ mode: "keyed" })` becomes
  `keyedData({ ... })`.
- A keyed `resource` becomes `keyedResource`.
- A board's `serve: true` becomes
  `serve: withRemoteDataServer()`.
- A call through your own barrel file gets
  `keyedData` from `@tinkered/core`, when the
  barrel lacks it.

It prints each place it leaves to you, and what
to do there:

```text
src/a.ts:7 size-split: rewrite by hand: call
keyedData if mode is "keyed", and drop mode
```

It leaves options it cannot read: options in a
variable or a spread, and a `run() {}` method.
Then do these in order:

1. **Wrap each inline run.** An operation needs
   a label. This run:

   ```ts
   scope.run({ run: () => 1 });
   ```

   becomes:

   ```ts
   scope.run(
     operation({ label: "one", run: () => 1 }),
   );
   ```

   Do the same for `scope.settle`, a
   `run() {}` method, and run options in a
   variable.

2. **Wrap each `observe` it printed.** A root
   takes `observe` only from `withTrace`:

   ```ts
   const config = { history: 50 };
   createScope({ observe: withTrace(config) });
   ```

   Wrap it once: `withTrace` of a wrapped one
   is a type error.

3. **Move the keyed and served options it
   printed.** Options in a variable keep
   compiling, so check each one:

   ```ts
   const options = { label: "n", config: {}, factory };
   keyedResource(options);
   ```

   - `mode: "keyed"` in a variable: call
     `keyedData`, and take `mode` out.
   - `config` in a variable: call
     `keyedResource`. A plain `resource`
     ignores `config`.
   - `serve: true` in a variable: set
     `serve: withRemoteDataServer()`.

4. **Run `tinker check --write`** and read the diff.

## Older changes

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
