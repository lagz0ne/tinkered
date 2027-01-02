# 0245 The graph lists functions with the same code

Decided by Duke on 2027-01-02 (04:57 UTC, "let's
include and move on", on the trial of that day).
Adds to: ADR 0186 (the copy lines) and ADR 0223
(the limits).
Changed by: ADR 0246 (a new copy is a finding).

## The need

An agent writes the same logic again when it does
not know that the logic is there. Each copy is one
more place to fix.

The copy lines (ADR 0186) see a shared shape only
where it calls an operation. On two apps, on
2027-01-02:

- 1,100 operations: 5 copy lines.
  135 functions are there two times or more.
- 743 operations: 1 copy line.
  96 functions are there two times or more.

A sample of 10 of them, read by hand, was all true
copies: the size of a text in two files, the form
of a number in two files, a key of two fields in
three files.

## Precedent

- **Clone types** (Roy, Cordy and Koschke, 2009).
  Type 1: the same text. Type 2: the same but for
  names and literals. Type 3: lines added or
  changed. Type 4: the same work in other code.
- **The parameterized match** (Baker, 1995). Two
  pieces match when one renaming of their names,
  the same all through, makes them one text.
- **Trees, and the biggest copy only** (Baxter,
  1998). ADR 0186 uses it for the copy lines.
- **The rule of three** (Fowler, Refactoring). Two
  copies may stand. ADR 0223 uses it.

Ours is Baker's match on Baxter's trees. It is
stricter on one point: only a function's own names
may differ. A literal, a key and an import must be
the same. So a line is a fact, with no guess in it.

## The decision

1. The graph has one `same` line for each function
   whose code is in two places or more.
2. The code of a function is one text of its nodes.
   A name is in it as the thing it stands for:
   - a variable of the function: its number;
   - a name that a function around it gives: its
     number, as an input;
   - an import: its module and its name there;
   - another name of its file: the file and the
     name;
   - a name of the language: the name.
3. Not in the text: types, what a class
   `implements`, parens, `as`, `satisfies`, `!`,
   and the function's own name.
   `let` and `const` read the same.
4. A function of less than 15 nodes has no line.
5. A copy that one bigger copy holds in each of its
   places has no line, as with the copy lines.
6. The line is `same`, a short name of the code,
   then each place as `<path>#<top declaration>`.
   It has no line number.
7. More places than `limits.copies.max` (default 2)
   is a warning, `tinker/same`. It does not fail the
   check.
8. `tinker.graph` is format 7.

```text
same PnR32M8m src/cart/key.ts#keyOf
  src/order/ops.ts#idOf
```

## As built

- `packages/cli/src/graph/same.ts`. The facts are
  kept by file (ADR 0224).
- A node goes by the name of its kind, not by its
  number. So the short name of the code stays the
  same when the engine changes its numbers.
- The 15: the first app has 83 more groups of 12
  to 14 nodes. Most are a find by one field
  (`(one) => one.id === input.id`, 12 nodes), a
  sort by one field (14) or a handler that runs
  one operation. A key of two fields has 15 or 16.
  The cost: a quoted shell word in a template has
  14, and gets no line.
- Names are read by function, not by block, as
  `closure.ts` reads them.
- Cost, 6 rounds, turn by turn, in a cloud
  container: 11.6 to 12.2 s on the first app, 10.2
  to 10.7 s on the second. It is a signal, not a
  queue verdict.

## Limits

- The same work in other code (type 4) has no line:
  `a + "/" + b` and a template are two texts.
- A relative import and an alias of one file are two
  modules. Such a pair has no line.
- Two functions that use a helper of the same name,
  each from its own file, have no line.

Each limit loses a line. None gives a wrong one.

## Not taken

- **Names and literals as holes** (type 2). Two
  functions that differ in a text may do other
  work. That needs a judge, not a shape.
- **A finding.** What a new copy does to the check
  is a question to Duke of its own.
- **A prover for this step.** Functions with one
  text are the same by how the text is made.

## Next

Two functions that look alike and are not the same
get a judge (tla-ts, trial of 2027-01-02): the
input where they differ, or a proof that they do
not. Each is a decision of its own.
