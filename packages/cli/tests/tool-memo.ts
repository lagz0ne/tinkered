import childProcess, { type SpawnSyncReturns } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { basename, dirname, join, relative, sep } from "node:path";
import workerThreads, { Worker, type WorkerOptions } from "node:worker_threads";

/**
 * Keeps the answer of a tool by the content it reads, as Bazel's action cache does (ADR 0170
 * d22): `vp lint`, `bun check`, `tsc`, `tsrs`, and the app's own test command. Only the mutation lanes load
 * it. Most of the cli's test time is in these tools, and no mutant changes them. A mutant that
 * changes the arguments, the env or a file asks something else, so the tool runs.
 */
type Options = {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  encoding?: BufferEncoding;
  maxBuffer?: number;
  shell?: boolean;
  timeout?: number;
};

type Files = Record<string, string>;

/** What a run printed, and the files it wrote or took away. */
type Answer = {
  status: number;
  stdout: string;
  stderr: string;
  written: Files;
  removed: string[];
};

/** One tool run: the app's folder, the folder the env names for its output, and its key. */
type Action = { app: string; output?: string; before: Files; path: string };

/** Lint, types and a list of files only read; with a shell, it is the test command of `tinker.json`.
 * The memo keeps text, so a run that does not ask for text is not one of these. */
const asked = ["bun check", "git ls-files", "vp lint"];

const known = (bin: string, args: readonly string[], { shell, encoding }: Options) =>
  encoding === "utf8" &&
  (shell === true ||
    ["tsc", "tsrs"].includes(basename(bin)) ||
    asked.includes(`${basename(bin)} ${args[0]}`));

/** The folder right under the temp folder that holds this path. */
export function tempOf(path: string) {
  const [name = ""] = relative(tmpdir(), path).split(sep);
  return name === ".." || name === "" ? undefined : join(tmpdir(), name);
}

/** In a git folder, the files that say what git ignores: a tool of ours reads no commit. */
const gitFiles = ["HEAD", "config", "info/exclude"];

/** A copy of its config that `vp` writes beside it for a moment, while `tsc` runs. */
const passing = /\.timestamp-[^/]*\.mjs$/;

/**
 * Where `tinker` keeps its own facts of the last run (ADR 0224). No tool reads them, and the graph
 * writes them while a tool runs: a file that is there in the list can be gone when it is read.
 */
const ownFacts = /\/node_modules\/\.cache\/tinker$/;

/** The paths under a folder. A link counts as one path: a `recursive` read would follow it. */
function pathsIn(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = join(folder, entry.name);
    if (passing.test(path) || ownFacts.test(path)) return [];
    if (!entry.isDirectory()) return [path];
    if (entry.name !== ".git") return pathsIn(path);
    return gitFiles.map((file) => join(path, file)).filter((file) => existsSync(file));
  });
}

function textOf(path: string) {
  try {
    return `link ${readlinkSync(path)}`;
  } catch {
    return `file ${readFileSync(path, "latin1")}`;
  }
}

/** Each file of these folders with its text; a link, such as `node_modules`, with its target. */
export const filesOf = (...folders: string[]): Files =>
  Object.fromEntries(
    folders
      .flatMap(pathsIn)
      .sort()
      .map((path) => [path, textOf(path)]),
  );

/** What the caller changed in the env. The rest is the same for the whole run. */
function changesOf(env: NodeJS.ProcessEnv = process.env) {
  const names = [...new Set([...Object.keys(env), ...Object.keys(process.env)])].sort();
  return names
    .filter((name) => env[name] !== process.env[name])
    .map((name) => [name, env[name] ?? null]);
}

/** The folder where `tinker` asks a test run to write its exits, effects and trace. */
function outputOf(env: NodeJS.ProcessEnv = {}) {
  const path = env.TINKER_EXITS ?? env.TINKER_TRACE;
  return path === undefined || path === process.env.TINKER_EXITS ? undefined : dirname(path);
}

/** Text with a name for each folder of this run, so another run can read it. */
function named(text: string, { app, output }: Pick<Action, "app" | "output">) {
  const own = output === undefined ? text : text.replaceAll(output, "<output>");
  return own.replaceAll(app, "<app>").replaceAll(process.cwd(), "<package>");
}

function placed(text: string, { app, output = "" }: Action) {
  return text
    .replaceAll("<output>", output)
    .replaceAll("<app>", app)
    .replaceAll("<package>", process.cwd());
}

/**
 * A file of this package as it was before Stryker put its mutants in the copy. No mutant is on in
 * a tool's run, so the tool acts on this text, and every lane can use the answer.
 */
function sourceOf(file: string) {
  const source = file.replace(/^(.*)\/\.stryker-tmp\/sandbox-[^/]+/, "$1");
  return readFileSync(existsSync(source) ? source : file, "utf8");
}

/**
 * The files of this package that a run names in its command or its app, and what those import:
 * an app's test takes the capsule from `src/test`, its lint config the gates from
 * `src/config.ts`. An installed package has its version in the lockfile.
 */
function packageFiles(text: string): Files {
  const found: Files = {};
  const visit = (path: string) => {
    const file = [path, `${path}.ts`].find((name) =>
      statSync(name, { throwIfNoEntry: false })?.isFile(),
    );
    if (file === undefined || found[file] !== undefined) return;

    found[file] = sourceOf(file);
    for (const [, next = ""] of found[file].matchAll(/from "(\.[^"]+)"/g)) {
      visit(join(dirname(file), next));
    }
  };

  for (const rest of text.split(`${process.cwd()}/`).slice(1)) {
    const [path = ""] = /^[\w@./-]*/.exec(rest) ?? [];
    if (!path.startsWith("node_modules")) visit(join(process.cwd(), path));
  }
  return found;
}

const real = childProcess.spawnSync;

/** The run as an action; undefined for a run whose input is not all in the app's folder, as is the
 * index of a repo. Lint and types read no `.tsv`, where a test run writes its ids. */
function actionOf(store: string, bin: string, args: readonly string[], options: Options) {
  const app = options.cwd === undefined ? undefined : tempOf(options.cwd);
  if (app === undefined || !known(bin, args, options)) return undefined;

  const { env, ...rest } = options;
  const output = outputOf(env);
  const before = filesOf(app);
  const ofRepo = bin === "git" && Object.keys(before).some((file) => file.includes("/.git/"));
  if (ofRepo) return undefined;

  const read = Object.entries(before).filter(([file]) => options.shell || !file.endsWith(".tsv"));
  const own = packageFiles(JSON.stringify([bin, args, read]));
  const asked = JSON.stringify([bin, args, rest, changesOf(env), read, own]);
  const key = createHash("sha256").update(named(asked, { app, output })).digest("hex");
  return { app, output, before, path: join(store, `${key}.json`) };
}

/** The kept answer, with this run's folders, and its files written again. */
function replay(action: Action): SpawnSyncReturns<string> | undefined {
  if (!existsSync(action.path)) return undefined;
  const kept: Answer = JSON.parse(placed(readFileSync(action.path, "utf8"), action));
  const { status, stdout, stderr, written, removed } = kept;

  for (const path of removed) rmSync(path);
  for (const [path, text] of Object.entries(written)) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text.slice("file ".length), "latin1");
  }
  return { pid: 0, output: [null, stdout, stderr], stdout, stderr, status, signal: null };
}

function keep(action: Action, { stdout, stderr }: SpawnSyncReturns<string>, status: number) {
  const { app, output, before, path } = action;
  const after = filesOf(app, ...(output === undefined ? [] : [output]));
  const written = Object.entries(after).filter(([file, text]) => before[file] !== text);
  if (written.some(([, text]) => text.startsWith("link "))) return;

  const removed = Object.keys(before).filter((file) => after[file] === undefined);
  const answer = { status, stdout, stderr, written: Object.fromEntries(written), removed };
  const own = `${path}.${process.pid}`;
  writeFileSync(own, named(JSON.stringify(answer), action));
  renameSync(own, path);
}

/** `spawnSync` that keeps the answers of our tools in the folder `store`, while it is on. */
export function toolMemo(store: string, isOn = () => true) {
  mkdirSync(store, { recursive: true });
  return (bin: string, ...rest: [readonly string[], Options] | [Options]) => {
    const [args, options] = rest.length === 2 ? rest : [[], rest[0]];
    const action = isOn() ? actionOf(store, bin, args, options) : undefined;
    if (action === undefined) return real(bin, args, options);

    const answer = replay(action);
    if (answer) return answer;

    const done = real(bin, args, { ...options, encoding: "utf8" });
    if (done.status !== null && !done.error) keep(action, done, done.status);
    return done;
  };
}

/** A thread has its own modules, so the tools that `tinker check` starts on one need the memo too. */
class MemoWorker extends Worker {
  constructor(script: string | URL, options?: WorkerOptions) {
    super(script, { ...options, execArgv: ["--import", import.meta.url] });
  }
}

if (process.env.TOOL_MEMO) {
  const isOn = () => process.env.TOOL_MEMO !== undefined;
  Object.assign(childProcess, { spawnSync: toolMemo(process.env.TOOL_MEMO, isOn) });
  Object.assign(workerThreads, { Worker: MemoWorker });
  syncBuiltinESMExports();
}
