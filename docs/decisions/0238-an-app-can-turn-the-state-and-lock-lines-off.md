# 0238 An app can turn the state and lock lines off

> Superseded by [ADR 0239](0239-the-state-and-lock-lines-are-gone.md)
> (2026-12-28): the lines and this setting are gone.

Decided on 2026-12-27. Duke, 15:04 UTC: "at least
if [an agent does not] see that value let them turn
that off, or prove its value".
Changes: ADR 0219 decision 6 ("there is no
setting").

## The need

The state and lock lines are facts for a reader.
Each check pays for them, also in an app where no
reader uses them.

What they cost, the graph alone, on an app of
212,000 lines, turn by turn, two runs each:

- `tsc`: 68.3 and 70.4 s with them, 42.5 and 44.4 s
  without;
- `tsrs`: 57.5 and 68.2 s with them, 32.0 and
  32.2 s without.

What they gave:

- **acountee**: eight real faults of two calls at
  once, found from these lines, all fixed
  (2026-12-24).
- **The large app, two old deadlocks**: its team had
  found and repaired both by hand. Today's graph of
  the code just before each repair has the two
  opposite lock lines, and they are gone after it.
- **But they are easy to miss.** The same graph has
  about 160 lock lines, and 41 other pairs of tables
  also go both ways. Nothing says which one matters.
- **New orders are rare.** In 164 commits of that app,
  11 made a pair of tables go both ways for the first
  time. One of the 11 is the commit that brought the
  first deadlock.
- **omarchy-mail and mission** have no such line, and
  paid for the search.

So the value is real for an app that reads them, and
zero for one that does not.

## Precedent

- **ESLint, `tsc`**: a check that costs time has an
  `off` in the project's config, in the open, where a
  review sees it.
- **Linux lockdep**: the check of lock order is a
  build option (`CONFIG_PROVE_LOCKING`), because it
  costs time at each lock.

## The decision

1. `"graph": { "states": false }` in `tinker.json`
   leaves out the state lines and the lock lines. The
   graph does not read the code for them, so their
   time is saved too.
2. The default stays on. An app that sets nothing
   gets the same `tinker.graph` as before.
3. It is one setting for both kinds: one walk of the
   code makes both, so half of it saves little.
4. All other lines, rules and findings stay the same.
5. An app where no operation runs a statement has no
   such line. The graph reads nothing for them there,
   with no setting.
6. After the setting changes, the old file has lines
   that the code no longer gives, or lacks some. That
   is a `tinker/graph` finding, as for each other
   change, and its fix is `tinker graph --write`.

## Not taken

- **Off by default.** An upgrade would then take a
  guard out of the review of each app that uses it,
  with no word.
- **On only when an operation has a transaction.** It
  would be a guess of what the app wants.
