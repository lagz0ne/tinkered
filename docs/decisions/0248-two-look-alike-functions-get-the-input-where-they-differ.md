# 0248 Two look-alike functions get the input where they differ

Decided by Duke on 2027-01-02 (08:42 UTC, "Build it
as planned", on the prover for copies; 04:57 UTC,
"let's include and move on", on formal verification
in `tinker check`).
Adds to: ADR 0245, ADR 0246.

## The need

A same line (ADR 0245) names code that is in two
places. One changed token ends it: then the two
are no copy, and the graph says nothing.

That is the risky kind of copy. Somebody copied a
function and changed one spot. Nobody can tell by
eye if the change is meant.

```ts
(link) => (isText(link) ? undefined : link.to)
(link) => (isText(link) ? link : link.to)
```

The graph can say a fact about such a pair: an
input for which the two give other answers.

## Precedent

- **Type-2 clones** (Roy and Cordy). Code that is
  the same but for names and literals.
- **CP-Miner** (Li and others). Copies that differ
  in one spot hold bugs: a name that was not
  changed after the paste.
- **Small scope** (Jackson, Alloy). Most faults
  show on a small input. Try each small input.
- **Equivalence checking** (EQMINER, ARDiff). Run
  two pieces on the same inputs, compare the
  answers.
- **tla-ts** (`tla` on npm). It runs TypeScript on
  each small input. Core's own models use it.

Ours is smaller than each: one spot, small inputs,
and only the answer "they differ".

## The decision

1. **A look-alike pair.** Two functions with the
   same code (ADR 0245 point 2) but for one mark.
   A mark is a text, a number, a key, an operator,
   or a name that is no variable of the function.
   When three functions or more differ in that
   mark, they are a family, and no pair.
2. **What is read.** tla-ts gets only the text of
   a function. So it can run one that:
   - is an arrow or a `function`, with no `async`,
     no `*` and no rest parameter;
   - always ends: it does not call itself, and has
     no `while`, `do` or `for (;;)` loop. A
     `for…of` and a list method are read;
   - reads no `this`, no module fact, no import
     and no name of its file;
   - makes no page markup;
   - reads only these names of the language:
     `Array`, `Boolean`, `Infinity`, `JSON`, `Map`,
     `Math` (not `Math.random`), `NaN`, `Number`,
     `Object`, `RegExp`, `Set`, `String`,
     `decodeURIComponent`, `encodeURIComponent`,
     `isFinite`, `isNaN`, `parseFloat`, `parseInt`,
     `undefined`.
3. **The inputs.** The parameters, then each
   variable that a function around gives. Their
   types say the small values:
   - a text: `""`, `"a"`, `"b"`, and each text
     that the two functions write;
   - a number: -1, 0, 1, 2, and each whole number
     that the two functions write;
   - `true`, `false`, `null`, `undefined`;
   - a list of one kind, of up to three items;
   - an object of up to eight fields. When the
     two functions read only fields of it, those
     fields alone.
     An input of two kinds (a text or an object)
     gives one run for each kind.
4. **Not read.** An input that is a function, that
   has any key, a text of one pattern
   (`` `id-${string}` ``), a list of a fixed
   length, a number that is not whole, more
   than three levels, more than eight runs of
   kinds, or more than 2,000 inputs in all. Two
   functions whose inputs differ are not read.
5. **The run.** One model for a pair. It calls
   both functions with each input, each with its
   own copy, and compares the answers. A throw is
   an answer.
6. **The line.** Only for a pair with an input
   where the answers differ:

   ```text
   near <place> <place> differ{<name>=<value> …}
   ```

   The places are as in a same line. A parameter
   that takes fields has `$` and its position as
   its name.

7. **No line** for a pair that is not read, and for
   one that no small input tells apart. "The same
   on small inputs" is a hint, not a fact.
8. A pair inside a pair with a line has no line.
9. A near line is a fact. It gives no finding and
   no warning. `--write` takes it.
10. `tinker.graph` is format 8.
11. A run that may keep facts (ADR 0224) keeps
    each answer, by the text of its model and the
    version of tla-ts.
12. When tla-ts fails, the command fails: exit 2.
    A graph with some lines lost would read as
    "no look-alikes".

## As built

- `packages/cli/src/graph/near.ts`: the pairs, the
  model, the line.
- `packages/cli/src/graph/near-read.ts`: what is
  read, and the small values.
- `packages/cli/prove/near.mjs`: runs the models.
  A process of its own: the API of tla-ts is async
  and the command is not. The answers go through a
  pipe of their own: tla-ts writes some errors of a
  model to the output.
- `tla` is a dependency of the CLI, pinned to one
  version: 0.0.37.

## Counts

On 2027-01-02, with this code. Pairs, then pairs
that tla-ts read, then near lines:

- the first app (1,100 operations): 63, 1, 1;
- the second app (743 operations): 48, 3, 3;
- a third app (683 operations): 27, 8, 7;
- `effect` (a library): 270, 0, 0;
- the AI SDK (a library): 16, 0, 0;
- `happy-dom` (a library): 47, 1, 1.

The rules of points 1 to 4 were set before the
third app and the libraries were read.

The time of `tinker graph` with kept answers did
not change in a way we can see (four rounds each,
three apps). With no kept answers, eight pairs add
about 2 seconds.

## Limits

- The reach is small, and we knew it: tla-ts reads
  few pairs. Most functions call other code of the
  app, or take an input with a function.
- Most lines are for another text. The input then
  says little more than the two texts do.
- A line says "they differ". It does not say which
  of the two is right, or that one is wrong.
- tla-ts is at version 0.0.x. A note of it ("calls
  no …") means it tried nothing: the model then
  counts as not read.
- tla-ts runs its own reading of JavaScript. Both
  functions run in it, so a fault of it is the
  same on both sides.
- The install of the CLI grows by about 80 MB.

## Not taken

- **"The same" from small inputs.** On a trial,
  `x.split("/")[0]` and `x.split("/").pop()` were
  the same on each tried text. Step 3 gives "the
  same" only with a proof.
- **A finding.** A look-alike may be meant.
- **A line for a pair that is not read.** It would
  be most of the lines, with nothing to act on.
- **Our own runner in place of tla-ts.** Duke
  picked tla-ts. Step 3, the proof for all inputs,
  needs it too.
- **Random inputs** (`fast-check`). An answer must
  be the same on each run: the line is in a file.
