# 0187 (draft, v2) A capsule names what it governs

Date: 2026-12-01. Status: draft, for Duke.
Number taken at landing (fetch main first).
Drafts before it: 0184 link kinds, 0186
erosion facts. (0185, the split, was dropped.)
Adds to: ADR 0131 (capsule), ADR 0177 (`tag`
with `on`), ADR 0175 (`tinker.effects`).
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
  Survey file: `capsule-govern/hook-survey.tsv`.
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

## Fable points done in scratch (v2)

- The governed set sits on the binding, not on
  the hooks object. No record shows another
  capsule's `governs`.
- No key is read, so no key clash and no
  wrong name.
- The guard (v2 review): a false answer
  narrows nothing; a cast `any` member does
  not widen a typed one.
- A marker in `exports` is governed.
- `GovernsNothing`: a run hook with only cells,
  or a write hook with only ops.
- `capsules` on the op span: each capsule once.
- `governance: boolean` is typed as all.
- The label index skips a taken label.

## Owed at build

- Mark `replaced` from the run's end.
- Build each op's hook list at install, not per
  run.
- The hook's label: read it once at install,
  not by a root walk on each run and write.
- A plain tag (not a marker) in `govern`: the
  run cannot tell it from a marker, and a
  marker's `on` is not checked at run time.
  Refuse a wrong one in the type.
- On a `governance: true` event, `next()`
  stays `unknown` after the guard (`input`
  narrows). A TypeScript limit of the
  intersection; fix or note it in the skill.
- Inside a generic factory, the event stays an
  open type. Write a type test for remoteData.
- Devtools: the innermost failed start is the
  cause; skip a repeated `closed`.
- Remove `event.op`, `event.cell`, `event.is`
  (decision 2), with the codemod.

## Proof (scratch, main 30fc2df2)

- Core: 1,530 tests green, types clean (v2:
  `target`, `isEventFor`, `govern` record).
- bun: 155 tests green.
- devtools: 1 test red (the repeat above).
- CLI: 46 red, the graph text; 1 file needs a
  fixture to name what it sees.
- Patch: `scratch-tree/govern-v2-on-30fc2df2.patch`.
