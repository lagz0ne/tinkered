# 0194 A wrong call gets a short answer, and help is the first page

Date: 2026-12-09. Status: accepted (Duke:
option A at 02:50 UTC).
Builds on: ADR 0156 (the tinker CLI), ADR 0192
(the notice).

## What the user said

Duke, 2026-12-09 02:43 UTC: "let's learn from
the hono works and surely we can improve a lot
of ours". At 02:50 UTC he picked option A of
three: "The CLI change: A".

## Context

- `tinker --help`, a bare `tinker`, an unknown
  command and a wrong flag all print one text:
  45 lines, 2,859 bytes, on stderr, with exit 2.
- That text explains each command in full. An
  agent that gets one flag wrong reads all of it.
- A guessed command, such as `tinker dev` or
  `tinker test`, gets the same text. No line
  says what to run.
- The main reader is an agent (ADR 0156,
  ADR 0192).

Hono v5 (2026-12) tested the help of its CLI
with agents, and kept a log
(`honojs/cli`, `docs/agent-dx-log.md`):

- Its top help said "`hono <command> --help` has
  examples". Agents read 1.2 to 2.6 of those
  per run. A cheat sheet in the top help cut it
  to 0.4 to 1.0.
- Its top help said "Start with `hono routes`".
  10 of 12 runs ran it as a fixed step, and it
  never found a fault. A line that says when
  the command helps took it to 0 of 5.
- An agent ran `hono dev`. Now `dev`, `serve`
  and `start` answer "No server needed", with
  the command to use.

These are Hono's runs, mostly 5 per case. None
is a run on Tinker.

## Precedent

- **GNU coding standards.** `--help` prints to
  stdout and exits 0. A usage error prints a
  short message to stderr and points at
  `--help`. Exit 2 for a wrong call is the
  common shell rule.
- **git.** "git: 'foo' is not a git command.
  See 'git --help'." Then the most similar
  command.
- **cargo.** "no such command", then "Did you
  mean".
- **Hono CLI 1.0.** A part for agents at the top
  of the help, and an answer for a command that
  does not exist by design.

Where ours differs: git and cargo guess by the
distance between two words. Ours has a fixed
table of eight words, each with a written
answer. An agent's wrong guess is a known verb
of another tool, not a typo.

## Decision

1. **The first page.** `tinker --help`,
   `tinker -h` and `tinker help` print it to
   stdout, with exit 0:

   ```text
   tinker: the check for an app an agent writes.

   After each edit:
     tinker check
     Fix each finding, then run it again. Only
     "tinker check: OK" means the work is done.
   After you change an operation or a test:
     tinker check --write
     Then read the diff of tinker.graph and
     tinker.effects, and commit them. A changed
     line you did not mean is a bug.
   To learn an app you did not write:
     tinker graph
   A finding names its skill:
     tinker skill load <skill>

   Commands:
     tinker check [root] [--json] [--write] [--no-tests]
     tinker graph [root] [--write]
     tinker pins [root] [--since <ref>] [--json]
     tinker skill list
     tinker skill load <skill>
     tinker upgrade [root] [--from <version>]
   More on one: tinker <command> --help
   ```

   Each line says when to run a command. None
   says "start with".

2. **A bare `tinker`** prints the first page to
   stderr, with exit 2. It ran nothing, so it is
   a wrong call.

3. **Help of one command.**
   `tinker <command> --help` prints the usage
   lines of that command and its part of the old
   text, to stdout, with exit 0. The old text is
   split by command, with its words kept.
   `skill` had no part and gets one. The lines
   on the notice go under `upgrade`.
   `tinker <command> -h` and
   `tinker help <command>` print the same.

4. **A wrong call of a command** prints to
   stderr, with exit 2: one line that names what
   is wrong, the usage lines of that command,
   and where to read more.

   ```text
   tinker graph: no flag --json.
   usage: tinker graph [root] [--write]
   More: tinker graph --help
   ```

5. **An unknown command** prints to stderr, with
   exit 2:

   ```text
   tinker dev: no such command.
   tinker starts no server. To check a change,
   run `tinker check`: it runs the tests that
   tinker.json names.
   Commands: check, graph, pins, skill, upgrade.
   More: tinker --help
   ```

   The answer in the middle prints only for a
   word of the table.

6. **The table.** Eight words:
   - `dev`, `serve`, `start`: tinker starts no
     server. To check a change, run
     `tinker check`: it runs the tests that
     `tinker.json` names.
   - `test`: `tinker check` runs the tests that
     `tinker.json` names, after the types, the
     rules and the graph.
   - `lint`: `tinker check` runs the app's lint
     in its rules stage, after the types.
   - `fix`: tinker fixes nothing by itself. Each
     finding of `tinker check` prints its fix.
   - `init`: tinker has no setup command. A new
     app starts from the template
     `lagz0ne/tinker-app`; an app you have
     follows `docs/start.md`.
   - `skills`: the command is
     `tinker skill list`.

7. **No notice** (ADR 0192) on a help text or a
   wrong call, and no fetch for one.

8. **What stays.** The exit codes 0, 1 and 2.
   The words of `--json`. Every text of a
   finding, of `tinker check: OK`, and of a
   config or tool the command cannot use.

## Where ours is simpler

- git prints its common commands by group. Ours
  has five commands, so the first page lists
  all of them.
- Hono's CLI prints JSON first, with a list of
  things to try on a failure. Ours prints text,
  and the last line is the next step
  (ADR 0156 decision 4).

## What it costs

- An agent that wants every command's detail
  now makes one call per command.
- A tool that read the old text from a wrong
  call gets a short one. We know of no such
  tool.

## Not decided

- **Whether it helps.** No run on Tinker
  measures it. The card `eval/paired-conditions`
  can count help reads and wrong calls per run.
- **A wrong call as data.** `--json` on a wrong
  call still prints text.
- **`tinker init`.** The card `cli/init` is
  Parked.
