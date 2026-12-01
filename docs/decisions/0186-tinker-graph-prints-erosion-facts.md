# 0186 `tinker.graph` prints erosion facts

Date: 2026-12-01. Status: accepted (Duke,
2026-12-01 06:49 UTC: "would go 2 3 4").
Decision 2 waits on one question: does a
closure inside `run` count? Until Duke picks,
it follows option A (count it).
Adds to: ADR 0161 (the graph file),
ADR 0149 (a call by name takes a pass away),
the `core/operation` skill.

## What the user said

- "Tinker check only set to conformity goal,
  and to protect against erosion" (00:26).
- "would go 2 3 4, 1 is quite interesting and
  only work if those parameters matter for the
  plain, not the otherway around" (06:49).
- "if the body accessing to closure, then
  that'll be the loophole".
- "that function will NOT be in the span".

## Context

We ran SlopCodeBench (SCB) with a Tinker arm and
a plain TypeScript arm, same writers. SCB's
erosion score, ported 1:1 to TypeScript, says:

- Tinker code erodes more than plain code, from
  the first checkpoint.
- 84-91% of the complex weight is in `run`
  bodies.
- DeepSeek's log: "inline closures to avoid
  plain functions". The `tinker/plain` rule
  pushes checks into one long `run`.
- An app with all its logic in `lib/` gets
  `rules (0 files)` and `tinker check: OK`.
- `const f = Object.freeze((x) => …)` inside a
  `run`, called as `f(x)`, passes
  `tinker/plain`.

The graph shows none of this. A reviewer reads
the diff of `tinker.graph`. A fact there makes
the growth show in the diff.

## Precedent

- **McCabe's cyclomatic complexity**, as ESLint's
  `complexity` rule counts it (classic variant).
  We print the count. We set no limit.
- **SCB's erosion score.** It counts each
  function with its inner functions, and
  weights the complex ones by their size.
- **cloc.** A code line is a line that is not
  blank and not only a comment.
- **Fowler, "Extract Function".** A long body
  becomes small named parts.

Ours is simpler: facts only, no threshold, no
score. The reader of the diff judges.

## Decision

1. Each operation line ends with `branches{n}`:

   ```text
   migration.read exits{invalid,valid}
     faults{} reads{} writes{} calls{}
     uses{} branches{243}
   ```

2. `n` is the count of branch points in `run`,
   with each function written inside it
   (option A of the open question):
   - `if`, `?:`;
   - `&&`, `||`, `??`, and `&&=`, `||=`, `??=`;
   - `for`, `for…in`, `for…of`, `while`,
     `do…while`;
   - each `case` but `default`;
   - `catch`;
   - a default value of a parameter.

   This is ESLint's `complexity` count minus its
   start value of 1. A body with no branch
   prints `branches{0}`.

3. When the graph cannot see the body (`run` is
   a name, not a function written in place),
   it prints `branches{?}`, as other facts do.
4. The graph ends with one line per top-level
   folder that holds code outside `src/`,
   `cmds/` and `tinker/`, sorted by name.
   Files at the app root are the folder `.`:

   ```text
   outside . files{2} lines{41}
   outside lib files{43} lines{1834}
   ```

5. A code file ends in `.ts`, `.tsx`, `.mts`,
   `.cts`, `.js`, `.jsx`, `.mjs` or `.cjs`, but
   not `.d.ts`. A line counts when it is not
   blank and not only a comment (cloc's "code").
6. The files are the ones git shows at the app
   root: tracked, plus new files that
   `.gitignore` does not drop
   (`git ls-files --cached --others`
   `--exclude-standard`). So a `dist/` does
   not count, and the file is the same on each
   machine. Outside git: every file under the
   root but `node_modules/` and folders whose
   name starts with `.`.
7. The graph format goes from 3 to 4. A file of
   format 3 is one finding: run
   `tinker check --write` once, read the diff,
   commit it.
8. `tinker/plain`: `Object.freeze(v)` is `v`, as
   parens are. So
   `const f = Object.freeze(() => …)` names
   `f`, and a call `f()` is a call by name
   (ADR 0149).
9. The `core/operation` skill gets an entry,
   "a long run body": move each check to its own
   operation and name it in `depends`. The
   `branches{n}` of the line goes down.

## Options considered

The open question (decision 2):

- **A: count the closures (chosen for now).**
  A check moved into a closure still shows on
  the operation's line. SCB does the same.
- **B: count only `run`'s own code.** A closure
  hides its branches. That is the move DeepSeek
  made.

Dropped by Duke (H1): a function with no dep
stays plain. Its result may read a closure, and
it has no span.

## Consequences

- Each app runs `tinker check --write` once on
  upgrade. The diff adds `branches{n}` to each
  operation line and the `outside` lines.
- Each edit that adds or drops a branch, or a
  code line outside the three folders, changes
  `tinker.graph`. The reviewer sees it.
- No graph rule reads `branches` or `outside`.
  No stage fails on a big number.
- A `run` that calls an operation does not add
  that operation's branches. It has its own line.
