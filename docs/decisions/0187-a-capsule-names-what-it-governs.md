# 0187 A capsule names what it governs

Date: 2026-12-01. Status: accepted (Duke,
2026-12-01, every point below).
Adds to: ADR 0131 (capsule), ADR 0177 (`tag`
with `on`), ADR 0175 (`tinker.effects`).
Changed by: 0196 (decision 6: a worker run
from a start hook is the root of its own trace).
Page: Tinker Perf Defaults, `#capsule-govern`.

## What the user said

- 05:32 UTC, five asks:
  - "capsule should do govern and exports
    (exports implicit the govern already)";
  - "capsule type to run should be explicit to
    the union of what's governs and exports";
  - "capsule will have contribution to the
    graph";
  - "a proper mechanism to report to logging
    and observation";
  - "monitoring, governing, self-awareness,
    devtool support?"
- 06:10: "Capsule must have label".
- 06:14: "If duplicated, then add in index
  automatically".
- 06:47: devtools "will require a proper
  setting key".
- 06:53: "we can add boolean key like
  governance: true and the type of the events
  will be fallback to unknown".
- 07:38: "names only, A".
- 07:43: "let's go".
- 09:01: "discrimination is way easier to
  match using object. Event should have
  target ... isEventFor(event, tinker
  primitive) then it would assert to that".
- Same: "we should not rely on name, because
  name can easily be changed".
- 09:10: "govern should also be an object,
  similar to exports".
- Same: "with isEventFor, we can sunset the
  check for param" (`event.is`).

## Context

- Today a run hook sees every op in the scope.
  Each capsule filters by hand.
- Our packages and Hedl have 10 run or write
  hooks. 8 filter by hand, by an export or a
  key. 2 see all (devtools, `tinker.exits`).
- The hook's event is one wide type. A `switch`
  cannot narrow it.
- A capsule's start and close leave no span.
  A log in start has no span.
- The graph has no line for a capsule.

## Precedent

- **Kubernetes admission webhooks.** Each
  webhook lists the kinds it sees in `rules`.
  "See all" is written out: `*`.
- **AOP pointcut.** Advice runs only where its
  pointcut matches.
- **Koa mounted middleware.** Middleware on a
  path runs only on that path.
- **Redux Toolkit listener.** A listener names
  its action. Its payload is typed by the match.
- **OTel instrumentation scope.** A library's
  spans carry its name. The name is a fact, not
  a live state.
- **Docker Compose.** A second `web` is `web-2`.

- **Redux Toolkit `isAnyOf`, `match`.** A
  guard takes the action creator itself, not a
  type string, and narrows the payload.

Ours is simpler: one record, `govern`, and the
exports are in it already. A hook matches a
unit by identity, never by a name: a name can
change, the object cannot (Duke, 09:01).

## Decision

1. **Every capsule has a label.**
   - An empty label is refused when declared:
     `EmptyLabel`.
   - Two capsules declared with one label get
     an index, in `capsules` order. The first
     keeps its label.
   - The index skips a label that is taken, so
     a capsule named `pool[2]` stays unique.
   - The index is a place, not an identity, as
     in Compose: add one in front, and the rest
     move up. Code finds a capsule by its
     binding, never by its label.
   - The same binding twice is still
     `DuplicateCapsule` (ADR 0121).

   ```ts
   const a = capsule({ label: "pool" });
   const b = capsule({ label: "pool" });
   capsules: [a(), b()]
   // "pool", "pool[2]"
   ```

2. **A run or write hook sees only what the
   capsule governs.** That is its exports and
   its `govern` record.

   ```ts
   capsule({
     label: "audit",
     exports: { send },
     govern: { charge, ledger, audited },
     hooks: { run, write },
   })
   ```

   - `govern` is a record, as `exports` is. It
     holds ops, cells (or a capsule's view of
     one) and tag markers (ADR 0177).
   - A hook never reads a key. Keys are for
     people: the record and the graph show
     them.
   - A marker in `exports` is governed too.
   - Every event has `target`: the op of a run,
     the cell of a write.
   - `isEventFor(event, unit)` is the guard.
     It compares `target` with the unit, by
     identity. For a marker, it checks that the
     op carries the marker's fact.
   - A true answer narrows the event: `input`,
     `next()` and `value` get that unit's
     types.
   - A false answer narrows nothing. Two ops
     with one shape are one type, so the false
     branch must keep both (Fable, v2).
   - An exported cell reached as `lib.tally`
     (a view) matches the cell it reads.
   - Write the hook as `run(event)`. A
     destructured event cannot narrow, as with
     `event.is` today (ADR 0142).

   ```ts
   run(event) {
     if (isEventFor(event, charge)) {
       event.input; // charge's input
     }
     if (isEventFor(event, audited)) {
       event.target.label; // a tagged op
     }
     return event.next();
   }
   ```

   - It also works on a `governance: true`
     event: then it gives the unit's own types.
   - It replaces `event.is(op)` (ADR 0142),
     which worked only for a run.
   - `target` replaces `event.op` and
     `event.cell`, as `resolve` already says
     `target`. A codemod writes it.

3. **A hook that names nothing is refused.**
   A capsule with a run or write hook and no
   export and no `govern` raises
   `GovernsNothing` when it is declared.
   - It also raises when nothing can reach a
     hook: a run hook with only cells, or a
     write hook with only ops.
   - start, close, session and resolve hooks
     need no names.

4. **`governance: true` sees all.**
   - Its run and write hooks see every op and
     every write.
   - The event is not a union. Its input is
     `unknown` until `isEventFor` narrows it.
   - Only the literal `true` counts. A
     `boolean` value is typed as all.
   - For devtools, `tinker.exits`, tracing.

   ```ts
   capsule({
     label: "devtools",
     governance: true,
     hooks: { run, write },
   })
   ```

5. **Core keeps names only.**
   `scope.capsules[n]` gains `governs`: the
   keys of `govern` (exports stay in
   `exports`). `["*"]` for `governance: true`.
   It has no live status.

   ```ts
   scope.capsules[0]
   // { label, config, tags, exports, loaded,
   //   governs: ["charge", "ledger"] }
   ```

5b. **A config slot is not governed.** An op
given in `config` (a slot, ADR 0151) is not
seen by the capsule's hooks.

- The trace says so: none of the 10 run and
  write hooks in our code and Hedl sees a
  slot's op. All see exports, or all.
- If one needs it: Core knows the slot's op
  at install, so `govern` can take it then,
  with no new option.

6. **A capsule's steps are spans.**
   - start and close open `<label>.start` and
     `<label>.close`, with the attribute
     `capsule`.
   - A run inside start is a child of its span,
     while the span is open.
   - A log inside start goes on that span.
   - An op span names the capsules whose run
     hook saw it, outer first, each once:
     `capsules: "outer,audit"`.
   - When a hook does not call `next`, the op
     span gets the event `replaced`, with the
     capsule's label.
   - A span is sent when it ends, so "started"
     and "closed" are read from span ends.
     "Starting" is not seen until then.
   - Start is an onion: when an inner start
     throws, the outer start span fails too, as
     a parent span does in OTel. The cause is
     the innermost failed start span. Devtools
     shows that one as failed.

7. **The graph has a capsule line.**

   ```text
   capsule mail.warm
     exports{held=mail.held}
     governs{} config{waitAtMost}
     hooks{start}
   ```

   It lands in graph format 4 (ADR 0186
   draft), one format change, not two.

## rpc and remoteData (they stay in Core)

Duke, 08:19: no split. So:

- rpc needs no change. Its run hook sees its
  own exports.
- remoteData needs one line in
  `core/src/remote-data.ts`: `govern: cells`.
- The graph finds `rpc(...)` and
  `remoteData(...)` in Core, as today. The
  capsule line must also show the capsules
  that `mail.api(...)` and `mail.board(...)`
  make: today it shows only
  `capsule mail exports{api,board}`.
- Both cast their `exports` (rpc.ts:739,
  remote-data.ts:1202). With a name-based
  event, rpc's cast gave a wrong union. With
  `isEventFor`, a cast gives a wide `any`
  member, not a wrong one.
- So the casts no longer block this ADR. A
  Core card still takes them out, for types.
  The same card types the four keyed methods
  remoteData reads by cast (`listen`,
  `answer`, `adopt`, `step`).

## Consequences

- Promises that change:
  - a start log now has a span (it had none);
  - with `observe` on, a capsule's start and
    close read the clock (2 reads);
  - a tap added in start sees its own start
    span.
- Core: 7 tests change for that. 96 test
  capsules get `governance: true`.
- devtools: `governance: true`. Its state list
  shows `closed` twice: it must skip a repeat.
- `tinker.exits`: `governance: true`.
- bun: `ws.server` has
  `govern: { serve, serveStream }`.
- CLI: 46 tests read old graph text. Each
  gets the capsule lines. Fixtures with a bare
  run hook name what they see.
- Apps: run `tinker check --write` once.
- Hedl: `talk.toolSessions` has
  `govern: { talkToolCall }`; `mcp` has
  `govern: { callTool }`.
- Hooks that read `event.op`, `event.cell` or
  call `event.is(op)` move to `target` and
  `isEventFor`. A codemod writes it.

## As built (core/capsule-govern)

- Decisions 1 to 6 are in Core. Decision 7,
  the graph line, is built: see "As built
  (cli/capsule-line)".
- `event.op`, `event.cell` and `event.is`
  stay until the codemod ticket.
- Each op's run hooks are found on its first
  run in a root, then kept. An op no hook
  governs runs as in a root with no run hook.
  The queue says `b is faster` than a check
  per hook on each run: 159 to 89 ms for an
  ungoverned op, 179 to 172 ms for a governed
  one (300,000 runs).
- The hook's name comes from the root's
  record, with no walk to the root.
- `replaced` is read when the run ends, so a
  hook that calls `next` late still counts.
- A plain tag in `govern` is a type error.
- On a `governance: true` event, `next()` is
  typed after `isEventFor`: the unit's own
  fields come first in the intersection.
- A generic factory's `govern: cells` still
  narrows by `isEventFor` (a type test).
- A false `event.is(op)` narrows nothing, as
  `isEventFor` does. A hook that governs one
  op keeps its false branch.
- Devtools names the innermost failed start
  as `scope.cause`. It does not keep its own
  start and close spans, so its state does
  not repeat.
- A wire tap on a slot's op (decision 5b) uses
  `governance: true` and checks the op itself:
  `examples/welcome` audit, the README's step
  5, the messaging skill's tap.
- A run started in `start` is a child of the
  start span, so a long watch begun there
  shares its trace (the site's O3 test).

## As built (cli/capsule-line)

- Decision 7 is built, in graph format 4.
- The line comes after the view lines and
  before the hook lines, sorted by name.
- `exports{}`: `key=label` for a unit the
  graph names. `key=?` for a value whose type
  has a label, but whose unit the graph cannot
  name. A key alone holds no unit (a
  component).
- `governs{?}`: `governance` is not the
  literal `true` or `false`.
- The decision did not say how to name the
  capsules rpc and remoteData make. Core labels
  them `rpc` (or the rpc's `label`) and
  `remoteData`, so two can share a label. The
  line names each by the export's path, as the
  graph names a contract member: `sea.api`.
- A remoteData makes two capsules. The line
  names its rpc `<path>.wire`:
  `sea.board.wire`.
- An rpc or a remoteData no capsule exports has
  no path, so it gets no line.
- Two capsules with one written label give two
  lines with one name. The check matches each
  by its whole line, as it does a mark or a
  copy line.
- The graph gives no `[2]` index, as Core does
  (decision 1): it cannot see the order of
  `capsules`.
- Lines with one name are sorted by the whole
  line, so `--write` gives the same file each
  run.
- A spread in the options may write any part.
  A part not written after the last spread is
  `?`: `config{?}`. On an rpc, a spread that
  may write the label gives `answer=?`.
- A cell's mode has three answers: `"keyed"`;
  plain (another mode as a string, or no mode
  and no spread); or not known. A mode not
  known gives `?` on the wire line, as the
  cell may have an `.ask` key.
- The parts of those lines are what Core's
  `rpc` and `remoteData` make. The CLI holds
  them by name, as it holds contract members. A
  CLI test checks its config keys and hooks
  against Core's own handles.

## As built (core/event-target)

- 0.37.0 removes `op` and `is` from the run
  event, and `cell` from the write event. Each
  event names its unit `target`.
- The repo's own code moved by the codemod
  `0.37.0 event-target` (ADR 0192). Each
  destructure it left moved by hand.
- The graph no longer reads `is` for `wraps{}`:
  with no member, it has no symbol to check.
  It reads `isEventFor` only.
- `Capsule.Own<X>` for a cell gives `target`
  and `value`; it gave `cell`.
