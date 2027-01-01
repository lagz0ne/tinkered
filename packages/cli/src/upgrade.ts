import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";

import { codemods } from "./codemods";
import type { Codemod } from "./codemods";
import type { Main } from "./main";
import { withTypes } from "./typed";
import { compared, isVersion } from "./version";

/** The package managers, each by its lockfile, as package-manager-detector reads them. */
const lockfiles = [
  { file: "bun.lock", tool: "bun" },
  { file: "bun.lockb", tool: "bun" },
  { file: "pnpm-lock.yaml", tool: "pnpm" },
  { file: "yarn.lock", tool: "yarn" },
  { file: "package-lock.json", tool: "npm" },
];

/**
 * Whether a version move writes this file before `--from` runs: `bun update` by hand, or the
 * install of `tinker upgrade`. A change to one of them is no reason to refuse.
 */
const isMoveFile = (name: string) =>
  name === "package.json" || lockfiles.some(({ file }) => file === name);

/** An exit 2 of `tinker upgrade`, with its one line. */
const refused = (why: string): Main.Result => ({
  code: 2,
  out: "",
  err: `tinker upgrade: ${why}\n`,
});

/**
 * The files git sees changed under the root, from the repo's top: staged, not staged, or not
 * tracked; the files of a version move left out. None when the root is in no repo. A `GIT_`
 * variable is dropped: a commit hook sets `GIT_INDEX_FILE`, which would read another repo.
 */
function changesUnder(root: string, env: Main.Self["env"]) {
  const kept = Object.entries(env).filter(([name]) => !name.startsWith("GIT_"));
  const args = ["status", "--porcelain", "-z", "--untracked-files=all", "--", "."];
  const done = spawnSync("git", args, {
    cwd: root,
    env: Object.fromEntries(kept),
    encoding: "utf8",
    maxBuffer: 1 << 28,
  });
  if (done.status !== 0) return [];

  const entries = done.stdout.split("\0");
  const paths: string[] = [];
  for (let at = 0; at < entries.length; at += 1) {
    const entry = entries[at] ?? "";
    if (entry) paths.push(entry.slice(3));
    if (/^[RC]|^.[RC]/.test(entry)) at += 1;
  }
  return paths.filter((path) => !isMoveFile(basename(path)));
}

/** The refusal of a tree with changes under the root, so the diff is only the upgrade. */
function dirtyTree(root: string, env: Main.Self["env"]) {
  const changed = changesUnder(root, env);
  const why = `commit or drop the changes first, so the diff is only the upgrade: ${changed.join(", ")}`;
  return changed.length ? refused(why) : undefined;
}

/** A count and its noun: `1 file`, `2 files`. */
const counted = (count: number, noun: string) => `${count} ${noun}${count === 1 ? "" : "s"}`;

/** Run one codemod and write the files it changed. Its lines: each place left, then its count. */
function ran(root: string, { version, name, run }: Codemod.Of) {
  const { texts, byHand } = withTypes(root, run);
  for (const [path, text] of texts) writeFileSync(join(root, path), text);

  const left = byHand.map(
    ({ path, line, why }) => `${path}:${line} ${name}: rewrite by hand${why ? `: ${why}` : ""}`,
  );
  const hand = byHand.length ? `, ${counted(byHand.length, "place")} to rewrite by hand` : "";
  return [...left, `codemod ${version} ${name}: ${counted(texts.size, "file")}${hand}`];
}

/**
 * `tinker upgrade --from <version>` (ADR 0192 decision 4): run each codemod past `from`, up to
 * the CLI's own version, in version order. It refuses a tree with changes under the root, so
 * the diff is only the upgrade, and never commits.
 */
export function upgradeFrom(root: string, from: string, self: Main.Self): Main.Result {
  if (!isVersion(from)) return refused(`--from ${from} is no version, as 0.36.12`);
  if (!existsSync(join(root, "tsconfig.json"))) {
    return refused(`no tsconfig.json at ${root}: a codemod reads the app's files through it`);
  }
  const refusal = dirtyTree(root, self.env);
  if (refusal) return refusal;

  const due = codemods.filter(
    ({ version }) => compared(version, from) > 0 && compared(version, self.version) <= 0,
  );
  const lines = due.length
    ? due.flatMap((codemod) => ran(root, codemod))
    : [`no codemod is past ${from}`];
  const next = "Next: run `tinker check --write`, then read the diff.";
  return { code: 0, out: [...lines, next, ""].join("\n"), err: "" };
}

/**
 * Reads npm's latest version in a Node of its own. It prints the `version` field, or one line
 * on stderr with the cause and exit 1: no connection (with its code), the HTTP status, no
 * answer in 10 s, or an answer with no version.
 */
const latestScript = `
const [, url] = process.argv;
const failed = (why) => {
  process.stderr.write(why);
  process.exitCode = 1;
};
try {
  const response = await fetch(url, { signal: AbortSignal.timeout(10000) });
  const body = response.ok ? await response.json() : undefined;
  if (!response.ok) failed("the registry answered " + response.status + " " + response.statusText);
  else if (typeof body?.version === "string") process.stdout.write(body.version);
  else failed("the registry's answer has no version");
} catch (error) {
  const code = error?.cause?.code;
  if (error?.name === "TimeoutError") failed("the registry gave no answer in 10 s");
  else if (code) failed("no connection to the registry (" + code + ")");
  else failed("fetch failed: " + String(error?.cause?.message ?? error?.message ?? error));
}
`;

/** npm's latest version, read now: this command waits for it. `why` is the script's cause. */
function latestOf({ env, registry }: Main.Self): { version: string } | { why: string } {
  const done = spawnSync("node", ["--input-type=module", "-e", latestScript, registry], {
    env,
    encoding: "utf8",
    timeout: 15_000,
  });
  const version = done.status === 0 ? done.stdout.trim() : "";
  if (isVersion(version)) return { version };
  const said = `${done.stderr ?? ""}`.trim() || done.error?.message;
  return { why: said || `the registry's latest is no version: ${version}` };
}

/**
 * The root, then each folder above it, up to the repo's top: the folder with `.git`. Only the
 * root when it is in no repo, so a lockfile of another project above it is never read.
 */
function foldersUp(root: string) {
  const folders = [root];
  for (let at = root; !existsSync(join(at, ".git")); at = dirname(at)) {
    if (dirname(at) === at) return [root];
    folders.push(dirname(at));
  }
  return folders;
}

/** A package manager, and the folder of its lockfile: its install runs there. */
type Manager = { tool: string; at: string };

/**
 * The package manager of the nearest lockfile, at the root or above it: a workspace of Bun or
 * pnpm keeps it at its top. Or why there is none to pick.
 */
function managerOf(root: string): Manager | { why: string } {
  for (const at of foldersUp(root)) {
    const found = lockfiles.filter(({ file }) => existsSync(join(at, file)));
    const tools = new Set(found.map(({ tool }) => tool));
    const [tool] = tools;
    if (tool && tools.size === 1) return { tool, at };

    const files = found.map(({ file }) => file).join(", ");
    if (tool) return { why: `two package managers at ${at}: ${files}; keep one` };
  }
  return { why: `no lockfile at ${root}: ${lockfiles.map(({ file }) => file).join(", ")}` };
}

/** A version a package.json key pins, with its range prefix: `^0.36.12`, `~0.36.12`, `0.36.12`. */
const pinned = /^([\^~]?)\d+\.\d+\.\d+$/;

/** The keys of a package.json that list packages. */
type Manifest = Partial<Record<"dependencies" | "devDependencies", Record<string, string>>>;

/**
 * What the move did to one list: `to` written into each `@tinkered/*` key that pins a
 * version, its prefix kept. `kept` names each `@tinkered/*` key that pins none, with its spec.
 */
function movedIn(listed: Record<string, string>, to: string) {
  const kept: string[] = [];
  let moved = 0;
  for (const [name, spec] of Object.entries(listed)) {
    if (!name.startsWith("@tinkered/")) continue;
    const prefix = pinned.exec(spec)?.[1];
    if (prefix === undefined) kept.push(`${name} "${spec}"`);
    else listed[name] = `${prefix}${to}`;
    if (prefix !== undefined) moved += 1;
  }
  return { moved, kept };
}

/** A `package.json` as read: its keys, and its text for the indent. */
type Read = { manifest: Manifest; text: string };

/** The root's `package.json`, read at the door: a leading byte-order mark dropped, as npm does. */
function manifestAt(root: string): Read | { why: string } {
  const file = join(root, "package.json");
  if (!existsSync(file)) return { why: `no package.json at ${root}` };

  const raw = readFileSync(file, "utf8");
  const text = raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw;
  try {
    const manifest: unknown = JSON.parse(text);
    const isObject = typeof manifest === "object" && manifest !== null && !Array.isArray(manifest);
    return isObject
      ? { manifest: manifest as Manifest, text }
      : { why: `package.json at ${root} is no object` };
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    return { why: `package.json at ${root} is no JSON` };
  }
}

/**
 * Write `to` into each `@tinkered/*` key of `dependencies` and `devDependencies`, with its
 * range prefix kept. A key that pins no version (`workspace:*`, `latest`) stays, and is
 * named in `kept`. The indent stays.
 */
function moveManifest(root: string, { manifest, text }: Read, to: string) {
  const lists = [manifest.dependencies ?? {}, manifest.devDependencies ?? {}].map((listed) =>
    movedIn(listed, to),
  );
  const indent = /^[ \t]+(?=")/m.exec(text)?.[0] ?? "  ";
  writeFileSync(join(root, "package.json"), `${JSON.stringify(manifest, null, indent)}\n`);
  return {
    moved: lists.reduce((sum, { moved }) => sum + moved, 0),
    kept: lists.flatMap(({ kept }) => kept),
  };
}

/**
 * The CLI the install put in `node_modules`, as Node finds it from the root: the first of the
 * root and the folders above it, up to the one of the install. Its version and its `tinker` bin.
 */
function installedCli(root: string, top: string) {
  const folders = foldersUp(root);
  const folder = folders
    .slice(0, folders.indexOf(top) + 1)
    .map((at) => join(at, "node_modules", "@tinkered", "cli"))
    .find((at) => existsSync(join(at, "package.json")));
  if (!folder) return undefined;

  const { version, bin } = JSON.parse(readFileSync(join(folder, "package.json"), "utf8")) as {
    version?: string;
    bin?: string | Record<string, string>;
  };
  const path = typeof bin === "string" ? bin : bin?.tinker;
  return path ? { version: String(version), bin: join(folder, path) } : undefined;
}

/** One move: the manager, the version it moves from and to, and the keys it did not move. */
type Move = Manager & { from: string; to: string; kept: string[] };

/** The refusal of an install that left the CLI on another version than `to`. */
function notMoved({ tool, to, kept }: Move, at: string) {
  const keys = kept.length ? `; these keys pin no version: ${kept.join(", ")}` : "";
  return refused(`${tool} install left @tinkered/cli at ${at}, not ${to}${keys}`);
}

/** Install where the lockfile is: none when it worked, else exit 2 with its output. */
function failedInstall({ tool, at }: Manager, env: Main.Self["env"]) {
  const install = spawnSync(tool, ["install"], { cwd: at, env, encoding: "utf8" });
  if (install.status === 0) return undefined;
  const output = `${install.stdout ?? ""}${install.stderr ?? ""}${install.error?.message ?? ""}`;
  return { code: 2, out: "", err: `tinker upgrade: ${tool} install failed:\n${output}\n` };
}

/**
 * Install with the package manager, then run the new CLI's `upgrade --from <from>` at the root.
 * An install that left the CLI on another version than `to` is exit 2: the app did not move.
 */
function installThenFrom(root: string, move: Move, env: Main.Self["env"]): Main.Result {
  const { tool, at, from, to } = move;
  const failed = failedInstall(move, env);
  if (failed) return failed;

  const cli = installedCli(root, at);
  if (!cli) return refused(`${tool} install left no @tinkered/cli in node_modules`);
  if (cli.version !== to) return notMoved(move, cli.version);
  const args = [cli.bin, "upgrade", ".", "--from", from];
  const next = spawnSync("node", args, { cwd: root, env, encoding: "utf8" });
  return { code: next.status ?? 2, out: next.stdout, err: next.stderr };
}

/**
 * `tinker upgrade` (ADR 0192 decision 3): move the app to npm's latest Tinker in one command.
 * It refuses a tree with changes, reads the latest version now, writes it into `package.json`,
 * installs with the package manager the nearest lockfile names, in its folder, then starts the new CLI as
 * `tinker upgrade --from <this version>`, whose output and exit code it passes on. A bad
 * `package.json`, or an install that left the CLI on another version, is exit 2.
 */
export function upgradeTo(root: string, self: Main.Self): Main.Result {
  const refusal = dirtyTree(root, self.env);
  if (refusal) return refusal;

  const latest = latestOf(self);
  if ("why" in latest) return refused(`cannot read the latest version: ${latest.why}`);
  if (compared(latest.version, self.version) <= 0) {
    return { code: 0, out: `tinker ${self.version} is up to date.\n`, err: "" };
  }

  const manager = managerOf(root);
  if ("why" in manager) return refused(manager.why);
  const read = manifestAt(root);
  if ("why" in read) return refused(read.why);

  const to = latest.version;
  const { moved, kept } = moveManifest(root, read, to);
  const where = manager.at === root ? "" : ` at ${manager.at}`;
  const head = `tinker upgrade: ${self.version} to ${to} (${counted(moved, "package")})\nran: ${manager.tool} install${where}\n`;
  const next = installThenFrom(root, { ...manager, from: self.version, to, kept }, self.env);
  return { ...next, out: `${head}${next.out}` };
}
