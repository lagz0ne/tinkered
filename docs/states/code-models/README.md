# Code models

A code model runs the real Core source.
Its steps are calls a person's app can make.
Its rules come from ADRs and the Core README.
The files here are text,
so no lint or type check reads them.

## Two ways to run one

- `tla` 0.0.23 (tla-ts) keeps each state it saw.
  It is complete, and slow on Core:
  a few hundred steps a second.
- `fast.ts.txt` replays each order of steps
  from the start, as VeriSoft does.
  It ran up to 400,000 steps a second here.
  It takes every order up to a depth (`dfs`),
  or long random walks (`random`).

Neither proves a rule for every length.
They say: no order we ran breaks it.

To run one, copy the folder out,
drop each `.txt`,
put the models in `models/`,
and Core's source in `src/`:

```bash
bun fast.ts ends dfs 7 25 0 1 src
bun trace.ts ends src 'begin("direct") > release()'
```

`trace.ts` replays one order
and prints what each step changed.

## The check of 2026-12-22

On main `9ceaeb0`, seven new models:

- `ends`: the order of async ends.
- `joins`: watchers that join and leave.
- `calls`: writes of calls, and closes.
- `builds`: async builds. All rules hold.
- `family`: keyed data and keyed resources.
- `remote`: keyed remote data. All rules hold.
- `stream`: one rpc stream.

They found bugs 21 to 28.
Each one has a path test that fails on main.

We planted 28 bugs, one at a time.
The models caught 27.
The last one changed nothing a step can see:
a held end that starts at once at a close.

## The trial fixes

`deep-fixes.diff.txt` holds one try for each bug.
With it the 12 path tests pass,
all seven models hold,
and Core's own tests pass.
No one reviewed it, and no bench ran.
It is 387 B over the cap with no rpc,
and 409 B over the cap with rpc.

## Bug 21: two ends of one instance at once

Rule: ADR 0026 d1, one end at a time.

1. A store and a mail resource use one pool.
   The store has two ends; one is async.
2. A run borrows mail.
3. You release the pool.
4. The run ends.
   Both ends of the store start together.

With no run in step 2, they run one by one.
Cause: `drainReleasedOwner` gives each end
the same promise to wait on.

## Bug 22: a close skips a later `onClose`

Rule: ADR 0026 d1, last first;
ADR 0063 d6 keeps it.

1. The db builds.
2. You add an `onClose`.
3. A repo builds on the db.
4. You close.
   The ends run: repo, db, `onClose`.
   They must run: repo, `onClose`, db.

A resource with no link to the db,
built in step 2, shows the same.
Cause: `completeInstance` ends the db
as soon as the repo is done.

## Bug 23: a write after the seal

Rule: the Core README,
"Closing and cell writes"; ADR 0182 d3.

1. A call with its own `signal` runs,
   or a call in a session.
2. You close the root, forced.
3. The call writes a cell in its abort listener.
   The write lands, and a root watcher hears it.

A plain call on the root gets `Disposed`.
Cause: `writeCell` reads `closed`, not `aborted`.

## Bug 24: a slot tag hides a dependency

Rule: ADR 0063 d4.

1. A store reads the db through a slot tag,
   and takes no `ctx`.
2. A repo reads the store. A run borrows the repo.
3. You release the db, and the run ends.
   The db ends before the repo's async end is done.

Cause: `mayHook` looks at direct resources only.

## Bug 25: a late watcher starts wrong

Rule: the Core README: a watcher measures
against the value at subscribe time.

1. The cell is 0, and has a watcher.
2. In a batch you write 1.
3. A second watcher joins. It reads 1.
4. You write 0.
   The second watcher hears nothing.
   It still shows 1.

A write of 2 in step 4 gives it "0 to 2".
Keyed parts and keyed resources do the same.
Cause: one `prev` serves the whole group.

## Bug 26: a stopped watcher still hears

Rule: the Core README: stopping ends it.

1. Two watchers join a namespaced controller.
2. You write. The first one stops the second.
   The second still hears that write.

Cause: `notifyNs` tells a list made before.

## Bug 27: a keyed resource keeps an old value

Rule: ADR 0207 d4: a watcher hears
the last value of the batch.

1. A view reads a filter and a page.
2. A watcher of the filter sets the page to 0.
3. In a batch you set the filter,
   and the page to 1.
   The view says "page 1". The page is 0.
   Nothing tells the reader after that.

Two writes in one watcher do the same.
Cause: the view computes on the filter's telling,
with page 1. The page's telling then sees
0 to 0, and is silent.

## Bug 28: a stopped stream ends as a fault

Rule: ADR 0169 d2: the loop ends clean.

1. A stream runs over the memory link.
2. The caller's `signal` aborts.
3. The op rejects with that reason.
   The loop throws a `failed` fault.

Over a real WebSocket the loop ends clean:
that client ends the watch itself.
So this one shows in tests, not in an app
that uses `ws`.
