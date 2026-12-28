# 0233 A check takes only the memory there is

Decided on 2026-12-25, from Duke's report (09:22
UTC): "The walk and build cli actually made the
build and check worse". Also from issues 149 and 150. Duke's standing rule: "if we can fix and make
it faster, do that autonomously".
Changes: ADR 0190, decision 8. Refines: ADR 0219
and ADR 0224.
Changed by: ADR 0239. Decisions 6 to 10 were for the
state and lock lines, but facts too long for one text
are still not kept.

## The need

The report is of an app of about 212,000 lines
(16 MB of code). On a machine with 4 cores and a
limit of 14.3 GB:

- With 0.49.0, `tinker check --no-tests` took
  110 s and at most 10.6 GB.
- With 0.58.1, the system stopped the lint after
  124 s: no memory was left.

There were two causes:

1. Since 0.53.0 the types, the lint and the graph
   run at the same time. Each holds the whole
   program: 8.8, 9.0 and 4.9 GB on this app. The
   largest app we had tried before has 4.6 MB of
   code, and needs 5 GB in all.
2. The reader of "who changes this object" (ADR 0219) made one link for each function with a
   name and each use of that name that the graph
   cannot tell apart. That grows with the square
   of the app: 47 million links here. The graph
   was not done after 4 minutes.

Issue 149 adds a third one: the type program
stayed in memory through all the tests, about 5 GB
for 20 minutes.

## Precedent

- **Bazel** starts actions together only while the
  memory they are said to need fits
  (`resource_set`, `--local_ram_resources`). It
  says that need by the size of the input, and
  takes two thirds of the machine's memory.
- **Edge factoring in a reachability graph:** when
  many nodes point at the same many nodes, one
  shared node between them turns n times m links
  into n plus m.
- **npm** prints a short error, and the path of a
  file with the complete log.

## Decision

1. What runs at the same time hangs on the memory.
   The check takes the first of these that fits:
   - **together:** the types, the lint and the
     graph at the same time;
   - **the graph beside:** the types, then the
     lint, and the graph beside them;
   - **alone:** the types, then the lint, then the
     graph.
2. The graph beside one other needs 1 GB, and 1 GB
   for each MB of the app's own code. All three
   need half as much again. The memory there is:
   what the machine or the container has free
   (`process.availableMemory()`). macOS counts only
   its empty pages there, so on a Mac it is two
   thirds of all the memory.
   With `"types": "tsrs"` they need half of that.
3. There is no setting for it. Each order gives the
   same report. Only the time and the memory
   differ.
4. The type program ends before the tests start.
   Nothing after the graph reads a type.
5. When the tests fail and say more than 40 lines,
   the check writes all of them to a file, and
   prints its path under the last 40. The file is
   in `node_modules/.cache/tinker/`, and the next
   red run writes it again. `--json` has the path
   as `log`.
6. All functions with one name share one list of
   the uses that the graph cannot tell apart, and
   all calls of an operation share what they send.
   The graph is the same, byte for byte.
7. The kept facts name each name once, by a number.
   Facts too long for one text are not kept.
8. `tinker build` reads the graph with no state and
   lock lines. It never used them.

9. A change goes through the names that a value came
   from in one pass (2026-12-27). Names that get
   their values from each other are one ring, and
   each ring comes before the rings it leads to
   (strong components; Tarjan 1972, Gabow 2000).
   Before, each name was read again for each new
   change that came to it.
10. The changes of an operation that the walk of a
    `run` comes to once are not compared again.

## Proof

The app of the report, `tinker check --no-tests`, on
4 cores with a limit of 14.3 GB, one after another:

- 0.49.0: 127 s, at most 10.5 GB;
- 0.58.1: stopped after 124 s, no memory left;
- now, in CI: 152 s, at most 10.4 GB;
- now, with nothing changed since the last run:
  103 s. The first run, which writes the facts,
  takes 180 s.

Its graph alone, in CI: 39 s with 0.49.0, not done
after 4 minutes with 0.58.1, now 61 s. Links: 47
million, now 0.55 million. The kept facts: 297 MB,
now 173 MB.

`tinker build` of that app: 46 s and at most 3.3 GB.
Before, its graph did not end.

With `"types": "tsrs"`, on the same app: the check
takes 65 s and at most 4.7 GB. The types take 6 s and
1.7 GB, the lint 8 s and 2.6 GB, and the graph up to
4.0 GB. The graph is the same.

- The graph of that app is the same after each of
  the changes to the reader. The graph of seven
  smaller apps is the same as with 0.58.1, byte
  for byte.
- Four apps link the same with the build's own read.
- Two smaller apps: the same report, in the same
  time (10.4 and 16.4 s; 11.1 and 17.2 s before).
- Each fix has a test that fails on 0.58.1. 5,000
  functions with one name: 33 s, now 3 s.

Again on 2026-12-27, after Duke's "we need to do
final judgement on our build". The same app has
18.8 MB of code now. Its graph alone, in CI, three
turns each, on a machine that was slower that day:

- With `tsc`: 75, 77 and 78 s with 0.60.1, now 61,
  62 and 69 s.
- With `tsrs`: 56, 60 and 63 s with 0.60.1, now 52,
  53 and 53 s.
- The most memory, with `tsrs`: 3.8 GB, now 3.3 GB.
- Steps from name to name: 6.6 million, now 0.77
  million.
- A chain of 9,000 names with a change at each: 54
  s, now 2.3 s. Its test fails on 0.60.1.
- The graph of that app and of six smaller ones is
  the same, byte for byte.
- 200,000 random graphs give the same changes as a
  plain search.

## Limits

- On a machine where the three do not fit together,
  a check takes longer than with 0.49.0. The graph
  has the state and lock lines since then. They
  still add about 20 s on this app with `tsc`: the
  graph alone, three turns each in one hour, took 44
  s with 0.49.0, 79 s with 0.60.1 and 65 s with
  0.60.2.
- What the type engine says of each name takes 9 to
  21 s of the graph on this app. The reader only
  waits then. Fewer names (89 % of them are used)
  or more files in one trip did not help.
- After an edit in a function that hundreds of
  operations reach, the graph takes about as long as
  a full read.
- The need is a line over six apps. An app with few
  lines and very hard types may need more.
- `process.availableMemory()` is what is free when
  the check starts. Another program that starts
  later is not counted.

## Not taken

- **Fewer type checkers in `tsc`** (`--checkers 1`
  needs 4.1 GB in place of 8.8). On the app of the
  report, one or two of them give an error that four
  do not. The app's own command must decide.
- **A memory limit for the lint** (`GOMEMLIMIT`): it
  took 76 s in place of 39, and as much memory.
- **One program for the types and the graph.** The
  CLI's own TypeScript finds the type errors of this
  app in 21 s beside the graph, where `tsc` needs 35
  s and 8.8 GB. But the app may have another version
  of TypeScript, so its answer may differ. This
  needs a choice of the app, and so Duke's.
