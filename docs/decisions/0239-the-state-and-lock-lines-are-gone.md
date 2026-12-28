# 0239 The state and lock lines are gone

Decided by Duke on 2026-12-28, 04:17 UTC: "we should
really reconsider the value of those added, and
should better remove it entirely. [...] if we can't
prove the value, we'd rather clean our mess up".
Supersedes: ADR 0219 (its lines) and ADR 0238 (their
switch). Changes: ADR 0224 (what the graph keeps) and
ADR 0233 decisions 6 to 10. Of its decision 7, facts
too long for one text are still not kept.

## The need

A part of the check earns its place in the largest
app that runs it, not in the app it was tried on.
There, an app of 212,000 lines:

- The lines took about half the time of the graph:
  57.5 and 68.2 s with them, 32.0 and 32.2 s without
  (`tsrs`; ADR 0238).
- Nobody read them. No script, no test and no rule of
  that app names one.
- They showed its two old deadlocks, but 41 other
  pairs of tables look the same. A reader has no way
  to know which pair matters.
- 25 of its state lines have `any`. We read each by
  hand and found no fault.

They did find eight real faults in acountee. But one
person looked for faults there, once. That is a
review, and not a part of each check.

Their code was the largest part of the graph: 17
files with 5,000 lines, and 4,300 lines of tests.

## Precedent

- **Google's Tricorder**: a new check must have less
  than 10 % results that its readers call "not
  useful". One that stays above it is turned off
  ([Software Engineering at Google, ch. 20][swe]).
- **Our own ADR 0054**: Jev's judge of doc comments was
  retired when its answers did not help.

## The decision

1. `tinker.graph` has no `state` and no `lock` line.
   The code that made them is gone.
2. `tinker.graph` is format 6. So an old file is one
   finding, with its fix, and not one for each line.
3. `graph.states` in `tinker.json` is gone too. An app
   that has it takes it out: it does nothing.
4. All other lines stay as they are: `serve`, `twice`,
   and the parts `needs{}` and `tables{}` (ADR 0218).
   `tinker build` needs them.
5. The kept facts (ADR 0224) stay for those lines.
6. 0.61.0 is the last version with the lines.

## Proof

- Eight apps and packages, and the app of 212,000
  lines: with the `state`, `lock` and format lines
  taken out, the graph of 0.61.0 and the new one are
  the same, byte for byte. Also from the kept facts.
- That app, `tsrs`, 4 cores, no other work:
  `tinker check --no-tests` takes 29.8 s. 0.60.1,
  which it runs today, takes 58.7 s.

## Not taken

- **Off by default.** The code and its tests would
  stay, for no reader that we know.
- **A warning for a new opposite lock order only**, as
  Linux lockdep gives. 11 of 164 commits of that app
  would get one, and one of the 11 mattered. It needs
  the same reading of the code, so the same time.

## What would bring them back

An app that asks for them, with a fault that its tests
did not find and a line would have shown.

[swe]: https://abseil.io/resources/swe-book/html/ch20.html
