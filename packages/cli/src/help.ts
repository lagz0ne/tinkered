/**
 * The texts of a help call and of a wrong call (ADR 0194). Each command's part is its part of
 * the one usage text the CLI printed before, split by command with its words kept.
 */
export declare namespace Help {
  /** A command `tinker` runs. */
  type Command = "build" | "check" | "dev" | "graph" | "pins" | "skill" | "upgrade" | "walk";
}

/** The usage lines of each command, in the order the first page lists them. */
const usages: Readonly<Record<Help.Command, readonly string[]>> = {
  build: ["tinker build [root]"],
  check: ["tinker check [root] [--json] [--write] [--no-tests]"],
  dev: ["tinker dev [root]"],
  graph: ["tinker graph [root] [--write]"],
  pins: ["tinker pins [root] [--since <ref>] [--json]"],
  skill: ["tinker skill list", "tinker skill load <skill>"],
  upgrade: ["tinker upgrade [root] [--from <version>]"],
  walk: ["tinker walk [root] [--at-once] [--lanes <n>]"],
};

/** Each command's part of the old usage text. `skill` had none, so its part is new. */
const parts: Readonly<Record<Help.Command, string>> = {
  build: `build makes dist/ from "build" in tinker.json: the page with Vite, then the server as one
binary with the page inside. It reads the graph, and puts in the shortcuts the graph proves: a
call in one run, and an answer kept until its tables are written. dist/linked.ts says which, and
what runs in full on each call, with the reason. "aot": true in "build" makes the server as
machine code, with Bun 1.5. It stops when the page holds server code, or when either half holds
test code.
`,
  check: `check runs the app's types (tsc, or the tsrs that "types" in tinker.json names, the kind
gate, the cast gate; "runExternalCode": true lets them run the content mappers tsconfig.json
lists), then its rules (Tinker's rules and the app's other lint), then its
graph (the code's graph must match tinker.graph, and keep each graph rule in tinker.json),
then its budget (the start code of cmds/index.html, and of each entry "budgets" in
tinker.json lists, must fit its limit), then its tests when tinker.json names their command:
each exit an operation declares must be reached by a test, and the cells each exit wrote in
the tests must match tinker.effects. With "build" in tinker.json, each answer the build would
keep must be the one a new run gives in the tests. Then it starts each command that "stages" in
tinker.json names, from node_modules/.bin: a stage from outside prints its own findings.
It warns of an operation with complexity over 15, of the same part in more than 2 operations,
and of work that more than 2 operations of one call ask for: "limits" in tinker.json sets the
three numbers. With "entries" in tinker.json, the globs of the files that start the app, it warns
of each unit that none of them reaches, and of a cell that is written and never read. A warning
never fails the check.
Only the first stage that fails prints. Each finding prints its fix.
"tinker check: OK" and exit 0 is the only sign that the work is done.
--write runs the same stages, but writes tinker.graph and tinker.effects in place of
comparing them, for the app to commit. It writes tinker.effects only when the tests pass.
--no-tests stops after the budget: it skips the tests, their exits and each stage from
outside. It exits 0 when the stages it ran are clean, but it never prints OK.
`,
  dev: `dev runs the app of "build" in tinker.json for a person to use: the server on Bun with
--hot, and the page on Vite, which sends the app's paths on to the server. Each operation runs in
full: dev puts in no shortcut. The page is at DEV_PORT (5173), the server at API_PORT (3001). It
runs until you stop it, so it is no check: \`tinker check\` is, and it starts no server.
`,
  graph: `graph prints the app's graph: one line per operation, with its exits and what its run reads,
writes and calls. The lines are facts; the reader judges them. --write writes them to
tinker.graph, for the app to commit.
`,
  pins: `pins puts one fault at a time at each fact of the graph a test reaches: an op answers another
exit, or an emptied answer, or loses a write, or a call it makes throws. It runs only the test
files that reach the fact, and prints each mutant they let live. It takes one run of all the
tests first, and none after a green tinker check of the same code. --since <ref> keeps only
the ops whose lines changed since ref. A live mutant is a fact, never a failure: either dead
API or a missing check, and the reader judges. Exit 1 only when it cannot run.
`,
  skill: `skill list prints each skill the app has, with when to load it. skill load prints the text
of one skill: <skill> is a name that list prints, such as @tinkered/react#react. A finding's
more: line names the skill to load.
`,
  upgrade: `upgrade moves the app to npm's latest Tinker: it writes that version into each @tinkered/*
key of package.json, runs the install of the package manager its lockfile names, then starts
the new CLI as upgrade --from this version. --from <version> runs each codemod past that
version, up to this CLI's own, in version order: it rewrites the app's code for the API each
version changed. Both refuse a git tree with changes under the root (package.json and the
lockfiles aside), so the diff is only the upgrade. Neither commits. Then run
\`tinker check --write\` and read the diff.

check, graph and pins print two lines above their last block when npm has a newer CLI. They
read a cache that a fetch, at most once a day, writes. CI, NO_UPDATE_NOTIFIER or --json turn
it off.
`,
  walk: `walk makes real calls on the real app, state by state, and holds each call to rules that any
app must keep. "walk" in tinker.json names the file that opens the app: its default export gets
{ lane } and gives back what \`walk\` of @tinkered/cli/walk takes. It runs on Bun and writes over
all rows of the database that file opens. --at-once also runs each two calls at the same time,
on Postgres. --lanes <n> shares the walk and those pairs out over n processes: the file runs
once in each, and must open another database for each lane, with the same people and first rows.
Exit 1 is a finding. \`tinker check\` does not run it: put it in the app's CI.
`,
};

/** A command's usage lines, under one `usage:` head. */
const usageOf = (command: Help.Command) =>
  usages[command].map((line, index) => `${index ? "       " : "usage: "}${line}`).join("\n");

/**
 * The first page (ADR 0194 decision 1): when to run which command, then every command's usage.
 * Each line says when a command helps; none says "start with" (Hono's agent log).
 */
export const firstPage = [
  "tinker: the check for an app an agent writes.",
  "",
  "After each edit:",
  "  tinker check",
  "  Fix each finding, then run it again. Only",
  '  "tinker check: OK" means the work is done.',
  "After you change an operation or a test:",
  "  tinker check --write",
  "  Then read the diff of tinker.graph and",
  "  tinker.effects, and commit them. A changed",
  "  line you did not mean is a bug.",
  "To learn an app you did not write:",
  "  tinker graph",
  "A finding names its skill:",
  "  tinker skill load <skill>",
  "",
  "Commands:",
  ...Object.values(usages).flatMap((lines) => lines.map((line) => `  ${line}`)),
  "More on one: tinker <command> --help",
  "",
].join("\n");

/** Tells a command from any other word of `argv`. */
export const isCommand = (word: string): word is Help.Command => Object.hasOwn(usages, word);

/** `tinker <command> --help` (ADR 0194 decision 3): the command's usage lines, then its part. */
export const helpOf = (command: Help.Command) => `${usageOf(command)}\n\n${parts[command]}`;

/**
 * A wrong call of a command (ADR 0194 decision 4): what is wrong, the command's usage lines,
 * then where to read more. `what` is one sentence with no stop.
 */
export const wrongCallOf = (command: Help.Command, what: string) =>
  [`tinker ${command}: ${what}.`, usageOf(command), `More: tinker ${command} --help`, ""].join(
    "\n",
  );

const noServer = [
  "To run the app, use `tinker dev`. To check a",
  "change, use `tinker check`: it runs the tests",
  "that tinker.json names, and starts no server.",
];

/**
 * The answer to a word an agent guesses from another tool (ADR 0194 decision 6). A guess is a
 * known verb, not a typo, so a fixed table answers it, where git and cargo guess by distance.
 */
const answers: Readonly<Record<string, readonly string[]>> = {
  serve: noServer,
  start: noServer,
  test: [
    "`tinker check` runs the tests that tinker.json",
    "names, after the types, the rules and the graph.",
  ],
  lint: ["`tinker check` runs the app's lint in its", "rules stage, after the types."],
  fix: ["tinker fixes nothing by itself. Each finding", "of `tinker check` prints its fix."],
  init: [
    "tinker has no setup command. A new app starts",
    "from the template lagz0ne/tinker-app; an app",
    "you have follows docs/start.md.",
  ],
  skills: ["The command is `tinker skill list`."],
};

/** The commands, on lines a phone shows whole. */
const commandLines = ["Commands: build, check, dev, graph,", "pins, skill, upgrade, walk."];

/**
 * An unknown command (ADR 0194 decision 5): the answer of the table prints only for a word of
 * it; any other word gets the command list alone.
 */
export function unknownOf(word: string) {
  const answer = Object.hasOwn(answers, word) ? answers[word] : [];
  return [
    `tinker ${word}: no such command.`,
    ...answer,
    ...commandLines,
    "More: tinker --help",
    "",
  ].join("\n");
}
