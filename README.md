# Tinker

Tinker is a small set of libraries for apps that
you and an AI agent write together.

- **App logic** is capsules (`@tinkered/core`).
  The page reads their cells
  (`@tinkered/react`). The server runs on Bun
  (`@tinkered/bun`; CI tests Bun 1.5).
- **The check** is the `tinker` command
  (`@tinkered/cli`). It prints the fix for each
  finding.
- **The skills** ship in each package: the rules
  for its code, at the version you installed.

## Start

A new app, from the
[tinker-app](https://github.com/lagz0ne/tinker-app)
template:

```bash
bunx degit lagz0ne/tinker-app my-app
cd my-app && bun install
bun run dev
```

An app you have:

```bash
bun add @tinkered/core @tinkered/react
bun add -d @tinkered/cli
```

Then the skills, the check config and the lint
rules: [docs/start.md](docs/start.md).

## Read two values in React

Read both cells with one React subscription.
The list can mix cells and keyed reads.

```tsx
const [price, unit] = useData([priceCell, unitCell]);
```

See the [React guide](packages/react/README.md)
or run the [playground benchmark](https://playground.tini.works/bench).

## Capsule patterns

An app is capsules. A capsule is one feature:
its `config`, its units, its hooks and its
`exports`. A slot is a config key that holds
another capsule's op. The cmd installs each
capsule, fills its slots, and lists the installs
in `createScope({ capsules })`.

"Send a welcome mail when someone signs up."
Each new need is one new capsule and one line in
the cmd. The sign-up code never changes.

1. **Sign-up sends a mail.** `signup` runs each
   op in its slot `on`. `welcome` sends through
   `mail`, which hands the letter to its backend.
2. **The provider takes 10 a second.** A
   `throttler` gives one turn per `gapMs`.
3. **Sign-up must not wait.** An `outbox` puts
   each letter in a line and answers at once.
   Its start hook runs a pump.
4. **A deploy must not lose mail.**
   `scope.close({ graceful: true })` lets the
   pump send what is left.
5. **Did Ana get her mail?** An `audit` capsule
   sees each run of `mailer.send` in a run hook.

```ts no-check
const pace = throttler({ gapMs: 100 });
const smtp = smtpMail({ throttle: pace.runner });
const queue = outbox({
  inner: smtp.deliver,
  everyMs: 50,
});
const mailer = mail({ backend: queue.enqueue });
const greeter = welcome({ send: mailer.send });
const members = signup({ on: [greeter.greet] });
const trail = audit({ of: mailer.send });
```

**See it without a run.** `tinker.graph` has
one line per op and hook. The line of
`outbox.sendOne`, from
[examples/welcome](examples/welcome/tinker.graph).
Here the line wraps.

```text
outbox.sendOne exits{failed,idle,sent} faults{?}
  reads{outbox.line.get}
  writes{outbox.dead.update,outbox.line.set,
  outbox.line.update}
  calls{slot:outbox.inner} uses{}
  tree{if slot:outbox.inner if if(.update)
  else(.update)}
  own{4} depth{2} reach{1} weight{4}
```

- `exits`: its ways out.
- `tree`: its branches and op calls.
- `own` and `weight`: a score of its
  branches, alone and through its calls.
- `depth`: its deepest nesting, through calls.
- `reach`: how many other ops its calls reach.

Each capsule has a line too (ADR 0187):

```text
capsule outbox exports{dead=outbox.dead,
  enqueue=outbox.enqueue,line=outbox.line}
  governs{} config{everyMs,inner,tries}
  hooks{start}
```

- `exports`: each key and its unit's label.
- `governs`: what its hooks see; `*` for
  `governance: true`.

- **Test it.** A test installs the same
  capsules, with a test backend in the slot and
  a test clock. No mock, no sleep.
- **Trace it.** `devtools()` is a capsule too.
  Each span names its capsule (ADR 0189).

Step by step, with a test per step:
[examples/welcome](examples/welcome/README.md#step-by-step).

### A hook sees what its capsule governs

A `run` or `write` hook sees only its capsule's
`exports` and `govern` record (ADR 0187).
`isEventFor(event, unit)` matches by identity,
not by label, and types `event.input`.

```ts no-check
export const audit = capsule({
  label: "audit",
  exports: { seen },
  govern: { charge },
  hooks: {
    run(event) {
      if (isEventFor(event, charge)) {
        const cents = event.input.cents;
        event
          .load(seen, { role: "state", explain: "Charges" })
          .update((list) => [...list, cents]);
      }
      return event.next();
    },
  },
});
```

- `governance: true` sees every op and write,
  as devtools does.
- An op in a `config` slot is not governed. A
  tap on it uses `governance: true`.
- A hook with nothing to see raises
  `GovernsNothing`.

The whole example:
[capsule skill](packages/core/skills/core/capsule/SKILL.md#a-hook-sees-what-its-capsule-governs).

### Two installs of one capsule

Slack takes one post a second; mail takes ten.
Install `throttler` twice, each in its own
namespace (ADR 0191):

```ts no-check
const slack = namespace();

createScope({
  capsules: [
    throttler({ gapMs: 100 }),
    throttler({ gapMs: 1000 }, { ns: slack }),
    slackPost(
      { throttle: throttler.runner },
      { ns: slack },
    ),
  ],
});

await scope.run(slackPost.send, { ns: slack });
```

- Its config, its exported cells and its hooks
  live in that namespace.
- A call in that namespace uses it. A call with
  none uses the default install.
- Two installs in one place raise
  `DuplicateCapsule`.

The whole example:
[resilience skill](packages/core/skills/core/resilience/SKILL.md#medium-one-capsule-installed-twice).

### Proven patterns

Each is a capsule with a slot, a hook or a cell.

- **Throttle, inline:** the backend waits for a
  throttler's turn.
  [Skill](packages/core/skills/core/resilience/SKILL.md#throttle-rate-limiter).
- **Throttle, queued:** an outbox answers at
  once; a pump sends one item per tick.
  [Skill](packages/core/skills/core/messaging/SKILL.md#queue-message-channel-dead-letter).
- **Retry with backoff:** `settle` the slot,
  then sleep `baseMs * 2^n` on the scope clock.
  [Skill](packages/core/skills/core/resilience/SKILL.md#retry-backoff).
- **Circuit breaker:** while open, it answers
  `down` and does not call, until `coolMs`.
  [Skill](packages/core/skills/core/resilience/SKILL.md#breaker-circuit-breaker).
- **Bulkhead:** past `most` calls in flight, a
  call answers `full`.
  [Skill](packages/core/skills/core/resilience/SKILL.md#bulkhead).
- **Serve, routes, guards:** `serve` owns the
  port; `routes` takes tables and guards in
  list slots.
  [Skill](packages/core/skills/core/server/SKILL.md#setup).
- **Observer:** a list slot of listener ops, run
  in the cmd's order (ADR 0193).
  [Skill](packages/core/skills/core/messaging/SKILL.md#listeners-observer-pub-sub).
- **Fixture from a keyed cell:** `cell.keyed`
  gives one member's `key`, `parse` and `eq`
  (#112).
  [Skill](packages/core/skills/core/data/SKILL.md#keep-members-under-keys).
- **Wire tap:** a run hook sees each run of the
  op in its slot, and changes nothing.
  [Skill](packages/core/skills/core/messaging/SKILL.md#wire-tap-interceptor).

## tinker CLI

`tinker check` runs these stages in order.
Only the first stage that fails prints.

1. **types:** `bun check` (or `tsc`, or `tsrs`),
   the kind gate, the cast gate.
2. **rules:** Tinker's rules, then the app's
   lint.
3. **graph:** the code's graph must match
   `tinker.graph`, and keep each graph rule.
4. **budget:** the page's start code, and each
   listed cmd's, must fit its limit (ADR 0183).
5. **tests:** the command `tests` names in
   `tinker.json`.
6. **exits:** a test reaches each exit an op
   declares (ADR 0159).
7. **effects:** each exit's write set matches
   `tinker.effects` (ADR 0175).
8. **kept:** in an app with a `build`, each
   answer the build would keep is the one a new
   run gives in the tests (ADR 0220).
9. **outside:** each command that `stages` in
   `tinker.json` names (ADR 0179).

It also warns, and stays green: of an operation
that grows too big, of a part that repeats, and of
code that only tests use. For the last one, name
the files that start your app:

```json
{ "entries": ["cmds/*.{ts,tsx}"] }
```

Only `tinker check: OK` says the work is done.
Exit `0` is done, `1` has findings, `2` is a
bad call, config or tool.

**It runs on Node and on Bun.** On Windows it
needs Node: the TypeScript 7 API cannot run
under Bun there (ADR 0220).

**Build and run the app.** `build` in
`tinker.json` names the page and the server.

```bash
tinker dev    # the page and the server
tinker build  # one binary: dist/server
```

`tinker build` reads the app's graph and puts in
the shortcuts it proves: a call in one run, and
an answer kept until its tables are written.
`"aot": true` in `build` makes the server as
machine code: it starts faster and is smaller.
`tinker dev` runs each operation in full. More:
`packages/cli/README.md`.

**Pick the types tool.** `"types"` in
`tinker.json` picks the tool of the types
stage. All three print the same lines.

- `"bun"` (the default): `bun check`. It needs
  Bun 1.5, and takes about half the time of `tsc`.
- `"tsc"`: the app's own TypeScript.
- `"tsrs"`: see below.

```json
{ "types": "tsc" }
```

**`tsrs` runs the three steps that read
types:** the types stage, lint and the graph.
With `"types": "tsrs"`, lint runs its
type-aware rules on `tsrs-lint`, and the graph
reads types through `tsrs`. Each comes from the app's own
`tsrs` package, so add it to the app's
`devDependencies`. The findings and
`tinker.graph` stay the same. Hedl's full
check: 43.9 s to 23.6 s, median
(`benchctl ab`: b is faster).

**Let it run content mappers.** A TypeScript
7.1 content mapper types a file that is not
code, such as Reylo's `.sql` queries. It is a
program, so TypeScript runs it only when told.
Tell the check in `tinker.json`:

```json
{ "runExternalCode": true }
```

The types stage then passes `--runExternalCode`
to its tool, and the graph reads the
mapped types. Without it, a `tsconfig.json`
that lists `contentMappers` fails with TS18068
(ADR 0216).

**Read a finding.** One line,
`<file>:<line> <rule id> <what is there>`, then
the fix from the skill. The last line says what
to do next.

```text
src/a.tsx:64 tinker/kind kind "locked" has no case
  Right: a `switch` on `kind`, with a case for
  each kind the check names. Do not add
  `default:`. Do not cast.
  more: tinker skill load @tinkered/react#react

ran: types (1 finding)
skipped: rules, graph, tests, exits, effects
tinker check: types failed.
Next: fix each finding, then run `tinker check`
again.
```

**Write the files, read the diff.**
`tinker check --write` writes `tinker.graph`
and, once the tests pass, `tinker.effects`.
Commit both.

- A line that differs is a finding at the op.
- Meant the change? Run `--write`. The reviewer
  reads the diff.
- Did not mean it? Fix the code. Never delete an
  assert to make a finding go away.
- The graph also has a `copy` line for a subtree
  in two places, and an `outside` line for each
  folder of code outside `src/`, `cmds/` and
  `tinker/` (ADR 0186).

**The start budget.** `cmds/index.html` has
170 KB gzip by default. A cmd counts only when
`budgets` lists it; a server never does. A
chunk that only `import()` reaches does not
count. Over the limit, the finding names the 3
biggest packages:

```text
cmds/index.html:1 tinker/budget
start 253.6 KB gzip, over 170 KB;
most (raw): (app) 583.5 KB, react-dom ...
```

**Move to a new Tinker.** Run
`tinker upgrade`. It moves each `@tinkered/*`
package to npm's latest, installs, and rewrites
the code each new version changed. Then run
`tinker check --write` and read the diff. Moved
the versions by hand? Run
`tinker upgrade --from <old version>`.

When npm has a newer CLI, `tinker check` says so
in two lines above its last block.

`tinker skill load <skill>` prints a skill.
The whole CLI:
[packages/cli](packages/cli/README.md).

## Performance

A page and a cmd pay for each library at start.
A server pays once, then serves. Each item links
to its section of the
[performance skill](packages/core/skills/core/performance/SKILL.md).

- **Load a heavy library on first use.** A
  resource's factory imports it, so it loads
  when an op needs it. The template with
  `marked`: 151.7 KB at start, 140.6 KB this
  way.
  [Skill](packages/core/skills/core/performance/SKILL.md#load-a-heavy-library-on-first-use).

  ```ts no-check
  const markdown = resource({
    label: "notes.markdown",
    factory: async () => {
      const { marked } = await import("marked");
      return {
        toHtml: (text: string) =>
          marked.parse(text, { async: false }),
      };
    },
  });
  ```

- **A server imports at the top.** The cost
  lands once, at start.
  [Skill](packages/core/skills/core/performance/SKILL.md#pick-by-side).
- **Write schemas with `zod/mini`** (ADR 0181).
  [Skill](packages/core/skills/core/performance/SKILL.md#schemas).
- **Keep the start budget.** `tinker check`
  fails a page or cmd over its limit. If start
  needs the code, set the entry's own limit,
  with the reason.
  [Skill](packages/core/skills/core/performance/SKILL.md#high-a-page-or-cmd-over-its-start-budget-tinkerbudget).
- **Measure one page load as one trace.** One
  `page.load` span, from a real far user, shows
  the slow step. easel: the route took 5 ms; the
  wire was the cost.
  [Skill](packages/core/skills/core/performance/SKILL.md#measure-one-page-load-as-one-trace).
- **Put the first data in the HTML.** Then the
  page waits for no socket. easel: a canvas page
  in 1.2 to 1.3 s, not 4.9 s.
  [Skill](packages/core/skills/core/performance/SKILL.md#put-the-first-data-in-the-html).
- **Open the socket early.** On a far link a
  socket open took 1.2 to 2.6 s:
  `ws.client({ url, connect: "eager" })`.
  [Skill](packages/core/skills/core/performance/SKILL.md#open-the-socket-early).
- **Read over HTTP when no socket is needed.**
  `http.client` sends a call as one POST and
  a watch as one SSE stream (ADR 0215). The
  socket attaches to `http.server`: one path,
  one services list. The playground's guide
  opens no socket.
  [Skill](packages/core/skills/core/performance/references/http-link.md).
- **Render while the scope starts.** Do not wait
  for `ready`. On a route with its own opening
  view, set `pendingMs: 0, pendingMinMs: 0`.
  The hold starts only once a pending view has
  shown.
  [Skill](packages/core/skills/core/performance/SKILL.md#render-while-the-scope-starts).
- **A heavy page loads as its own document.**
  A client move reads each part on the socket,
  one after the other (easel: 3.3 s). A link
  with `reloadDocument` brings the data in the
  HTML.
  [Skill](packages/core/skills/core/performance/SKILL.md#a-heavy-page-loads-as-its-own-document).
- **Mistake: the first screen waits for the
  socket.** Check: a far user's `page.load`
  trace shows no socket wait before the first
  screen.
  [Skill](packages/core/skills/core/performance/SKILL.md#high-the-first-screen-waits-for-the-socket).

## More

- [Start](docs/start.md): add Tinker to an app
  you have, and try it online.
- [Upgrade](docs/upgrade.md).
- [The packages](docs/packages.md), and more to
  read.
- [Work on Tinker itself](docs/contributing.md).
