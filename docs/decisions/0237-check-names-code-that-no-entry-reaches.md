# 0237 `tinker check` names code that no entry reaches

Decided on 2026-12-25, from #168. Duke picked "A
warning in tinker check" at 15:06 UTC.
Adds to: ADR 0223.

## The need

An operation can lose its last caller and stay,
because its tests still call it. The gate of the
exits (ADR 0174) then asks for more tests of code
that no user can reach. A cell can lose its last
reader in the same way, and each write still costs.

Main of four apps, on 2026-12-25:

- Hedl: 9 of its units, in 683 operations;
- mission: 13, in 740;
- acountee and omarchy-mail: none;
- an app of 3,211 operations: 69.

## Precedent

- **Go's `deadcode`**: start at each `main`, follow
  the calls, print the functions not reached. A test
  counts only when you ask for it.
- **knip**: `entry` files in the project's config, and
  a list of exports that no file imports. It works by
  import, so two dead functions that call each other
  look alive.
- **Mark and sweep**, as in a garbage collector and
  in a bundler's tree shaking.

## The decision

1. `"entries"` in `tinker.json` lists the files that
   start the app, as globs. With none, the check says
   nothing: it does not guess.
2. From there the check follows each name to the
   `const`, the function or the class that it stands
   for, and goes on from that. What it does not reach
   is unused.
3. It names units only: an operation, a resource, a
   cell, a tag or a capsule with a label, in `src/`
   and `cmds/`. Others have a tool already, such as
   knip or the linter.
4. It is a warning, `tinker/unused`, as in ADR 0223.
   The line says who still uses the unit: nothing, a
   test or a script by its path, or other unused code.
5. A unit in the `exports` of a capsule is used when
   some code takes it from there. The list alone is no
   use, and neither is the install of the capsule.
   When a use takes the whole capsule, it takes each
   export.
6. A cell that live code writes and no live code reads
   gets a line too. A capsule with hooks reads what it
   exports, as its hooks see each write.
7. What it cannot follow counts as a use: a value that
   is given to a call at the top of a file, or a
   capsule that is passed on whole.
8. An entry that names no file stops the run.
9. The facts of each file are kept (ADR 0224).

## Not chosen

- **A command `tinker unused`**: no one sees it when
  an agent writes the code.
- **A line in `tinker.graph`**: more conflicts in a
  file that each change writes.
- **To guess the entries** from `cmds/` or from
  `package.json`: a preview page or a script would
  give false lines, and no one would know why.
- **To delete by itself**: a person may want the code
  for the next change.

## Limits

- A served address that no client calls counts as
  used: another program may call it.
- A file that is found by a pattern
  (`import.meta.glob`) or by a name made in code is
  not followed. Name it in `entries`.
- Only the files of `tsconfig.json` are read.
- A unit made by the app's own wrapper of Core has no
  line. Neither has a view or a plain function.

## Proof

Tried on five apps on 2026-12-25, with the files in
`cmds/` as entries:

- an app of 3,211 operations: 69 units;
- mission (740 operations, its preview is an entry
  too): 13;
- Hedl (683 operations): 9;
- acountee and omarchy-mail: none.

Each of the 91 was checked in a second way. The unit
got a new name at its definition only. Then `tsc`
found errors only in tests, in other unused code, or
in a file that passes the name on.

Cost on mission: a full read of the graph went from
11.2 to 12.7 seconds. A run that keeps its facts asks
again only for the files that changed.

Planted faults in the new files: the tests find 231
of 259.
