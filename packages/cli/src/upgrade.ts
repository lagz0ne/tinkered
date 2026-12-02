import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";

import { codemods } from "./codemods";
import type { Codemod } from "./codemods";
import type { Main } from "./main";
import { withTypes } from "./typed";
import { compared, isVersion } from "./version";

/** The package managers, each by its lockfile at the root, as package-manager-detector reads them. */
const lockfiles = [
  { file: "bun.lock", tool: "bun" },
  { file: "bun.lockb", tool: "bun" },
  { file: "pnpm-lock.yaml", tool: "pnpm" },
  { file: "yarn.lock", tool: "yarn" },
  { file: "package-lock.json", tool: "npm" },
];

/**
 * The files a version move writes before `--from` runs: `bun update` by hand, or the install
 * of `tinker upgrade`. A change to one of them is no reason to refuse.
 */
const moveFiles = new Set(["package.json", ...lockfiles.map(({ file }) => file)]);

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
  return paths.filter((path) => !moveFiles.has(basename(path)));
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

  const left = byHand.map(({ path, line }) => `${path}:${line} ${name}: rewrite by hand`);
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

/** Reads npm's latest version in a Node of its own, and prints its `version` field. */
const latestScript = `
const [, url] = process.argv;
const response = await fetch(url, { signal: AbortSignal.timeout(10000) });
if (!response.ok) throw new Error(response.status + " " + response.statusText);
const { version } = await response.json();
process.stdout.write(String(version));
`;

/** npm's latest version, read now: this command waits for it. `why` is the fetch's last word. */
function latestOf({ env, registry }: Main.Self): { version: string } | { why: string } {
  const done = spawnSync("node", ["--input-type=module", "-e", latestScript, registry], {
    env,
    encoding: "utf8",
    timeout: 15_000,
  });
  const version = done.status === 0 ? done.stdout.trim() : "";
  if (isVersion(version)) return { version };
  const said = `${done.stderr ?? ""}`.trim().split("\n").at(-1);
  return { why: said || "no answer" };
}

/** The package manager the root's lockfile names, or why there is none to pick. */
function managerOf(root: string): { tool: string } | { why: string } {
  const found = lockfiles.filter(({ file }) => existsSync(join(root, file)));
  const tools = new Set(found.map(({ tool }) => tool));
  const [tool] = tools;
  if (tool && tools.size === 1) return { tool };

  const files = (found.length ? found : lockfiles).map(({ file }) => file).join(", ");
  return {
    why: found.length ? `two package managers: ${files}; keep one` : `no lockfile: ${files}`,
  };
}

/** A version a package.json key pins, with its range prefix: `^0.36.12`, `~0.36.12`, `0.36.12`. */
const pinned = /^([\^~]?)\d+\.\d+\.\d+$/;

/** The keys of a package.json that list packages. */
type Manifest = Partial<Record<"dependencies" | "devDependencies", Record<string, string>>>;

/** Write `to` into each `@tinkered/*` key of one list that pins a version, its prefix kept. */
function movedIn(listed: Record<string, string>, to: string) {
  let moved = 0;
  for (const [name, spec] of Object.entries(listed)) {
    const prefix = name.startsWith("@tinkered/") ? pinned.exec(spec)?.[1] : undefined;
    if (prefix === undefined) continue;
    listed[name] = `${prefix}${to}`;
    moved += 1;
  }
  return moved;
}

/**
 * Write `to` into each `@tinkered/*` key of `dependencies` and `devDependencies`, with its
 * range prefix kept. A key that pins no version (`workspace:*`) stays. The indent stays.
 */
function moveManifest(file: string, to: string) {
  const text = readFileSync(file, "utf8");
  const manifest = JSON.parse(text) as Manifest;
  const moved =
    movedIn(manifest.dependencies ?? {}, to) + movedIn(manifest.devDependencies ?? {}, to);

  const indent = /^[ \t]+(?=")/m.exec(text)?.[0] ?? "  ";
  writeFileSync(file, `${JSON.stringify(manifest, null, indent)}\n`);
  return moved;
}

/** The `tinker` bin of the CLI the install put in the root's `node_modules`. */
function binOf(root: string) {
  const folder = join(root, "node_modules", "@tinkered", "cli");
  const file = join(folder, "package.json");
  if (!existsSync(file)) return undefined;

  const { bin } = JSON.parse(readFileSync(file, "utf8")) as {
    bin?: string | Record<string, string>;
  };
  const path = typeof bin === "string" ? bin : bin?.tinker;
  return path ? join(folder, path) : undefined;
}

/** Install with the root's package manager, then run the new CLI's `upgrade --from <from>`. */
function installThenFrom(root: string, tool: string, from: string, env: Main.Self["env"]) {
  const install = spawnSync(tool, ["install"], { cwd: root, env, encoding: "utf8" });
  if (install.status !== 0) {
    const output = `${install.stdout ?? ""}${install.stderr ?? ""}${install.error?.message ?? ""}`;
    return { code: 2, out: "", err: `tinker upgrade: ${tool} install failed:\n${output}\n` };
  }

  const bin = binOf(root);
  if (!bin) return refused(`${tool} install left no @tinkered/cli in node_modules`);
  const args = [bin, "upgrade", ".", "--from", from];
  const next = spawnSync("node", args, { cwd: root, env, encoding: "utf8" });
  return { code: next.status ?? 2, out: next.stdout, err: next.stderr };
}

/**
 * `tinker upgrade` (ADR 0192 decision 3): move the app to npm's latest Tinker in one command.
 * It refuses a tree with changes, reads the latest version now, writes it into `package.json`,
 * installs with the package manager the lockfile names, then starts the new CLI as
 * `tinker upgrade --from <this version>`, whose output and exit code it passes on.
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
  const manifest = join(root, "package.json");
  if ("why" in manager) return refused(manager.why);
  if (!existsSync(manifest)) return refused(`no package.json at ${root}`);

  const moved = moveManifest(manifest, latest.version);
  const head = `tinker upgrade: ${self.version} to ${latest.version} (${counted(moved, "package")})\nran: ${manager.tool} install\n`;
  const next = installThenFrom(root, manager.tool, self.version, self.env);
  return { ...next, out: `${head}${next.out}` };
}
