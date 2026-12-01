# Issue triage: govern the ask

An issue names a need and often a fix.
The fix is the reporter's guess.
We answer the need, with the least change.

Duke decided this on 2026-12-01.

## Precedent

- **The XY problem.** A user asks for Y, their
  guess at a fix. Their real need is X. Ask
  for X.
- **Go proposals.** A proposal says the problem
  first, then the change. The review weighs
  the cost to every other user.

Ours adds one step: check if Tinker already
does it.

## The steps

1. **Run the repro on main.** Paste what it
   printed.
2. **Name the use case.** Read the reporter's
   code, not only the issue text. If the code
   is not in the issue, ask for it.
3. **Name the limit.** Say what Tinker does
   today, with code that ran.
4. **Classify the issue.** Pick one class:
   - exists: Tinker does it now;
   - misuse: the code fights the design;
   - bug: Tinker breaks its own rule;
   - gap: a real need with no shape today.
5. **Find the least change.** Try these in
   order. Stop at the first one that meets the
   need:
   1. no change, the reporter uses what exists;
   2. a line in a skill or the docs;
   3. a change to an app, not to Tinker;
   4. a change inside Tinker, with no new name;
   5. a new name in the public API.
6. **Ask Duke, one question at a time.** Each
   option has code. Give the bytes and who
   else the change touches.
7. **Build only after Duke picks.**

## What each class gets

- exists: show the code that does it, then
  close the issue.
- misuse: show the shape the design wants. Add
  a skill line if others can make the same
  mistake.
- bug: a red test, the fix, then close. A bug
  with one obvious fix does not wait for a
  pick. Say what you fix first.
- gap: steps 5 to 7.

## Costs to weigh

- Core bytes, against the size cap.
- Each new public name: a user must learn it.
- Other users: does any app change? Check
  with `scripts/scip.sh refs` and the apps.
- Identity: an object that was `===` must stay
  so, or the issue says why not.
