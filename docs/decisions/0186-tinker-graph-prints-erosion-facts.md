# 0186 `tinker.graph` prints erosion facts

Date: 2026-12-01. Status: accepted (Duke,
2026-12-01 06:49 UTC: "would go 2 3 4"; the
tree: 07:07, 08:02 option B, 08:06, 08:18,
08:34 "let's try and see how it goes").
Adds to: ADR 0161 (the graph file),
ADR 0149 (a call by name takes a pass away),
the `core/operation` skill.
Changed by: ADR 0243. Decision 11 moved each
check to its own operation; now a step must
earn one.

## What the user said

- "Tinker check only set to conformity goal,
  and to protect against erosion" (00:26).
- "would go 2 3 4, 1 is quite interesting and
  only work if those parameters matter for the
  plain, not the otherway around" (06:49).
- "if the body accessing to closure, then
  that'll be the loophole".
- "that function will NOT be in the span".
- "don't just count branching, we'll build the
  graph as the tree, so a branch, with a call
  will also contribute to the complexity"
  (07:07).
- B, "follow the calls" (08:02).
- "follow the actual complexity like
  sonarqube", and "observe the copied pattern"
  for troubleshooting (08:06).
- "we can learn from otel" (08:18).
- "we might not be able to detect loop
  actually ... run in the callback" (08:26).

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

- **CK's Response For a Class** (Chidamber
  and Kemerer, 1994). It counts each method a
  class can reach once, however often it is
  called. The weight counts each op once.
- **SonarSource Cognitive Complexity** (the
  spec, 2017+). A break in the flow adds 1. A
  nested one adds its depth too. A nested
  function adds depth but no point.
- **A trace (OpenTelemetry).** Each Tinker
  operation is a span. The tree through calls
  is the trace we expect at run time, with the
  same names.
- **Sentry's N+1 detector.** It fingerprints
  "the parent span, the source span, and the
  repeating spans", with values stripped from
  the names. A copy is a repeated span shape.
- **Clone detection on a syntax tree**
  (Baxter, 1998). Equal subtrees are a copy.
  A sub-clone that one bigger clone holds is
  not shown.
- **cloc.** A code line is a line that is not
  blank and not only a comment.
- **Fowler, "Extract Function".** A long body
  becomes small named parts.

Ours is simpler: facts only, no threshold, no
score that fails. The reader of the diff judges.

## Decision

1. Each operation line ends with its own tree,
   its own weight, then three facts through its
   calls:

   ```text
   order.place exits{done} faults{}
     reads{} writes{} calls{…} uses{…}
     tree{if(order.capture if(stock.reorder))
       else(cart.hold)}
     own{4} depth{3} reach{3} weight{11}
   ```

2. The tree holds only these nodes, in the order
   of the code:
   - a branch: `if`, `else`, `?:` (a
     ternary), `switch`,
     `case`, `for` (each `for` kind), `while`
     (and `do`), `catch`, and a run of the same
     `&&`, `||` or `??`;
   - a callback: a function written inside
     `run`, named by the call that takes it.
     A method prints with a dot: `.map(…)`,
     `.then(…)`, `.catch(…)`. A function
     prints its name: `setTimeout(…)`. A
     callback held in a variable is `fn(…)`.
     So `catch` with no dot is only the
     block. `Object.freeze(v)` reads as `v`,
     as in decision 10, so a frozen callback in
     a variable is `fn(…)` too;
   - a call of an operation, by its label, as
     `calls{}` names it. A call the graph cannot
     follow is `?`.

   Children are in `( )`. Other code is left
   out. The tree does not say a callback loops:
   it says which call takes it. The reader
   judges.

   How the writer built it (2026-12-01):
   - An `else if` is one `else`, as Sonar
     scores it: `if(a) else(b) else(c)`.
   - The nodes of a test (of an `if`, a loop,
     a `switch` or a `?:`) stand before the
     node, at its depth. Only the body is a
     child.
   - A `case` (a `default` too) groups the
     code of one case.
   - A jump to a label (`break x`,
     `continue x`) is a node too: Sonar gives
     it a point.

3. `weight` is Cognitive Complexity, with the
   calls added. Like CK's Response For a Class,
   each op the calls reach counts once:
   - a branch adds 1, and its depth when it
     nests (`else` and a logical run add no
     depth);
   - a callback adds depth, not a point;
   - each op the calls reach, through any
     number of calls, adds the depth of its
     shallowest call, and its own tree at that
     depth. A second call of it adds nothing;
   - each op in a call cycle, this op too, adds
     1 (Sonar's recursion point). The walk does
     not go round again;
   - a call the graph cannot follow (`?`) adds
     its depth at each place;
   - `??` and `case` add nothing: Sonar leaves
     out null-coalescing, and counts a `switch`
     with all its cases as 1.

   `depth` is the deepest nesting through
   calls, with each op at the depth it is first
   reached. In the example, `order.place` has
   4 for its branches, and 4 for the depths of
   its three calls (1, 2 and 1).
   `stock.reorder` has one `if` at depth 2: 3
   more. 4 + 4 + 3 = 11.

   `own` is Sonar's Cognitive Complexity of
   the op's own tree alone: its branches as
   above, and 1 when its calls come back to it.
   A call adds nothing, and no callee tree adds.
   In the example: `own{4}`. So `own` is never
   more than `weight`. It is the number to
   hold against SonarQube's bar for one function (rule
   S3776: 15 by default in JS and TS). The
   skill names the bar; no check reads it.

   `reach` is how many other ops the calls
   reach, through any number of calls, each
   once: the ops the weight adds. An op with
   no call has `reach{0}`. In the example:
   `reach{3}`. A call the graph cannot follow
   (`?`) is not counted. `reach` counts the op
   calls in the tree, as weight does. A slot op
   in `calls{}` with no call in the tree is not
   counted.

   Changed in the review round (2026-12-01;
   Duke decides): the first build added a
   callee's tree once for each path to it. On
   Hedl, the top op weighed 44,493. One more
   `if` in a shared op moved 148 lines, by up to
   622 each. With each op once, the top op
   weighs 4,490, and the same edit moves each
   line by 4 at most. The weight is also the
   same in any order of calls: a cache by depth
   gave `k.x1` 8 and `k.x2` 6 for one cycle.

4. When the graph cannot see the body (`run` is
   a name, not a function written in place),
   it prints
   `tree{?} own{?} depth{?} reach{?} weight{?}`.
   A caller adds the call's depth to its weight,
   and no tree, and counts it once in its
   `reach`.
5. A copy is a subtree that is in two places or
   more (two ops, or twice in one op). It has
   at least 3 nodes, and one is an operation
   call (a `?` is not). A part of a bigger copy is hidden
   only when one bigger copy holds it in each
   of its places (Baxter drops a sub-clone of
   one clone). A part that two bigger copies
   share shows, with all their ops. One line
   per copy, sorted, with the ops that hold
   it:

   ```text
   copy for(if(stock.reserve))
     cart.fill order.place
   ```

   No line number, so an edit above it does
   not change the line.

6. The graph ends with one line per top-level
   folder that holds code outside `src/`,
   `cmds/` and `tinker/`, sorted by name.
   Files at the app root are the folder `.`:

   ```text
   outside . files{2} lines{41}
   outside lib files{43} lines{1834}
   ```

   The lines show when the graph has no other
   line too. An app with all its code in
   `lib/` and no op then needs a `tinker.graph`,
   and its code shows in the diff: the gap the
   context names.

7. A code file ends in `.ts`, `.tsx`, `.mts`,
   `.cts`, `.js`, `.jsx`, `.mjs` or `.cjs`, but
   not `.d.ts`. A line counts when it is not
   blank and not only a comment (cloc's "code").
8. The files are the ones git shows at the app
   root: tracked, plus new files that
   `.gitignore` does not drop
   (`git ls-files --cached --others`
   `--exclude-standard`). So a `dist/` does
   not count, and the file is the same on each
   machine. Outside git: every file under the
   root but `node_modules/` and folders whose
   name starts with `.`.
9. The graph format goes from 3 to 4. A file of
   format 3 is one finding: run
   `tinker check --write` once, read the diff,
   commit it.
10. `tinker/plain`: `Object.freeze(v)` is `v`,
    as parens are. So
    `const f = Object.freeze(() => …)` names
    `f`, and a call `f()` is a call by name
    (ADR 0149).
11. The `core/operation` skill gets an entry,
    "a long run body": move each check to its
    own operation and name it in `depends`. The
    op's own tree gets smaller. Its `weight`
    through calls does not drop: the work is
    still there, now named and traced.

## Options considered

- **Count closures in `run` (chosen).** A check
  moved into a closure still shows. Not
  counting them hides the move DeepSeek made.
- **Stop the tree at the op (not chosen).**
  Duke picked B: follow the calls.
- **Totals only, tree on demand (not chosen).**
  The diff would show a number move, not where.
- **Copies by code text, SonarQube's
  duplications (not chosen).** It finds pasted
  text. The span shape finds a repeated flow,
  even when the conditions differ, and it uses
  the names a trace uses.
- **Say "loop" for `map` and `forEach` (not
  chosen).** The graph cannot know how often a
  callback runs. It names the call that takes
  it.

Dropped by Duke (H1): a function with no dep
stays plain. Its result may read a closure, and
it has no span.

## Consequences

- Each app runs `tinker check --write` once on
  upgrade. The diff adds `tree{…}`, `own{n}`,
  `depth{n}`, `reach{n}` and `weight{n}` to
  each operation line, and the `copy` and
  `outside` lines.
- An edit that changes a branch or a call
  changes the op's line, and the `weight` of
  each op that calls it. The reviewer sees how
  far a change reaches.
- No graph rule reads `tree`, `weight`, `copy`
  or `outside`. No stage fails on a big number.
- A real trace uses the same names. A trace
  that takes a path the tree does not hold is a
  fact for troubleshooting.
