# 0179 `tinker check` starts a stage from outside, by name

Date: 2026-11-29. Status: accepted (Duke,
2026-11-29 14:37 UTC, option B).
Adds to: ADR 0156 (the CLI and `tinker.json`),
ADR 0159 (the tests are a stage),
ADR 0178 (mark lines).
Issue: #97. Page: Tinker Extension Map, v12.

## What the user said

- On a plugin or a command: "Both has seen
  precedents, we'll need to discover more".
- 14:37: picked "B: tinker.json names the
  command".

## Context

A package outside Tinker puts its own facts on
units, as markers (ADR 0177).
The graph shows them (ADR 0178).
A command of the package reads `tinker.graph`
and finds its own faults.
A command of 21 lines did this on the built CLI.

The open point was who starts that command.
An app's script can: `tinker check && easel-world`.
Then `tinker check: OK` is not the last word,
and the fix of an outside finding does not print.

## Precedent

- **protoc.** A plugin is a program found by its
  name, `protoc-gen-<name>`. Data goes in, data
  comes out. It can be in any language.
- **git and cargo.** `git-<name>` and
  `cargo-<name>` are commands found by name.
- **Tinker's tests stage.** `tinker.json` names
  the test command. The check starts it in the
  app's folder (ADR 0159).

## Decision

1. `tinker.json` has a key `stages`: a list of
   command names.

   ```json
   { "stages": ["easel-world"] }
   ```

2. A name is a command in the nearest
   `node_modules/.bin`. A package's `bin` field
   puts it there.
   - A path, a flag or a shell line is a bad
     config.
   - A name with no command stops the run, with
     exit 2.
3. The check starts these stages only once each
   of its own stages ran and is clean.
   They run in the order of the list.
   A check that is `not done` starts none.
4. In: the app's folder is the working folder.
   The stage gets no argument and no input.
   It reads the committed `tinker.graph`.
   The graph stage has just proven that this
   file is the code's graph.
5. Out: status 0 is clean, whatever the stage
   said. With any other status, each line of
   this shape is a finding:

   ```text
   <path>:<line> <rule id> <what>
   ```

   The rule id is `<name>/<id>`, such as
   `world/step`. A `tinker/` id is never a
   finding of a stage.

6. A stage that fails and gives no finding stops
   the run, with exit 2 and all it said.
   `tsc` has the same rule.
7. The first stage with a finding fails the
   check, by its name:
   `tinker check: easel-world failed.`
   No later stage runs. At most 5 findings print.
8. A clean stage has its name on the `ran:`
   line. One `tinker check: OK` covers all.
9. The fix of a finding is the `Right:` part of
   a skill section. Its heading holds the rule
   id, such as `[world/step]`. The lookup is the
   one for Tinker's rules: each skill that the
   app has installed.
10. `--write` starts the stages in the same way.
11. No gap allows a finding of a stage.

## Options considered

- **A: the app's script starts it.** No change
  in the CLI. The `OK` line comes before the
  outside stage, and its fix does not print.
- **C: a plugin in the CLI's process.** It can
  read the type checker. The plugin and the CLI
  must then use the same version of the CLI's
  inner API. Rust lints name this cost.

## Consequences

- A stage is code that the app installed and
  named. It runs with the rights of the check,
  as the test command does.
- The contract is format 3 of `tinker.graph`
  in, and finding lines out. A new format of
  the graph is a change for each stage.
- A stage that reads only `tinker.graph` points
  its findings at that file. The file has no
  path of an operation.
- A stage has no time limit.
- A facts file of a stage, and what `--write`
  means for it, are not in this decision.
