# @tinkered/cli

The `tinker` command (ADR 0156).
It is made for an agent that writes the code.
`tinker check` runs every fast gate.
Each finding prints its fix.
The fix text comes from the skill.

## Install

```bash
bun add -d @tinkered/cli
```

Run it with `bunx --no-install tinker check`. Without
`--no-install`, in a folder that does not have this
package, `bunx` downloads and runs another package
that is named `tinker`.

Each release also attaches tarballs to its
GitHub release; the
[changelog](../../CHANGELOG.md) lists them.

## Commands

`tinker --help` prints the first page: when
to run which command, then all of them
(ADR 0194).

```text
tinker: the check for an app an agent writes.

After each edit:
  tinker check
  Fix each finding, then run it again. Only
  "tinker check: OK" means the work is done.
After you change an operation or a test:
  tinker check --write
  Then read the diff of tinker.graph and
  tinker.effects, and commit them. A changed
  line you did not mean is a bug.
To learn an app you did not write:
  tinker graph
A finding names its skill:
  tinker skill load <skill>

Commands:
  tinker build [root]
  tinker check [root] [--json] [--write] [--no-tests]
  tinker dev [root]
  tinker graph [root] [--write]
  tinker pins [root] [--since <ref>] [--json]
  tinker skill list
  tinker skill load <skill>
  tinker upgrade [root] [--from <version>]
  tinker walk [root] [--at-once] [--lanes <n>]
More on one: tinker <command> --help
```

- `tinker <command> --help` prints the usage
  of one command, and what it does. `-h` and
  `tinker help <command>` print the same.
- `--help` prints to stdout, with exit `0`.
- A bare `tinker` prints the first page to
  stderr, with exit `2`: it ran nothing.

A wrong call prints to stderr, with exit `2`:
what is wrong, the usage of that command, and
where to read more.

```text
tinker graph: no flag --json.
usage: tinker graph [root] [--write]
More: tinker graph --help
```

An unknown command prints the command list.
A word from another tool also gets what to
run in its place: `serve`, `start`, `test`,
`lint`, `fix`, `init` and `skills`.

```text
tinker serve: no such command.
To run the app, use `tinker dev`. To check a
change, use `tinker check`: it runs the tests
that tinker.json names, and starts no server.
Commands: build, check, dev, graph,
pins, skill, upgrade.
More: tinker --help
```

It runs on Node, and on Bun with
`bun --bun tinker`. On Windows it needs Node: the
TypeScript 7 API cannot run under Bun there
(ADR 0220).

## Build and dev

`tinker.json` says what the app is made of
(ADR 0220):

```json
{
  "build": {
    "page": "cmds/index.html",
    "server": [
      "cmds/host.ts",
      "cmds/telemetry-worker.ts"
    ],
    "plugins": ["./scripts/runtime.ts"]
  }
}
```

- `server`: the server's entry, then its
  workers.
- `page`: the page's `.html`. Leave it out when
  there is no page.
- `plugins`: files with the app's own Bun
  plugins, each its default export. The build
  takes them; dev does not.
- `aot`: `true` makes the server as machine code.
  See `tinker build` below.

Both commands need `bun`. The page needs
`vite-plus`. On Windows, `tinker` itself must run
on Node: do not start it with `bun --bun`.

### `tinker build`

It makes the page with Vite, then the server as
one Bun binary, `dist/server`, with the page
inside. Start it with `dist/server`.

It reads the app's graph first, and puts in the
shortcuts the graph can prove:

```text
page    dist/client, inside the server
server  dist/server
short   27 calls in one run, 58 answers kept:
        dist/linked.ts
```

- **One run:** an address with no hook around it
  runs your operation alone. Without it, a call
  is three runs.
- **A kept answer:** an operation that only
  reads gives the same answer, for the same
  input, until a table it reads is written.

You write nothing and commit nothing for it. The
build reads the graph each time, so a shortcut
is never old. `dist/linked.ts` is there to read:
its end says what runs in full, and why.

**Machine code.** With `"aot": true`, Bun turns the
server into machine code (ADR 0236). The shortcuts
and the page are in it all the same:

```json
{
  "build": {
    "page": "cmds/index.html",
    "server": ["cmds/host.ts"],
    "aot": true
  }
}
```

The server of our template, on one machine:

- first answer after the start: 32 ms, not 68 ms;
- CPU for one call: about 54 µs, not 91 µs;
- file: 88 MB, not 168 MB.

It needs Bun 1.5, and Bun calls it experimental. The
build takes longer: 9 s, not 5 s. A type error stops
it, as Bun reads the types. It makes a server for the
system it runs on, and for no other.

Two limits:

- Only one process may write the database.
- An answer that ran a package is kept only when
  `graph.pure` names the package.

The binary runs in any folder. It does not read a
`bunfig.toml` there.

The build stops when the page holds server code,
or when the page or the server holds test code.

### `tinker dev`

It runs the app for a person to use: the server
with `bun --hot`, and the page on Vite. Each
operation runs in full: dev has no shortcut.

- `DEV_PORT` (5173) is the page's port.
- `API_PORT` (3001) is the server's. The server
  gets it as `PORT`.
- `PUBLIC_ORIGIN` is the page's address, when you
  do not set it.

It runs until you stop it. To check a change,
run `tinker check`.

### The page's config

`tinker()` gives `vite.config.ts` what each app
shares: the page's root, the aliases of
`tsconfig.json`, `dist/client`, the dev ports and
the page guard. Your own setting wins.

```ts
import { tinker } from "@tinkered/cli/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite-plus";

export default defineConfig({
  plugins: [
    tinker({ server: ["/rpc", "/api"] }),
    react(),
  ],
});
```

`server` lists the paths your server answers. In
dev, Vite sends them on to it.

## The check loop

`tinker check` runs these stages in order.

1. **types:** the app's `tsc`, the kind gate and
   the cast gate.
2. **rules:** Tinker's rules, then the app's
   other lint.
3. **graph:** the graph of the code must match
   `tinker.graph`, and keep each graph rule.
4. **budget:** the start code of the page, and
   of each listed cmd, must fit its limit.
5. **tests**, **exits** and **effects:** see
   below, when `tinker.json` names the tests.
6. **kept:** when `tinker.json` has a `build`.
   Each answer the build would keep must be the
   one a new run gives in the tests.

- The types, the lint and the graph run at the
  same time when they fit in the memory (see
  below). The report keeps the order above.
- Only the first stage that fails prints its
  findings.
- `ran:` names each stage that ran. It has the count
  of its findings, and the file that `--write`
  wrote.
- `skipped:` names each stage that did not run.
- One test run gives the exits, the effects and the
  kept answers. So when the exits fail, `ran:` still
  counts the findings of the other two (ADR 0234).
- Before the tests, at most 5 findings print: the
  next look is fast. After the tests all print: the
  next look costs a whole test run.
- One fault prints once.
- A finding is one line, then its fix.
- The last line is the next step.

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

Only this says the work is done:

```text
ran: tsc, lint, rules (66 files)
tinker check: OK
```

To make the check faster:

- Let `tsc` keep what it knows of each file. Its
  next run checks only what changed. Set this in
  the app's `tsconfig.json`, as Vite's own
  template does:

  ```json
  "incremental": true,
  "tsBuildInfoFile":
    "./node_modules/.tmp/app.tsbuildinfo"
  ```

- Use the Rust engine for the types, the lint and
  the graph: add `tsrs`, and set
  `"types": "tsrs"` in `tinker.json`.

Each of the types, the lint and the graph holds
the whole app in memory. So the check looks at the
free memory, and at how much code the app has:

- all three at the same time: 1.5 GB, and 1.5 GB
  for each MB of code;
- the graph beside the other two, which run one
  after the other: 1 GB, and 1 GB for each MB;
- with less than that, one at a time.

The Rust engine (see above) needs half of that. The
report is the same each time. An app with 1 MB of
code needs 3 GB for the first way. The type program ends
before the tests start.

When the tests fail, the check prints their last 40
lines. If they said more, it also names a file with
all of it, in `node_modules/.cache/tinker/`.

`--json` prints the same report as data:
`kind` is `ok` or `failed`. When the tests fail it
is `red`, and `log` is the path of that file. Each
kind has `ran`, and each but `ok` has `skipped`.

### A quick check: `--no-tests`

`--no-tests` stops after the graph (#104).
It reads the files and runs no app code.
Use it before each commit, when the tests are slow.

- It skips the tests, and the stages that need
  them.
- It skips each stage from outside, because such
  a stage runs only after all of Tinker's own.
- Each finding still prints its fix.
- Clean, it exits 0, but it never prints OK.

```text
ran: tsc, lint, rules (364 files), graph (...)
skipped: tests, exits, effects (--no-tests)
tinker check: stopped before the tests
(--no-tests). This is no OK.
```

Run `tinker check` with no flag before you call
the work done.

Exit codes:

- `0`: done, a help text, or clean up to the
  graph with `--no-tests`.
- `1`: one finding or more.
- `2`: a wrong call, a config it cannot read, a
  tool it cannot run, or a tool with no config.

The check has no lint or type config of its own.
It runs the app's own tools:

- `tsc --noEmit`, when the app has a
  `tsconfig.json`;
- `vp lint`, when the app has a `vite.config`.

A tool with no config is skipped, and the
`skipped:` line says so. Then the answer is
`tinker check: not done`, with exit 2: only a
run of every stage can say OK.

## The graph

`tinker graph` prints the app's graph. It has one
line per operation (ADR 0161), then one per view
(see View lines), then one per capsule (see
Capsule lines). It ends with the outside lines
(see Outside lines). An op line holds facts:

- `exits`: each way out, as the exit stage names
  them;
- `faults`: each fault its calls of a contract
  member can end with;
- `reads`: each cell read, and how;
- `writes`: each cell write, and how;
- `calls`: each operation it runs;
- `uses`: each resource its `depends` names;
- `needs`: what its `run` takes from outside its
  deps and its input (see Needs and tables);
- `tables`: the tables its `run` reads and
  writes;
- `tree`: its branches, callbacks and op calls
  (see Tree, depth and weight);
- `own`: Sonar's Cognitive Complexity of its
  own tree alone (a call adds nothing);
- `depth`: its deepest nesting, through calls;
- `reach`: how many other ops its calls reach,
  each once;
- `weight`: its Cognitive Complexity, through
  calls.

```text
issue.move.do exits{gone,moved,stale} faults{}
  reads{issues.list.of} writes{issues.list.set}
  calls{issues.inTeam} uses{} needs{}
  tables{} tree{issues.inTeam ?: if if}
  own{3} depth{1} reach{1} weight{3}
members.invite exits{already,invited} faults{}
  reads{} writes{} calls{} uses{drizzlePg.tx}
  needs{await,drizzle-orm}
  tables{put:invite,read:member} tree{} own{0} depth{0} reach{0} weight{0}
```

- A name is the label, never a local name.
- The sets hold all the code of `run`, callbacks
  too. They do not say which exit a write is on.
- A dep written in place, in a `const`, or spread
  from one reads the same.
- A dep taken apart in the body,
  `const { list } = deps`, reads the same as one
  taken apart in the parameters.
- A bare cell dep, `all: issues`, gives `run` its
  value: that reads `issues.list.get` each run.
- A member of an rpc contract that a capsule
  exports is named: the capsule's label, `.`,
  the export's key, `/`, the contract's key.
  `access.user["users.me"]` gives
  `calls{access.user/users.me}`. The key may be
  a name too: `access.user.list`.
- The `/` marks a contract member: the
  contract's name, then the contract key.
- A bare `rpc` or `remoteData` const has no name
  of its own, so its place names it, as a mark
  line does: `api["todo.add"]` gives
  `calls{src/contract.ts#api/todo.add}`.
- A board's own operation is a member too:
  `todo.board.invalidate` gives
  `calls{todo.board/invalidate}`.
- An operation a package ships has types only.
  It is named by the package and its path there:
  `calls{@tinkered/bun#ws.client.reset}`. It may
  end with any fault, so `faults` gets `?`.
- A `run` on a choice, `(a ? x : y).run()`, may
  call each one, so `calls` has both.
- An operation or a cell that a capsule exports
  is named as its import is: `mail.send` gives
  `calls{mail.send}` (#69). The capsule's
  `exports` object must be written in the
  `capsule` call.
- A call of the op that a tag holds (an op slot,
  ADR 0151) names the slot: `calls{slot:<tag>}`.
  The graph does not follow the fill in a cmd: a
  test scope can fill it with another op. The op
  may end with any fault, so `faults` gets `?`.
  A use the graph cannot follow, such as a loop
  over a list slot (`tag.all`), names the slot
  too: the dep can run only the slot's ops (#71).
- A member is named only when the capsule's
  `label` is a string and its `exports` object
  is written in the `capsule` call.
- A call of a named member adds each fault of
  Core's `Fault` set to `faults`. The set comes
  from the contract's own type: its `fault.is`
  guards an `RpcFault`, and its `fault` is the
  set. A change in Core changes the line. A type
  the graph cannot read gives `?`.
- A call of `access.user["users.me"]` gives:

  ```text
  faults{decode,encode,failed,invalid,link,missing,refused}
  ```

- Two member calls give one set. An op with no
  member call gives `faults{}`. A `?` in `calls`
  adds `?` to `faults`: a call the graph cannot
  see may go over the wire.
- The set is what a call can end with. The line
  does not say which side runs the member.
- An `atScope` or `atNamespace` controller reads
  and writes as the cell's `controller` does.
- `uses` comes from `depends` alone, never from
  `run`. It names a resource by its own label
  when the dep is the `const` that holds the
  `resource(…)` call (`tx`), a keyed read of it
  (`row({ id })`), or a capsule's export of it
  (`db.pool`).
- A whole capsule as a dep, `{ store }`, gives
  `run` its start value: `uses{mail.store}` is
  the capsule's label.
- The graph reads `src` and `cmds` only.

The graph is facts only. It never judges them.
The reader judges: a person or an LLM reads the
line and its diff, and asks if the change is
meant.

An empty set means "none". A `?` in a set means
"the graph could not see here": it never guesses.
A set gets `?` when the code can touch a dep in a
way the graph cannot follow:

- a dep handed on: passed to a function, put in
  an array or an object, or given another name;
- the deps handed on whole, a rest
  `{ a, ...others }` taken from them, or a key
  the graph cannot read, such as `{ [key]: x }`;
- a call on a dep the graph does not know, such
  as `list.watch(…)`;
- a dep the graph cannot name: a
  member through a capsule whose `label` or
  `exports` object is not written in the call,
  a member under a key not written in the code,
  a member under a key not in the contract,
  such as the handle's own `answer` op, a
  capsule export the graph cannot read, or a
  cell whose label is not written as a string;
- a tag dep that holds a cell, a view or a read
  (ADR 0151), through any edge: it gives
  `reads{?}`, and a cell `writes{?}` too;
- a `run` passed by name, not written in place.
  With a dep the graph cannot name, every set
  gets `?`.

A dep's `run` or `settle` handed on by name is a
call of its op (#80):
`startViewTransition(flip.run)` gives
`calls{ui.flip}`.

A remote board's member is named by the cell it
holds, bare or through a capsule (#101):
`todoBoard.todos.where({})` reads
`todo.list.where`. An rpc member is named both
ways too: `todo.api["todo.add"]` runs
`todo.api/todo.add`.

The `?` goes in each set that dep can touch: a
cell in `reads` and `writes`, a read in `reads`,
an operation in `calls`. For a dep the graph
cannot name, its type in `run` says which.

A tag that holds a union of unit kinds, or a held
cell that `run` never uses, may show no `?`.

Any other resource dep gives `uses{?}`. Some
examples:

- a `const` that holds another `const`;
- a member of a namespace import;
- a label not written as a string;
- a key not written in the code;
- a tag that holds the resource.

A cell, an operation, or a capsule dep is no
resource. It adds nothing to `uses{}`.

The graph reads each op's own body. A resource's
own code is not read: a write inside a
resource's value does not show.

### View lines

After the op lines comes one line per view: a
top-level declaration whose code calls
`useData` or `useRun` from `@tinkered/react`.
The lines are sorted by name.

```text
view src/home/home.tsx#SignIn
  reads{home.signInStep.get}
  runs{home.askAgain,home.askForCode}
```

- The name is the file from the app root, `#`,
  and the declaration's name. A `const` keeps
  its name through `memo(…)`. A default export
  with no name is `default`.
- A function nested in another counts for the
  top-level one. So do callbacks.
- `reads`: each `useData` first argument, in
  the words of an op line: a cell `label.get`,
  a part `label.where` or `label.of`.
- `runs`: each `useRun` first argument: an op
  label, or a contract member
  (`access.user/users.me`).
- A first argument the graph cannot name gives
  `?`: a capsule's cell export, a variable, a
  keyed resource.
- The hooks are found by their named import. An
  alias, `useData as read`, counts. A local
  function named `useData` does not. Nor does
  `R.useData` through `import * as R`: it gives
  no line.
- A hook call outside a top-level function,
  `const`, class or default export gives no line.
- The line names the declaration that holds the
  call. It is a fact, not a claim that the
  declaration is a component. So a custom hook
  that calls `useData` or `useRun` gets its own
  view line. A component that calls the custom
  hook gets none.
- A view line holds no `faults`: the op lines
  hold them.
- A view line holds no writes. `useController`,
  `useResource` and the `set` of
  `useData(…, { writable: true })` are not read.
- It does not say which case of a cell's `kind`
  runs which op.
- No graph rule reads a view line.

### Capsule lines

After the view lines comes one line per capsule
(ADR 0187). The lines are sorted by name.

```text
capsule mail.warm exports{held=mail.held}
  governs{} config{waitAtMost} hooks{start}
capsule sea exports{api=sea.api,board=sea.board}
  governs{} config{} hooks{}
```

The file holds each part, empty too:
`exports{} governs{} config{} hooks{}`.

- The name is `capsule`, then the capsule's
  label. A label not written as a string gives
  no line.
- A capsule with no exports still has its
  line, with `exports{}`.
- `exports`: each key, `=`, and the label of
  the unit it holds.
- `key=?`: a unit the graph cannot name.
- A key alone holds no unit: a component or a
  plain value.
- `governs`: the keys of `govern`. A capsule
  with `governance: true` gives `governs{*}`.
  Only the literal counts: any other value
  gives `?`.
- `config`: the keys of `config`.
- `hooks`: the name of each hook.
- A record not written in place, a spread, or a
  key the graph cannot read gives `?`.
- A spread in the options may write any part.
  A part not written after the last spread
  gives `?`: `config{?}`.
- No graph rule reads a capsule line.
- Two capsules with one label give two lines
  with one name. The check matches each by its
  whole line, as it does a mark line. The
  graph gives no `[2]` index: it cannot see
  the order of `capsules`.

#### A capsule that rpc or remoteData makes

An rpc or a remoteData that a capsule exports
makes a capsule of its own. Each gets a line,
named by the export's path, as a contract
member is (`sea.api/wave.press`).

```text
capsule sea.api exports{…,
  wave.press=sea.api/wave.press}
  governs{} config{implement,…,retry}
  hooks{run,start}
capsule sea.board exports{…,waves=sea.waves}
  governs{waves}
  config{initial,load,read,refetchInterval,serve}
  hooks{session,start,write}
capsule sea.board.wire exports{…,
  waves=sea.board.wire/waves}
  governs{} config{implement,…,retry}
  hooks{run,start}
```

- A remoteData makes two capsules: its cells
  (`sea.board`) and its rpc, the wire
  (`sea.board.wire`).
- Their parts are what Core's `rpc` and
  `remoteData` make: the exports, config keys
  and hooks that Core's own capsules hold.
- `answer` and `stream` name the rpc's label:
  `rpc.answer`, or `remoteData.answer` on a
  wire.
- A spread in the rpc's options may write its
  label: then `answer=?` and `stream=?`.
- A cell whose mode is not written as a string
  may be keyed, with an `.ask` key. Its wire
  line then has `?`.
- An rpc or a remoteData that no capsule
  exports gives no line: one handle could have
  two names.

### Hook lines

After the capsule lines comes one line per
capsule hook whose code touches a unit (#72).
The lines are sorted by name.

```text
hook dispatch#start runs{dispatch.pump}
hook tap#run writes{tap.seen.update}
  wraps{mail.send}
```

The file holds each part, empty too:
`reads{} writes{} runs{} wraps{} uses{}`.

- The name is the capsule's label, `#`, and the
  hook's name: `start`, `run`, `write`, and so on.
- `reads` and `writes`: the call made at once on
  a `load(cell)` or a `controller(cell)`.
  `load(seen, kept).update(…)` gives
  `tap.seen.update`.
- `runs`: the op of each `run` or `settle`, on
  the event or on a scope a callback gets.
- `wraps`: the op of each
  `isEventFor(event, op)`. A cell or a tag
  wraps nothing.
- `uses`: each resource a `load` builds, as an
  op's `depends` names it: `load(shore)` gives
  `uses{tide.shore}`.
- An op the graph cannot name gives `?`. So does
  a `run` or a `load` handed on as a value.
- A hook that touches no unit gives no line. So
  does a `hooks` object written elsewhere.
- No graph rule reads a hook line.

### Needs and tables

`needs` answers one question: can this `run` give
another answer for the same input? With empty
`reads`, `writes`, `uses` and `needs`, and calls
that are the same, it cannot (ADR 0218). The
words:

- `await`: it waits.
- A tool from the second parameter: `clock`,
  `raise`, `log`, `signal`, `random`.
- `Date.now`, `Math.random`: the language's own.
- `sql.now`, `sql.random`: SQL that reads the
  clock (`unixepoch()`) or makes a random value.
- `page`, `bun`, `node`: something of the host,
  such as `fetch` or a file. Bun's database is
  `bun:sqlite`: `tables` says what it does.
- A package's name: `postal-mime`. The graph
  does not read its code, so it may write.
- `given`: a function handed in, by the input or
  a tag, or one picked at run time
  (`table[input]()`). The graph does not read it,
  so it may write, and `tables` does not say so.
- `state`: a value outside the `run` that a call
  can change: a `let`, or a `const` that some
  code of the app changes. The graph follows each
  use of the name: a part of it, another name, a
  function it is given to, a class's own fields.
  A use it has no rule for counts as a change.
- `?`: a `run` the graph cannot read.

The app's own plain functions are read in place:
a guard that calls `Date.now()` gives its caller
`needs{Date.now}`. What only makes a value is no
need: zod, `URL`, `Headers`, `Response`,
`Bun.escapeHTML`.

`tables` is a verb and a table for each
statement: `read`, `put` (an insert), `set` (an
update, one per column) and `drop` (a delete).

```text
store.message.flag needs{bun:sqlite}
  tables{read:messages,set:folders.unread,
  set:messages.unread}
```

- The SQL text is read where it goes to
  `bun:sqlite`, to Bun's SQL client, or into
  drizzle's `sql`: a string, or a template whose
  holes are `const` strings or tables. A choice
  of two texts gives both.
- Each statement of a text counts, one after
  `with` too. `public.teams` is `teams`.
- An app function the `run` calls counts as its
  own code: what it writes is in `tables`.
- Text the code does not have gives `read:?`:
  read it as "any table, any write".
- So does each use of a database the reader has
  no rule for: `db["run"](…)`, `db.query.bind`,
  `sql.file(…)`, or a statement kept in a value
  whose code does not say it.
- A statement made outside the `run` counts where
  the `run` names it: `stmts.byId.all()`.
- A drizzle call names the table its `const` is
  made with: `sqliteTable("task", …)`.
- Another database gives its package in `needs`,
  and no tables.
- No graph rule reads the two parts yet.

A method that hands on the database, such as a
session's `transaction.db()`, is no need: what is
done with it is in `tables`.

A tag that a session or one call may bind is a
need too, `tag:viewer`: two callers may get two
answers. One that only the scope binds is none.

### Serve lines

After the hook lines comes one line per address
an rpc capsule runs (ADR 0218). It says what the
command connects.

```text
serve cmds/server.ts#issue.move
  runs{issue.move.do}
  onStart{issues.demoSignIn}
```

The file holds each part, empty too: `runs{}
onStart{} onSuccess{} onError{} onFinish{}
retry{}`.

- The name is the file that calls
  `issues.api({ implement })`, `#`, and the
  address.
- `runs`: the app's operation at that address.
- The hook lists keep the order they run: the
  capsule's hooks, then the entry's. They are
  not sorted.
- `inherit: false` on an entry drops the
  capsule's hooks.
- `retry{failed=2}`: at most 2 more runs after
  a `failed` fault. An entry's `retry` takes
  the place of the capsule's.
- An operation of a capsule is read through the
  capsule, also when its config is filled:
  `const store = ledgers({ dir })` and then
  `"board.read": store.read`.
- A hook list is read in place, or in a `const` of
  the same file that only hook lists use.
- A value the graph cannot read is `?`: a hook
  list from another file or one that changes, or
  an operation a call returns.
- A capsule that sends its calls (`remote`)
  gives no line. Nor does a remoteData board.
- No graph rule reads a serve line.

### Mark lines

After the serve lines comes one line per fact of a
marker on a unit (ADR 0178). A marker is a tag
made with `on`. A tool outside Tinker reads these
lines.

```text
mark queue.extend @easel/world#move
  table{queue} from{claimed,asked} to{kept}
mark queue.requests src/marks.ts#state
  value{waiting}
```

- The words are `mark`, the unit's label, then
  where the marker is declared and its name.
  A package gives its name. A file of the app
  gives its path.
- The parts are the value. An object gives one
  part per key. Any other value gives `value{…}`.
- A value inside a value gives one part for each
  literal, named by its path: `set.status{open}`
  for an object, `from.0.live{false}` for an
  object in a list.
- A list keeps its order. Text with a space is in
  quotes. A value that is not a literal gives `?`.
- The whole line is its name. A changed value is
  two findings: one at the unit, one at the file.
- A plain tag's fact gives no line. So does a
  fact made outside the unit's `tags`.
- An app with no marker has no such line.

### Twice lines

One per operation that a served call may run
twice (ADR 0218): two or more operations below
the address call it.

```text
twice mail.open render.readMime
  by{invite.of,render.brief,render.message}
```

It shows only work worth doing once: the
operation, or one it calls, reads a table or runs
a package. And only work that gives the same
answer for the same input until a table is
written: the graph sees no write, it reads no
cell, and it needs no clock, no host and no
state. A package it runs
may still write: `needs` names the package. The
line does not say that the inputs are the same.
Look at the callers.

### State lines

One per change of a status column (ADR 0219). All
of them together are the state chart of a table,
read from the code.

```text
state pr.status#draft>requested
  where{approvals.request}
state pr.status#requested>approved
  locked{approvals.approve}
state task.status#started>done
  check{hedl.task.finish}
state invoices.status#any>imported
  by{invoices.reimport}
state pr.status#new>draft by{approvals.create}
```

- A status column is a column that the app writes
  with two or more different words, where the
  code of an update names one. You mark nothing.
- After the `#` come the word before and the word
  after. `new` is an insert. `any` means that the
  graph sees no check of the word before.
- The part says where the guard is:
  - `where`: in the `where` of the write. The
    database holds it.
  - `locked`: in the code, on a row that was read
    after a row lock on that table.
  - `check`: in the code, with no lock before the
    read. Safe with one writer (SQLite). With
    Postgres, two calls at once can both pass it.
  - `by`: no guard.
- The operation is the lowest one that holds the
  guard, or that inserts. For an update with no
  guard it is each operation where a call can
  start.
- A check counts only where it must hold: not in
  a `try`, and not in a branch that may not run.
- A check counts only for a row that the code
  read from that table: not for a word that the
  caller sent. The graph follows the row through
  names, calls and answers.
- `any` can also mean a check that the graph
  cannot follow: one in a plain function, in
  `rows.filter(…)`, or in the `where` of the read.
  Write it as an `if` in the `run`, or in the
  `where` of the write.
- What the graph has no rule for counts as
  unknown. So a field that the code changes after
  it made the value gives `any`, by any name and
  in any file: `row.status = "a"`. So does a call
  that may change it: `rules[0](row)`.
- When the code picks the new word by the old one
  (`row.status === "a" ? "b" : "c"`), the lines
  are only the pairs it can write: `a>b`, `b>c`.
- For two changes of one row in one call, both
  lines have the word that the code checked: `a>b`
  and `a>c`.
- The limits are in ADR 0219.
- A guard you remove changes these lines, so
  `tinker check` fails until you read the diff.
- `?` is a word the graph cannot read. An update
  by SQL text gives `#?>?`, also in drizzle's
  `sql` tag. So does one in a plain function that
  the `run` calls, when the column is a status
  column.
- An app can turn these lines and the lock lines
  off (ADR 0238):

```json
{ "graph": { "states": false } }
```

They are 40 to 50 % of the time of the graph in a
large app. The setting is for an app whose review
does not read them. After you change it, run
`tinker graph --write` and commit the file.

### Lock lines

One per order in which a call locks rows of two
tables or more (ADR 0219).

```text
lock teams>users by{admin.updateTeam}
lock users>teams by{admin.deleteTeam}
```

- A row lock is a `.for("update")`, an update or
  a delete on a Postgres transaction. It holds
  until the transaction ends.
- Each way through the code gives an order of its
  own: an `if` with two sides gives two.
- Two lines with two tables in opposite order can
  deadlock when two calls run at once, unless an
  earlier table of both lines makes one wait.
- SQLite has one writer, so it has no lock line.
- No graph rule reads a state line or a lock
  line.

### Tree, depth and weight

`tree` holds only these nodes of `run`, in the
order of the code (ADR 0186):

- a branch: `if`, `else`, `?:` (a ternary),
  `switch`,
  `case`, `for`, `while`, `catch`, and a run
  of the same `&&`, `||` or `??`;
- a callback: a function written in `run`,
  named by the call that takes it. A method
  prints with a dot, `.map(…)`, `.catch(…)`; a
  function prints its name, `setTimeout(…)`.
  One held in a variable is `fn(…)`, frozen
  (`Object.freeze`) or not;
- a call of an op, as `calls{}` names it. A
  call the graph cannot follow is `?`.

```text
order.place … tree{if(order.capture
  if(stock.reorder)) else(cart.hold)}
  own{4} depth{3} reach{3} weight{11}
```

- Children are in `( )`. Other code is left
  out.
- An `else if` is one `else`.
- The nodes of a test stand before its branch.
- `weight` is SonarSource Cognitive
  Complexity. A branch adds 1, and its depth
  when it nests. `else` and a logical run add
  no depth. A callback adds depth, not a point.
  `??` and `case` add nothing.
- Each op the calls reach counts once, as in
  CK's Response For a Class. It adds the depth
  of its shallowest call, and its own tree at
  that depth. A second call of it adds nothing.
- Each op in a call cycle, this op too, adds 1.
  The walk does not go round again.
- A call the graph cannot follow (`?`) adds its
  depth at each place.
- `own` is Sonar's number for the op's own
  tree alone: its branches, and 1 when its
  calls come back to it. A call adds nothing,
  and no callee tree adds. So `own` is never
  more than `weight`.
- `depth` is the deepest nesting through calls,
  with each op at the depth it is first reached.
- `reach` counts the other ops the calls reach,
  through any number of calls, each once: the
  ops the weight adds. A `?` call is not
  counted.
- `reach` counts the op calls in the tree, as
  weight does. A slot op in `calls{}` with no
  call in the tree is not counted.
- A `run` passed by name prints
  `tree{?} own{?} depth{?} reach{?} weight{?}`.
  A caller adds the call's depth to its weight,
  and no tree, and counts it once in its
  `reach`.
- The facts never fail the check. Move a check
  to its own op: the op's own tree gets
  smaller; its `weight` stays, now named.

### Copy lines

After the mark lines comes one line per copy: a
subtree in two places or more.

```text
copy for(if(stock.reserve))
  cart.fill order.place
```

- A copy has 3 nodes or more, and one is an op
  call. A `?` is not an op call.
- The places are two ops, or one op twice: then
  the op is named twice.
- A copy that one bigger copy holds in each of
  its places does not show. A part that two
  bigger copies share shows, with all their
  ops.
- No line number, so an edit above it does not
  change the line.
- The whole line is its name.

### Outside lines

The graph ends with one line per top-level
folder that holds code outside `src/`, `cmds/`
and `tinker/` (ADR 0186). Files at the app root
are the folder `.`.

```text
outside . files{2} lines{41}
outside lib files{43} lines{1834}
```

- `files`: the code files in the folder.
- `lines`: their lines of code.
- A code file ends in `.ts`, `.tsx`, `.mts`,
  `.cts`, `.js`, `.jsx`, `.mjs` or `.cjs`.
  A `.d.ts` file is not code.
- A line of code is not blank and not only a
  comment, as cloc counts it.
- The files are the ones git shows at the app
  root: tracked, plus new files that
  `.gitignore` does not drop. So a `dist/` adds
  nothing.
- Outside git: every file under the root but
  `node_modules/` and folders that start with
  `.`.
- The lines are facts. No graph rule reads them.
  A line that grows shows in the diff.
- They show when the graph has no other line
  too. An app with all its code in `lib/` and
  no op needs a `tinker.graph`.

### What it keeps for the next run

A run keeps what it read of each file, in
`node_modules/.cache/tinker/` (ADR 0224). The
next run reads only the files that an edit can
change, and prints the same graph.

- A file is read again when its text changes, or
  the type of something that it uses. A new body
  of a function does not count for the files that
  import it.
- To delete the folder costs time only.
- A run with `CI` set reads everything and keeps
  nothing. So the gate never rests on a kept
  fact.
- Another CLI, engine, tsconfig or package makes
  all of it old.

### The file

`tinker graph --write` writes the graph to
`tinker.graph`. Commit that file. Then the check
builds the graph again and compares. Each line
that differs is a finding at the operation, the
view or the hook:

```text
src/issues/ops.server.ts:80 tinker/graph
issue.move.do: writes{issues.list.set},
tinker.graph says writes{}
```

- Meant the change? Run `--write` again. The
  reviewer reads the diff of the file.
- `tinker check --write` writes it too, then
  runs the graph rules and the later stages.
- Did not mean it? Fix the code.
- No `tinker.graph` is one finding, when the
  graph has any line: an op, a view, a hook, a
  mark, a copy or an outside line. A root
  `vite.config.ts` gives an `outside .` line, so
  an app with no op needs the file too.
- The file's first line names its format:
  `# tinker.graph 5`.
- A file of an older format, such as 3, is one
  finding: run `--write` once, read the diff,
  and commit it. A file with no format line is
  format 1.
- A change to the line shape raises the format,
  with a CHANGELOG line that names the shape.
  An app that reads the file skips `#` lines.

### Graph rules

A graph rule says: each op that writes these
cells, or uses these resources, must call this
op (ADR 0167). Write it in `tinker.json`:

```json
{ "graph": { "rules": [
  { "writes": "issues.list",
    "calls": "issues.canWrite" },
  { "writes": "issues.members",
    "calls": "issues.canWrite",
    "except": {
      "team.create.do": "No team yet."
    } },
  { "writes": "issues.archived",
    "calls": "issues.canWrite" },
  { "uses": "drizzlePg.tx",
    "calls": "perm.canLead",
    "except": {
      "workspace.create.do": "No lead yet."
    } }
] } }
```

- `writes`: a cell pattern. A pattern names a
  cell, never a method: `issues.list` holds
  `issues.list.set`, `issues.list.setMany` and
  `issues.list.delete`.
- `uses`: a resource pattern, in place of
  `writes`. It matches the whole label. A server
  op that keeps its rows in a database writes
  through a resource, so its `writes{}` is empty.
- A rule has `writes` or `uses`, never both.
- `*` stands for one label part or more:
  `issues.*` holds `issues.archived`, not
  `issues`.
- A `*` pattern holds every cell under it, the
  page's own cells too. `issues.*` holds
  `issues.me`, which `issues.signIn` writes in
  the page: a finding. Name the server cells, as
  above, or put the page op in `except` with its
  reason.
- `calls`: the op each writer must reach in its
  `calls{}`, directly or through the ops it
  calls.
- An op the graph has no line for, such as an
  rpc member, ends the way: the graph does not
  follow the call to the server.
- The rule's own op is exempt.
- `except`: an op, with its reason. That op is
  no finding.

The graph stage tests each rule on the code's
graph. Each op that breaks one is a finding:

```text
src/issues/ops.server.ts:88 tinker/graph-rule
team.archive.do writes{issues.archived.set},
calls has no issues.canWrite
```

A `uses` rule says the same with its part:

```text
src/members/ops.server.ts:12 tinker/graph-rule
members.invite uses{drizzlePg.tx},
calls has no perm.canLead
```

A `?` or a `slot:` call in `calls{}` of the op,
or of an op on the way, is a finding too. The
rule cannot be proved:

```text
src/issues/ops.server.ts:88 tinker/graph-rule
team.archive.do writes{issues.archived.set},
calls{?} in team.archive.do cannot prove
issues.canWrite
```

A write or a resource the graph marks `?` is not
tested: it is not known. No rule, no finding: the
check finds no copy by itself.

## The limits

The check warns of an operation that grows too
big, of a part that many operations repeat, and
of work that one call repeats (ADR 0223). It
reads all three from the graph.

```text
warnings: 2 (they do not fail the check)
src/cart/ops.ts:12 tinker/complexity
  cart.fill has complexity 21, over 15
  fix: move a part of the run to an operation
  of its own
src/cart/ops.ts:40 tinker/copy
  3 operations have for(if(stock.save)), over 2:
  cart.fill, order.place, order.retry
  fix: move the shared part to one operation
  that each of them calls
tinker check: OK
```

- `tinker/complexity`: the op's `own{n}`. The
  default limit is 15, SonarQube's bar for one
  function.
- `tinker/copy`: a copy line (see above). The
  default limit is 2 operations. One operation
  that has the part twice counts once.
- `tinker/repeat`: a twice line (see above). The
  default limit is 2: the third operation below
  one address that asks for the same work is one
  too many. The inputs may differ: look at the
  callers.
- A warning is no finding: the exit status and
  `tinker check: OK` stay the same.
- Each rule shows its 5 biggest. `--json` gives
  every one, as `warnings`.
- They print once the graph stage is clean.

Set a number in `tinker.json`. One you do not
name keeps its default:

```json
{ "limits": {
  "complexity": { "max": 20 },
  "copies": { "max": 3 },
  "repeats": { "max": 3 }
} }
```

## Code that nothing uses

Name the files that start the app in
`tinker.json`: its commands, and its page and
workers when no command imports them.

```json
{ "entries": ["cmds/*.{ts,tsx}"] }
```

The check then follows each name from there, and
warns of what it does not reach (ADR 0237):

```text
warnings: 2 (they do not fail the check)
src/doors.ts:17 tinker/unused
  door.count: only tests/doors.test.ts uses it
src/doors.ts:4 tinker/unused
  doors.seen: written, and nothing reads it
  fix: delete it, or name the file that starts
  it in `entries`
tinker check: OK
```

- It names an operation, a resource, a cell, a tag
  or a capsule of `src/` and `cmds/`.
- A test is no use, and a script is none either.
  The line names them, so you see who would miss
  the code.
- An import alone is no use. Two operations that
  only call each other are both unused.
- To list a unit in the `exports` of a capsule is no
  use. To take it from there is one.
- A cell that is written and never read is named too.
- `import()` and `new URL("./worker.ts",
  import.meta.url)` are followed. When a file is only
  found by a pattern, or by a name made in code, name
  it in `entries`.
- A call from another program is not seen: an address
  that you serve counts as used. A file that
  `tsconfig.json` does not include is not seen either.
- Without `entries` the check says nothing of this.
  An entry that names no file stops the run.

## A watch outside a unit

The graph stage also finds each `watch` of a Core
reader outside an operation, a resource or a
capsule (#83). No unit owns that watch, so no
scope ends it, and no trace shows it:

```text
src/routes/inbox.ts:12 tinker/loose-watch
`remoteData` part `board.messages`: watched
outside an operation, resource or capsule
```

- A read of a `remoteData` part, through `const`s,
  names its part. Its fix is the data skill's
  recipe "Hold a remote part before the page
  reads it".
- Any other read prints "`watch` outside an
  operation, resource or capsule". Its fix is
  the capsule skill's "A foreign callback lives
  in a capsule".
- A test file is not read.

## The start budget

The page and a cmd pay for their code at start
(ADR 0183). The check builds each entry with the
app's Vite config, and writes no file. Start
code is the entry chunk and each chunk it
imports at the top. A chunk that only an
`import()` reaches does not count.

- `cmds/index.html` has 170 KB gzip by default.
- A page counts gzip; a cmd, minified bytes.
- A cmd counts only when `budgets` lists it.
- A server is never listed.

Set an entry's own limit, with the reason:

```json
{ "budgets": { "cmds/import.ts": {
  "limit": "430 KB",
  "reason": "loads typescript on use"
} } }
```

Over the limit, the finding names the 3 biggest
packages, in raw bytes:

```text
cmds/index.html:1 tinker/budget
start 253.6 KB gzip, over 170 KB;
most (raw): (app) 583.5 KB, react-dom ...
```

It is one line. The fix is in the skill
`core/performance`: load that package on first
use, in a resource.

### Which packages can be lazy

After the budget stage, the check prints a
block for each entry it sized (ADR 0199).
These are facts: no finding, and the exit
status does not change.

```text
start cmds/index.html 165.5 KB gzip of 170 KB
  react-dom 524.4 KB, top level: stays
  (app) 273.6 KB
  zod 52.4 KB, top level in 14 files: stays
  marked 38.0 KB, in notes.preview: can be lazy
  store 8.9 KB, in x.op, with another package: stays
  5 more under 4 KB: 12.1 KB
lazy cmds/index.html
  esbuild-wasm 4012.0 KB, by play.esbuild
  tiny 0.3 KB, by x.tiny: small
  zod 1.2 KB, by bugs.schemas: also at start
```

A `start` line is a package in the start code,
biggest first, in raw bytes. Then where the
app uses it, read from the code:

- `top level`: a file uses one of its names
  outside any function, imports it for its
  effect, or re-exports it. `in 14 files` when
  more than one file does.
- `in components`: every use is inside a
  function, and one is not in a unit body.
- `in <labels>`: every use is in a unit body.
  Up to 3 unit labels, then `<n> more`. A
  capsule hook counts as its capsule.
- `with another package`: no app file in the
  start code imports it.
- `in <labels>, with another package`: every
  use is in a unit body, and another package
  in the start code imports it too.

Only an import of a value counts: `import type`
does not. A name imported and never used reads
as top level: its import still runs.

The word at the end:

- `can be lazy`: only for `in <labels>` alone.
  Load it on first use, in a lazy module.
- `stays`: the other four. Moving the app's
  import of a package another one brings
  would move no bytes.
- `(app)`, the app's own code, has no word.

A package under 4 KB has no line of its own.
One line sums them: a split there gains about
1 KB gzip or less.

A `lazy` line is a package in a chunk that only
an `import()` reaches:

- `by <label>`: the lazy module that loads it.
- `by <file>:<line>`: an `import()` elsewhere
  in the app.
- `by <package>`: an `import()` inside that
  package.
- Up to 3 of them, then `<n> more`.
- `small`: under 4 KB.
- `also at start`: the start code has it too,
  so the split moves less than its line says.
- Both read `small, also at start`.

The block sits just above the `tinker check:`
line, in each report of a run that reached the
budget stage. `--json` gives the same facts as
`facts`.

## The tests and the exits

An exit is one way out of an operation: each
`kind` of its answer, a refusal, or a plain
return (ADR 0159). A test must reach each one.

Name the test command in `tinker.json`:

```json
{ "tests": "bun run test" }
```

Then the check runs three more stages:

5. **tests:** the command, run once. Red tests
   print the end of their output.
6. **exits:** each exit that the types declare
   and no test reached is a finding.
7. **effects:** each exit's write set must match
   `tinker.effects` (see below).

```text
src/todos.server.ts:41 tinker/exit `todo.remove.do`
answers `gone`, and no test reaches it
  Right: a test for each exit the check names.
```

The check adds no Vite config: the tests run
under the app's own. Name each package the
browser tests import in the browser project's
`optimizeDeps.include`. A package that Vite
finds mid-run makes it bundle again and reload
the page. A test file then fails to import, and
the rerun passes (#130).

A test scope lists the capsule that writes the
exits. A scope with no `exits` reaches none.

```ts
import { exits } from "@tinkered/cli/test";

const scope = createScope({
  capsules: [
    exits({ file: process.env.TINKER_EXITS }),
  ],
});
```

A page has no file. Its scope passes a store:

```ts
exits({ store: localStorage });
```

- The exits go to the key `tinker.exits`, as
  counts by `label<tab>exit`. One write for
  each burst; a run does not wait for it.
- A setup file of the browser tests leaves the
  store's text in `.tinker/exits/`:

```ts
afterAll(async () => {
  const exits = localStorage.getItem("tinker.exits");
  if (!exits) return;
  const name = crypto.randomUUID();
  await commands.writeFile(
    `.tinker/exits/${name}.json`,
    exits,
  );
});
```

- The check empties `.tinker/exits/` before the
  tests. Put `.tinker/` in `.gitignore`.
- The check sets `TINKER_EXITS` for the command.
  In a plain test run it is not set, and the
  capsule writes nothing.
- The check reads the label of an operation as
  a literal, and the return type of its `run`.
- A thrown error is not an exit.

### The write sets: `tinker.effects`

A write set is the cells one run of an exit
wrote. It holds the writes of each operation
that run called.

`tinker check --write` writes the sets to
`tinker.effects`, once the tests pass. Commit
that file. A plain check never writes it.

```text
# tinker.effects 1
issue.rename.do renamed writes{issues.list}
issue.rename.do stale writes{}
```

- One line per operation, exit and write set.
- An exit with two sets in the tests has two
  lines.
- The lines are sorted, each once. So two runs
  of `--write` give the same bytes.
- Only an operation that `tinker.graph` has a
  line for, and only a cell a graph line names.
  A library's cells and a test's own cells are
  in no line.
- A run that throws writes no line. Its writes
  count for the run that called it.
- Two runs side by side keep their own sets,
  and so do two child runs of one parent. The
  parent's set holds the cells of both.
- A capsule listed after `exits` has its hooks
  inside each run. A cell such a hook writes
  there counts for that run's line.
- The check reads the file's lines in any order,
  with LF or CRLF line ends.

Each op and exit whose write sets differ is
one finding, at the operation:

```text
src/issues/ops.server.ts:80 tinker/effect
issue.rename.do stale: writes{issues.list}
or writes{}, file says writes{}
  writes{issues.list}:
    tests/rename.test.ts:41
  writes{}: tests/rename.test.ts:12,
    tests/rename.test.ts:57,
    tests/stale.test.ts:8, 2 more
```

The check prints the finding on one line, and
each set on one line. They wrap here.

- Each set the runs gave has one line. It names
  the test lines that gave it (ADR 0197).
- A test line is the line of a test's call, as a
  path from the app's root.
- A run inside a run names the test of the run
  above it. Over a socket, the call's execution
  id names it, as for the reads below.
- The test lines are sorted by path, then by
  line number, each once. The line shows the
  first 3, then `N more`.
- `no test's call`: no test's call gave the
  set. A start hook, or a timer that no test's
  call set, made each of its runs.
- A timer that a test's call set keeps that
  call's chain, so its set names that test.
- A set that only the file has gets no line: no
  run gave it, so no test did.
- `--write` compares nothing, so it prints no
  such line.

- Meant the change? Run `tinker check --write`.
  The reviewer reads the diff of the file.
- Did not mean it? Fix the code.
- A set that comes and goes with no change to
  the code is a write that depends on time or
  order. Writing the file again does not help.
  Start at the test line its set names. Fix
  that code or its test.
- Never delete an assert and write the file
  again to make a finding go away.
- A set or an exit that the file has and no
  run gives is one finding too.
- No `tinker.effects` is one finding, when the
  tests wrote a set.
- The first line names the format:
  `# tinker.effects 1`. A file with no format
  line, or another format, is one finding.
- The check sets `TINKER_EFFECTS` for the tests.
  In a plain test run it is not set. With no
  `TINKER_EFFECTS` and no `tinker pins` env
  value, the capsule hooks no write.

### The reads: a test reads each answer

A test that calls an operation reads its
answer (ADR 0176). The exits stage fails on an
exit that a test's call reached and no test
read:

```text
src/issues/ops.server.ts:204 tinker/exit
`issue.rename.do` answers `stale`, and no
test reads the answer
(tests/issues-feature.test.ts:240)
```

- A test's call is a run with no run above it
  that a test file starts: a name with
  `.test.`, or a path under `tests/`.
- An app's start hook, timer or socket message
  is no test's call.
- A read is a get of one field of the answer,
  by code in a test file. `kind` alone counts.
- `await` alone is no read. `toBeDefined()`
  alone is no read.
- Only an answer that is a plain object or an
  array is judged. A void, a boolean, a number or a
  string is not.
- A server run with the call's exit is judged
  with the call. In one process the run above
  links them. Over a socket the call's
  execution id does.
- Two calls may hold one execution id, as with
  a seeded random. Then the server run goes
  with the call that is open when it starts.
  No open call, or more than one: the server
  run is not judged.
- A run inside another operation of the graph
  is not judged: its caller's answer is.
- A lifecycle hook (`onStart`, `onSuccess`,
  …) is not judged: its answer goes to the
  call's lifecycle, not to the test.
- One finding per operation and exit. It names
  the first test line, sorted, that called it.
  One read in any test clears it.
- The check sets `TINKER_READS` for the tests.
  Then the answer a test's call gives is a
  `Proxy` of the answer. With no
  `TINKER_READS`, the test gets the answer
  itself.
- `structuredClone`, `postMessage` and
  `v8.serialize` throw on the proxy. A test
  that clones the answer, or sends it to a
  worker, fails under the check.
- Run the tests in the `threads` or `forks`
  pool. A vm pool loads the module again for
  each file, so run ids may repeat there.

## The pins

`tinker pins` names each graph fact that no
test pins (ADR 0173). A test pins a fact when
it fails once the fact breaks.

```text
tinker pins [root] [--since <ref>] [--json]
```

It gives facts. It is never a gate: it exits 0
when it ran, with live mutants or none.

How it runs:

1. It runs all the tests once, with a trace
   (ADR 0235). The `exits` capsule writes each
   exit, write and call that a run reached, and
   the test file that reached it.
2. It puts in one mutant at a time: a fault put
   in on purpose, at a fact that the graph states
   and a test reached.
3. It runs only the test files that reached that
   fact, the file with the fewest facts first. A
   red run or a timeout kills the mutant. A green
   run leaves it live.

After a green `tinker check`, step 1 needs no
test run: the check keeps what its own run
reached. This holds until a file of the repo
changes. With `CI` set, or outside a git repo,
nothing is kept.

So for a small change, run these two:

```bash
tinker check
tinker pins --since origin/main
```

A run says how far it is, on stderr, and prints
each live mutant when it finds it. A run that you
stop still told you what it found:

```text
pins: one run of all the tests
pins: 212 mutants to try, in 41 operations
pins: 30 of 212, 2 live, 45 s, about 5 min left
```

The timeout: one and a half times all the tests,
and 5 s more. It is never less than 120 s.

The test files: each `*.test.{ts,tsx,mts,mjs}`
file of the app, outside `node_modules`. A folder
with its own `tinker.json` is another app, so its
files are left out.

The mutant kinds:

- **swap:** where the op answered one exit, it
  answers another exit it declares. Never
  from or to `refused`.
- **empty:** the answer keeps its `kind`. Each
  other field gets its empty twin: `0`, `""`,
  `[]`, a flipped boolean, or `null`.
- **drop:** a write of a cell in the op's
  `writes{}` is lost.
- **fail:** a call of an op in its `calls{}`
  throws.

An exit's first answer is its sample, when it is
plain JSON data. A `Date`, a bigint, a `Map` or
a class is not. An exit with no sample gets no
swap to it and no empty.

Each live mutant prints two lines. A last line
counts:

```text
src/throttle/dispatch.server.ts:17
dispatch.sendOne swap sent->idle lives
  reached by: tests/dispatch.test.ts
pins: 16 mutants, 7 live, 2 test files,
  0 not traced
```

A live mutant is one of two things. You judge
which:

- **dead API:** no caller reads the fact.
  Remove it.
- **a missing check:** a caller needs the fact,
  and no test says so. Add the check.

A test that checks an op's answers kills its
swaps. A test that reads a cell kills the drop
of its write.

- `--since <ref>` keeps the ops whose
  `operation({…})` lines changed since `<ref>`,
  the working tree included. A file git does
  not track yet counts as changed. With no op
  changed,
  it puts in no mutant.
- `--json` prints the same facts as one object.
- It exits 1 when it cannot run. An app with no
  `tests` command in `tinker.json` has nothing
  to pin.
- A test that fails with no mutant in stops the
  run. It prints the output of the tests.
- A write or a call that the graph does not
  state gets no mutant: a hook's, say (#72).
- A test file whose trace has no line is not
  traced: its scopes list no `exits`, or the
  `tests` command does not run it, as a file of
  Playwright. A `not traced:` line names them,
  above the count. `--json` lists them in
  `untraced`.
- With `--json`, the live mutants of the run go to
  stderr too, and stdout has the object only.
- A scope that does not list exits is not seen:
  it gets no fault and no trace.
- A live mutant may still be checked by a file
  that is not traced.

## The walk

`tinker walk` makes real calls on the real app,
state by state, and holds each call to rules that
any app must keep (ADR 0229, 0231). It finds what
no one wrote a test for.

```bash
bun add -d fast-check
bunx --no-install tinker walk
```

`walk` in `tinker.json` names the file that opens
the app:

```json
{ "walk": "tests/walk.ts" }
```

```ts
import { sqliteWorld } from "@tinkered/cli/walk";
import type { Walk } from "@tinkered/cli/walk";
import * as fc from "fast-check";

export default async function open(): Promise<Walk.App> {
  const { scope, rows, exec } = await startApp();
  return {
    world: sqliteWorld({ rows, exec }),
    people: { ann: scope },
    operations: [notes],
    values: { id: fc.integer({ min: 1, max: 3 }) },
    parts: ({ notes }) =>
      notes.map((note) => `done ${note.done}`),
    close: () => scope.close(),
  };
}
```

A finding prints the rule, the shortest way to
it, and its fix:

```text
touches a row it does not name: note.drop
  notes {"id":1,"text":"a"}
  ann: note.add {"text":"a"}
  ann: note.drop {"id":2}
  fix: look for a lost `where`, or name the link
  in `links`

tinker walk: 1 finding, 3 states, 19 calls. …
```

- It runs on Bun, so the `paths` of your
  `tsconfig.json` work.
- Exit `0` is no finding, `1` is a finding, and
  `2` is an app that did not start.
- What the app prints goes to stderr.
- `tinker check` does not run it. Put it in your
  CI beside the check.
- Use a test database of its own. The walk writes
  over all its rows.

How it runs:

1. It starts from the rows in the database.
2. In each state it calls every operation. The
   inputs come from the operation's own schema.
   A value that the schema refuses is not sent,
   and the same call is not made twice.
3. A call that gives a new state gives the next
   place to search. `parts` says what is new.
4. It makes some calls again with other people's
   rows beside them. Nothing may change.
5. It makes the way to each broken rule shorter,
   and runs it again.
6. It puts the first rows back.

The rules that need no line from you:

- no call ends in a raw error;
- a call that says no writes nothing;
- a call changes no row that its input and its
  answer do not lead to;
- a call that names a row does not change another
  one;
- other people's rows change no answer and no
  write.

Your own rules go in `always` (what must hold of
the rows) and `judge` (a model of the app).
A rule in `always` that does not hold before
any call is told too, with no call under it.

The end of the output says what no rule could
see:

- `changed nothing:` these operations. A read
  belongs there; a write does not.
- `no row in any state:` these tables.

### Faster, with lanes

`--lanes 4` shares the walk out over four processes.
The findings are the same for any number.

```bash
bunx --no-install tinker walk --lanes 4
```

- Your file runs once in each process, with its own
  `lane`: 0, 1, 2, 3.
- Open another database for each lane. Drop the one
  of the last run first.
- Give each lane the same people and the same first
  rows. A time may differ. When something else
  does, the walk stops and says what.
- Take as many lanes as the machine has cores.

### Two calls at once

`--at-once` also runs each two calls at the same
time. The first call stops after each of its
statements, and the second one runs there. The end
must be the end of one of the two orders.

```bash
bunx --no-install tinker walk --at-once --lanes 4
```

```ts
export default async function open({ lane }: Walk.Lane) {
  const url = await newDatabase(`walk_${lane}`);
  const world = await pgWorld(query, { url });
  // Connect the app to world.gate.url, then:
  return { world, … };
}
```

- Each lane also takes a part of the pairs.
- It works on Postgres only.
- The app needs no change. Its connections go
  through a gate that reads the Postgres wire. The
  gate has no TLS.
- `atOnce` in what your file gives back sets how
  they run. `logs` names tables that only keep a
  history. `limit` is the most ms two calls may
  take together (10,000). Then they count as
  stuck. `only` picks the pairs.
- Postgres waits one second before it ends a
  deadlock. `deadlock_timeout = '20ms'` on the
  test database makes the run faster.
- It is a large sample, not a proof.

### In a test file

The function `walk` takes the same options, for a
test that needs more than the command:

```ts
const found = await walk({ world, … });
expect(found.broken).toEqual([]);
expect(await found.atOnce()).toEqual([]);
```

- `broken`: each broken rule, with the shortest
  way to it.
- `never`: operations that changed nothing.
- `empty`: tables with no row in any state.
- `states`, `calls`: how much it did.
- `atOnce`: two calls at once. `lane: [0, 4]`
  takes the first of four parts.

The skill `walk` says how to read each finding.

## Upgrade

`tinker upgrade` moves the app to npm's latest
Tinker in one command (ADR 0192).

```bash
tinker upgrade
```

1. It refuses a git tree with changes under the
   root: exit `2`, and it names them.
2. It reads npm's latest `@tinkered/cli` now.
   On that version already, it prints
   `up to date`. A failed read is exit `2`,
   and it says why: no connection, an HTTP
   status, no answer in 10 s, or no version in
   the answer.
3. It writes that version into each
   `@tinkered/*` key of `dependencies` and
   `devDependencies`. It keeps the range
   prefix: `^`, `~`, or none. A key that pins
   no plain version stays as it is: `latest`,
   `>=0.36.0`, `workspace:*`. A
   `package.json` that is no JSON is exit `2`.
4. It runs the install of the package manager
   the lockfile names: `bun.lock` or
   `bun.lockb` (bun), `pnpm-lock.yaml`,
   `yarn.lock`, `package-lock.json` (npm).
   No lockfile at the root, or two: exit `2`.
   The line names the root and the files. In a
   workspace the lockfile is higher up: move
   the versions by hand, then run `--from`.
5. It reads the version of the
   `@tinkered/cli` the install put in
   `node_modules`. Not the new one: exit `2`,
   and it names each key that pins no version.
6. It starts the new CLI as
   `tinker upgrade --from <this version>`, and
   passes on its output and exit code.

```text
tinker upgrade: 0.37.0 to 0.38.0 (3 packages)
ran: bun install
codemod 0.38.0 <name>: 2 files
Next: run `tinker check --write`, then read the diff.
```

### The notice

`check`, `graph` and `pins` say when npm has a
newer CLI. Two lines go above the last block of
the output, so the last line still says how the
command ended:

```text
tinker 0.38.0 is out; this is 0.37.0.
Run: tinker upgrade (notes: <release url>)
```

- The notes link is the GitHub release of that
  version.
- It reads the cache
  `$XDG_CACHE_HOME/tinker/latest.json`, else
  `~/.cache/tinker/latest.json`.
- A cache older than a day, or none, starts a
  fetch of npm's latest version on its own
  thread. The command never waits for it. A
  fetch done before the command ends writes the
  cache; else it is dropped.
- It shows when the output is no terminal too:
  an agent reads it.
- `CI` or `NO_UPDATE_NOTIFIER` turns it off.
- `--json` output has no notice, so it stays
  JSON.
- A help text or a wrong call has no notice,
  and starts no fetch (ADR 0194).
- A cache that names this version, or an older
  one, prints no notice.
- A bad cache prints no notice, and starts a
  fetch.
- A failed fetch writes no cache and prints
  nothing.

### `--from`

`tinker upgrade --from <version>` moves the
app's code to this CLI's version. `tinker
upgrade` runs it after the install. Run it
yourself after you move the `@tinkered/*`
versions by hand.

```bash
bun update --latest '@tinkered/*'
tinker upgrade --from 0.36.12
```

- It runs each codemod past `<version>`, up
  to this CLI's own version, in version order.
  A codemod is code that rewrites the app's
  code for one version's API change.
- `--from` this CLI's own version runs no
  codemod. Nor does a codemod newer than this
  CLI run.
- `--from` with no version, such as
  `--from latest`, is exit `2`.
- It reads only the TypeScript files of the
  app's `tsconfig.json`. No `tsconfig.json` at
  the root is exit `2`. It edits the text in
  place, and never prints a file anew.
- It refuses a git tree with changes under the
  root: exit `2`, and it names them. So the
  diff is only the upgrade. Changes to
  `package.json` and the lockfiles do not
  count: the version move made them.
- It never commits.
- A second run changes nothing.

It prints one line per codemod, then the next
step:

```text
codemod 0.37.0 event-target: 2 files
Next: run `tinker check --write`, then read the diff.
```

The codemods:

- **`0.37.0 event-target`** (ADR 0187):
  `event.op` and `event.cell` become
  `event.target`. `event.is(x)` becomes
  `isEventFor(event, x)`, and the file
  imports `isEventFor` from `@tinkered/core`.
  It changes only a value the checker types as
  a run or write event. A plain object with an
  `op` stays.
- It cannot rewrite a destructure, such as
  `const { op } = event`. It prints the place
  and changes nothing there:
  `src/tap.ts:31 event-target: rewrite by hand`.

## Stages from outside

A package can add its own stage to the check
(ADR 0179). List its command in `tinker.json`:

```json
{ "stages": ["easel-world"] }
```

- A name is a command in `node_modules/.bin`.
  No path, no flag, no shell line.
- The check starts each one once its own stages
  are clean, in the order of the list.
- A clean stage has its name on the `ran:` line.
- The first stage with a finding fails the check:

```text
tinker.graph:7 world/step `queue.extend` moves
to `lost`
  Right: name a state of the table in `to`.
  more: tinker skill load @easel/world#world

tinker check: easel-world failed.
Next: fix each finding, then run `tinker check`
again.
```

### Write a stage

A stage is a command of your package. Name it in
the `bin` field of your `package.json`.

- **In:** the app's folder is the working folder.
  There is no argument and no input. Read
  `tinker.graph`: the check has just proven that
  it is the code's graph. Your facts are its
  mark lines.
- **Out, clean:** exit 0. The check drops what
  you printed.
- **Out, findings:** exit 1, and one line per
  finding: `<path>:<line> <rule id> <what>`.
  The rule id is `<name>/<id>`, never `tinker/`.
- **The fix:** ship a skill. A section with
  `[<rule id>]` in its heading gives the `Right:`
  part that the check prints.
- A stage that fails and prints no finding stops
  the check, with exit 2 and all it said.

```js
#!/usr/bin/env node
import { readFileSync } from "node:fs";

const lines = readFileSync("tinker.graph", "utf8")
  .split("\n");
const lost = lines.flatMap((line, at) =>
  /^mark \S+ @easel\/world#move .*to\{lost\}/
    .test(line)
    ? [`tinker.graph:${at + 1} world/step lost`]
    : [],
);
console.log(lost.join("\n"));
process.exit(lost.length ? 1 : 0);
```

## Where the fix comes from

A skill has a section per mistake. Its heading
holds the rule id:

```md
### HIGH: a cast [tinker/cast]

Right: narrow or parse. Do not cast:
```

The check prints the `Right:` part of that
section. It reads the skills the app has
installed, through Intent. So the fix has the
version of the code you have.

A lint rule with no section prints the lint's own
`help:` line. A rule of a stage from outside has
its id in the same place, such as `[world/step]`.

## The gates

The package exports one base config. The app
extends it, and says where it applies:

```json
{ "extends": "@tinkered/cli/tsconfig.json" }
```

```ts
import { gates } from "@tinkered/cli/config";

lint: {
  overrides: [{ files: ["src/**"], rules: gates }],
},
```

- **The kind gate, `tinker/kind`.** A `switch` on
  a call's answer has a case for each kind, and
  no `default`. `noImplicitReturns` makes `tsc`
  fail on a kind with no case; the lint rule names
  the kind.
- **The cast gate, `tinker/cast`.** No `as` but
  `as const`. No `!`. No `any`.

## Skills

```bash
tinker skill list
tinker skill load @tinkered/react#react
```

`list` names each skill the app has, with when
to load it. `load` prints the skill's text.
Intent finds them (ADR 0143).

## A unit made from a spread

The graph stage also finds each operation,
resource or capsule made from a spread of
another unit (#91). The copy is a second unit
with the first one's code, and no graph line
says so:

```text
src/ops/sink.server.ts:379 tinker/unit-spread
`operation` made from a spread of
`telemetryRoute`
```

- A spread of the unit, or of one of its fields,
  such as `...route.depends`, counts. A name is
  followed through `const`s and imports.
- One finding for each unit made, at its line.
- Its fix is the slots skill's "Strategy and
  Decorator".
- A test file is not read.

## Tinker's rules

- `tinker/plain` — a named function in `src/`,
  `cmds/` or `tinker/` is an operation.
  A function that passes is not called by name,
  unless it is a closure. A flow function
  passes: see below.
- `tinker/one-wire` — a page file calls no
  `fetch`, `WebSocket`, `EventSource`,
  `XMLHttpRequest` or `sendBeacon`.
  The rpc client is the one wire.
- `tinker/react-state` — a page file calls no
  `useState`, `useReducer`, `useEffect` or
  `useLayoutEffect`.
  State lives in a Core cell.
- `tinker/gap` — a gap marker sits on an open
  row: see below.
- `tinker/barrel` — a file in `src/` or `cmds/`
  exports only what it declares. A re-export is
  a finding: `export … from "…"`, of values or
  types, or `export { name }` of an imported
  name (ADR 0160).
- `tinker/link` — a page has no plain `<a>` to
  a path in the app: `/issues`, `./next`. A
  click loads the whole page, so the app state
  is lost. Use the router's `Link`.
  A server path, such as `/auth/login`: add `rel="external"`.
  A link to another site or to a file, `#top`,
  a download, a new tab, or what the rule
  cannot read passes.
- `tinker/module` — a unit body loads a module
  only from a lazy module in `depends`. A lazy
  module of an outside module takes names, and
  returns them (ADR 0198):

  ```ts
  factory: async () => {
    const { eq, sql } =
      await import("drizzle-orm");
    return { eq, sql };
  },
  ```

  A finding is one of:
  - a factory that imports an outside module in
    any other shape, such as
    `() => import("drizzle-orm")`;
  - `import()`, `require` or `createRequire`
    anywhere else in a unit body;
  - a second lazy module for one path.

  Own is a relative path, `~/`, `@/` and
  `@tinkered/core`; every other path is outside.
  An own file stays `() => import("./schemas")`.
  A library the app uses whole gets a gap row.

A page file is a file in `src/` with no `.server`
in its name.

## A call by name

A function passes `tinker/plain` when something
else calls it: Core, a library, React. So app
code does not call it by name (ADR 0149).

```ts
const add = useCallback(
  (a: number, b: number) => a + b,
  [],
);
add(1, 2);
```

```text
src/page.tsx:1 tinker/plain a helper, called
by name at src/page.tsx:5
```

App code may call by name:

- an operation, through the scope;
- a closure: a function inside a passing
  function that uses state of a function
  around it (ADR 0205);
- an entry in `tinker.json`.

State is, of a function around it:

- a parameter: a dep, `ctx`, the input;
- a local that is not a `const`: a `let`, a
  `var`, a loop's variable, a `catch` name;
  a `let` or `var` that nothing assigns again
  is read as a `const` of its value;
- a `const` of a value made when the code
  runs: a list, an object, a `new`, a call,
  an `await`;
- a `const` or a function made from those;
- the `this` of a function around it: an
  arrow's `this`, from a method or a
  `function` around the arrow. A method's own
  `this` is not state.

A `const` of a constant is no state: `2`,
`60 * 1000`, a template or a regex of
literals, another name for a top-level name.

A read counts when the body uses the value.
A name alone as a statement does not count.
Nor does a name under `void`, in a type, as a
key, or in a default parameter.

```ts
run: ({ items }, { input }) => {
  const live = () =>
    items.get().filter((one) => one.id === input);
  return live().length + live().length;
},
```

`live` reads a dep and the input, so it is a
closure. It passes, called by name.

```ts
factory: () => {
  let n = 0;
  const bump = () => ++n;
  return { bump, twice: () => [bump(), bump()] };
},
```

`bump` reads `n`, so it is a closure. It passes.

A function handed to a call is read the same
way. Called by name, it must hold state too:

```ts
const K = 2;
const twice = (n: number) => n * K;
[1].map(twice);
return twice(3);
```

`twice` reads only a constant, so it is "a
helper, called by name".

`Object.freeze(v)` is `v`, as parens are
(ADR 0186). So a function frozen in a `run` is
named, and a call of it is a call by name:

```ts
const f = Object.freeze((x: number) => x + 1);
return f(2);
```

The check reads syntax only. It does not see a
function that comes through `depends`, or one a
library hands back. Nor does it see a value
that is read and then not used. Review looks
at those.

## Flow files: the Workflow SDK

The [Workflow SDK](https://workflow-sdk.dev) finds
a workflow and a step by a directive. So they
cannot be operations (ADR 0148).

A flow file is a file whose name ends in
`.flow.ts` or `.flow.server.ts`. In it, a
function passes `tinker/plain` when its body
starts with `"use workflow"` or `"use step"`:

```ts
export async function nameFlow() {
  "use workflow";
  return await suggest();
}

async function suggest() {
  "use step";
  return callOperation("naming.suggest");
}
```

- The directive is first in the body. Only other
  directives, such as `"use strict"`, may come
  before it.
- In any other file, the same function fails.
- A helper in a flow file still fails.
- Only a flow function calls a flow function by
  name. A call from other code is a finding.
  `start(nameFlow, [...])` is no call by name.
- Name it `.flow.server.ts` to keep it out of the
  page rules.

## The app's own exceptions

`tinker.json`, at the app root.
Each exception carries its reason as text.

```json
{
  "plain": {
    "entries": {
      "tinker/base/main-host.ts": {
        "runMain": "Owns the exit code."
      }
    }
  },
  "page": {
    "files": ["src/frontend/**"],
    "skip": {
      "src/bench/**": "Other libraries."
    }
  }
}
```

- `gaps`: the path of a gaps doc. A finding
  is allowed when the line above it is
  `// tinker-gap: G3` and row `G3` is open.
  See below.
- `plain.entries`: functions that stay plain, by
  file and name. An entry runs before a scope
  exists, so it cannot be an operation.
- `page.files`: where the page's files are.
  Default: `src/**`.
- `page.skip`: globs to leave out of the page.
- `graph.rules`: see Graph rules above.
- `graph.pure`: the packages whose calls only
  make a value, each with a reason:
  `{ "postal-mime": "It reads mail text." }`.
  `tinker build` keeps an answer that ran a
  package only when it is named here.
- `graph.states`: `false` leaves the state lines
  and the lock lines out of `tinker.graph`, and
  saves their time. Default `true`. See State
  lines above.
- `build`: see Build and dev above.
- `budgets`: see The start budget above.
- `limits`: see The limits above.
- `types`: the tool that reads types, `"tsc"`
  (default) or `"tsrs"`. `tsrs` runs the types
  stage, lint (`tsrs-lint`) and the graph
  (`tsrs/sync`), all from the app's own
  `tsrs` package. The findings stay the same
  (ADR 0190).
- `walk`: the file that opens the app for
  `tinker walk`. See The walk above.
- `runExternalCode`: `true` lets the check run
  the content mappers `tsconfig.json` lists,
  such as Reylo's for `.sql` files. The types
  stage passes `--runExternalCode`, and the
  graph reads the mapped types. Default
  `false` (ADR 0216).

## Gaps: a finding you cannot fix yet

A gap is a finding that waits on a Tinker
change. Mark it, and give it a row in the
gaps doc.

```ts
// tinker-gap: G3
const answer = await fetch("/api/auth");
```

```md
## G3: the auth library's own HTTP

- Status: open
- Lines: 5
```

- The marker is on the line directly above.
- The row must be open.
- A row allows at most `Lines` marked lines,
  so the count can only go down.
- A marker with no finding below it breaks
  `tinker/gap`.

Each run prints the counts:
`gaps: G1 3/3, G3 5/5`.

## The page guard

A page build can take server code by accident,
through an import or a re-export. `pageGuard()`
stops it (ADR 0160).

```ts
import { pageGuard } from "@tinkered/cli/vite";

export default defineConfig({
  plugins: [pageGuard()],
});
```

`tinker()` has it (see Build and dev). It runs
only where the page is built. It refuses an
import of:

- a file with a `.server.` part in its name;
- a `node:` or `bun:` name;
- `@tinkered/entry`, or one of its entries;
- `@tinkered/bun`, but not `@tinkered/bun/client`.

The build error names the import and its file:

```text
page imports server code "./db.server"
from src/todo/barrel.ts
```

An `import type` is gone before the build reads
imports. So a page may take types from a server
file.

## Lint rules

`@tinkered/cli/lint` is an Oxlint plugin.

```ts
jsPlugins: [
  {
    name: "tinker",
    specifier: "@tinkered/cli/lint",
  },
],
rules: {
  "tinker/blank-lines": "error",
  "tinker/body-steps": "error",
  "tinker/cell-write": "warn",
},
```

- `tinker/cell-write` — warns on a write to a cell
  that another capsule owns (ADR 0123).
- `tinker/blank-lines`, `tinker/body-steps` — a
  body reads as steps (ADR 0111).

## From code

```ts
import { check } from "@tinkered/cli";

const report = check(process.cwd());
```

`check` runs Tinker's rules only.
`report.findings` holds each finding:
`path`, `line`, `rule`, `what`.
