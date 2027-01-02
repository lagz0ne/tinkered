# 0247 A new copy fails from the size a copy finder uses

Decided by Duke on 2027-01-02 (07:29 UTC, "I follow
your recommenda", on the least size of a copy that
fails; and 07:01 UTC, "make sure we are doing generic
thing, not to optimized to what we have").
Changes: ADR 0246 point 3.

## The need

ADR 0246 fails on each new same line. A same line
starts at 15 nodes (ADR 0245 point 4). That number
came from two apps. It is about 20 tokens: one line.

On code that did not set the number, it marks glue:

```ts
(self, that) => self < that ? -1 : 1
```

As a fact in the graph this is harmless. As a
finding it asks for one shared function per
one-liner. That is code in too many small pieces
(ADR 0243).

Same lines on 2027-01-02, at 15 nodes, then at the
size of this ADR:

- the first app (1,100 operations): 135, then 9;
- the second app (743 operations): 96, then 19;
- `effect` (a library): 150, then 21;
- the AI SDK (a library): 32, then 7;
- `happy-dom` (a library): 341, then 70.

## Precedent

- **jscpd**, the common copy finder for JavaScript.
  Its defaults: `min-tokens` 50 and `min-lines` 5.
  Its default mode counts no new line and no empty
  symbol as a token.
- **PMD CPD.** It has no default. Its examples use
  100 tokens.
- **The rule of three** (Fowler). A small copy may
  stand twice. ADR 0245 point 7 has it.

Ours takes the defaults of jscpd as they are.

## The decision

1. A new copy (ADR 0246) is a finding only when the
   function has 50 tokens or more, and 5 lines or
   more.
2. A token is a name, a number, a text, an operator,
   or one mark. A comment is no token.
3. The lines go from the first line of the function
   to its last.
4. The size of a copy is the size of its smallest
   place. Two copies may differ in types and
   comments.
5. A new copy under the size is a fact. `--write`
   takes its line. From the third place it is the
   warning of ADR 0245 point 7.
6. The graph lists a function from 15 nodes, as
   before. That number now decides only what the
   graph lists.
7. There is no key for the size in `limits`.

## As built

- `measured` and `bigMin` in
  `packages/cli/src/graph/same.ts`.
- The counts above are from this code, on the five
  code bases.

## Limits

- The tokens are near the ones of jscpd, not equal:
  it has its own grammar.
- A template text is one token, with what it holds.
- A regular expression with a quote in it can count
  wrong on its line.

## Not taken

- **Keep 15 nodes.** It is a number from two apps.
- **100 tokens.** One app of 1,100 operations has
  one such copy. It stops almost nothing.
- **The size in nodes.** To turn 50 tokens into
  nodes needs a ratio from our own code: a tuned
  number again.
- **A key in `limits`.** No app asks for another
  size yet.
