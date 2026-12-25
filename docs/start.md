# Start

Two ways in: a new app from the template, or
Tinker added to an app you have. The
[README](../README.md) has the short form.

## Try it online

[![Open in StackBlitz](https://developer.stackblitz.com/img/open_in_stackblitz.svg)](https://playground.tini.works/open/welcome)

The link opens the welcome mail
([examples/welcome](../examples/welcome)) on
StackBlitz. It runs
in Node in your tab, with no install on your
machine:

- `npm test` runs at start: the 6 steps.
- `npm run graph` prints `tinker.graph`.
- `npm start` runs the cmd.

`tinker check` and lint need native tools, so
they run on your machine only.

The site, [playground.tini.works](https://playground.tini.works),
has the guide and an ocean to edit in your tab.

## Start a new app

The fastest way in. The
[tinker-app](https://github.com/lagz0ne/tinker-app)
template has the skills, the checks, and the
`AGENTS.md` block set up.

```bash
bunx degit lagz0ne/tinker-app my-app
cd my-app && bun install
bun run dev
```

Before you call a change done:

```bash
bunx --no-install tinker check  # types, then rules
bun run check:style  # format and lint
bun run check        # types, tests, build
```

Keep `--no-install`. Without it, in a folder that
does not have `@tinkered/cli`, `bunx` downloads and
runs another package that is named `tinker`.

## Add Tinker to an app you have

### 1. Install the packages

```bash
bun add @tinkered/core @tinkered/react
bun add -d @tinkered/cli
```

Add `@tinkered/bun` for the server half.
All packages share one version.

### 2. Let your agent find the skills

In `package.json`, allow the Tinker skills:

```json
"intent": {
  "skills": ["@tinkered/*"]
}
```

Then write the agent block:

```bash
bunx intent install
```

It writes an `AGENTS.md` block.
The block tells the agent to list the skills and
load the one that fits before it edits code.
For Claude Code, put `@AGENTS.md` in `CLAUDE.md`.

See what you got:

```bash
bunx --no-install tinker skill list
```

### 3. Turn on the check

Extend the base config, and place the gates:

```json
{ "extends": "@tinkered/cli/tsconfig.json" }
```

```ts
import { gates } from "@tinkered/cli/config";

lint: {
  overrides: [{ files: ["src/**"], rules: gates }],
},
```

```json
"scripts": {
  "check:tinker": "tinker check"
}
```

A finding is one line, then its fix:

```text
src/add.ts:1 tinker/plain a plain function
  Right: make it an operation and name it in
  `depends`, as `double` above.
  more: tinker skill load @tinkered/core#core/operation

tinker check: rules failed.
Next: fix each finding, then run `tinker check`
again.
```

#### What `tinker/plain` asks

Every named function in `src/`, `cmds/` and
`tinker/` is an operation. So each call is a
span in the trace, and what it needs comes
through the scope, not through an import.

Before: a plain function. The check flags it.

```ts
export function add(a: number, b: number) {
  return a + b;
}
```

After: an operation, exported by a capsule. The
check passes it.

```ts
import { capsule, operation } from "@tinkered/core";

type Pair = { a: number; b: number };

const add = operation({
  label: "math.add",
  run: (_deps, { input }: { input: Pair }) =>
    input.a + input.b,
});

export const math = capsule({
  label: "math",
  exports: { add },
});
```

Call it through the install:

```ts
const sums = math();
const scope = await createScope({
  capsules: [sums],
}).ready;
await scope.run(sums.add, {
  input: { a: 1, b: 2 },
}); // 3
```

These functions pass with no change:

- **Inline:** no name, written where it is used,
  such as a callback or a JSX handler.
- **A body Core calls:** the `run` of an
  `operation`, `resource`, `tag` or `data`, or a
  capsule hook.
- **An option of a library call:** such as a
  handler in `Bun.serve({ ... })`.
- **Owned:** named inside a passing function, and
  returned or handed to a call.
- **A closure:** named inside a passing
  function, and it uses that function's state:
  a dep, `ctx`, the input, a `let` that is
  assigned again, a value the body made, or
  the `this` of a function around it
  (ADR 0205).
- **A React component:** a capitalized function
  in a `.tsx` file that returns JSX.
- **An entry:** each function the app lists in
  `tinker.json` with a reason, such as
  shadcn's `cn`.

A function that passes is not called by name.
Only a closure may be. A pure function in
`useCallback`, called as `add(1, 2)`, is a
finding (ADR 0149).

A flow file of the
[Workflow SDK](https://workflow-sdk.dev) ends in
`.flow.ts` or `.flow.server.ts`. In it, a
function passes when its body starts with
`"use workflow"` or `"use step"` (ADR 0148).

Exit `0` is done, `1` has findings, `2` is a
bad call, config or tool. So CI can gate on it.

An exception goes in `tinker.json`, with its
reason as text. A finding that waits on a
Tinker change gets a gap marker. Both are in the
[cli README](../packages/cli/README.md).

### 4. Tell your agent to run the check

The Intent block lists the skills. It does not
name the check. Add these lines to `AGENTS.md`,
outside the Intent block:

```md
## After you edit: run the check

Run `bunx --no-install tinker check`.
Fix each finding, then run it again.
Only `tinker check: OK` says the code is done.
Do not start a dev server to check a change:
run the tests.
```

The template's
[AGENTS.md](https://github.com/lagz0ne/tinker-app/blob/main/AGENTS.md)
has the longer form.

### 5. Add the lint rules (optional)

The same package has an Oxlint plugin. It checks
where a cell write may go, and how a body reads
as steps.

```ts
jsPlugins: [
  {
    name: "tinker",
    specifier: "@tinkered/cli/lint",
  },
],
```

The rule list is in the
[cli README](../packages/cli/README.md#lint-rules).
