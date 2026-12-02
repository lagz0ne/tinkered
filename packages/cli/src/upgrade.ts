import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";

import { codemods } from "./codemods";
import type { Codemod } from "./codemods";
import type { Main } from "./main";
import { withTypes } from "./typed";

/**
 * The files a version move writes before `--from` runs: `bun update` by hand, or the install
 * of `tinker upgrade`. A change to one of them is no reason to refuse.
 */
const moveFiles = new Set([
  "package.json",
  "bun.lock",
  "bun.lockb",
  "pnpm-lock.yaml",
  "yarn.lock",
  "package-lock.json",
]);

/** A version as the packages write it: three numbers, `0.36.12`. */
const versionShape = /^(\d+)\.(\d+)\.(\d+)$/;

/** The three numbers of a version, or none when it has another shape. */
const partsOf = (version: string) => versionShape.exec(version)?.slice(1).map(Number);

/** Which version comes first: below 0 when `a` does, 0 when both are one version. */
function compared(a: readonly number[], b: readonly number[]) {
  const at = a.findIndex((part, index) => part !== b[index]);
  return at === -1 ? 0 : (a[at] ?? 0) - (b[at] ?? 0);
}

/** The CLI's own version: what its `package.json` says. */
export function cliVersion(): string {
  const text = readFileSync(new URL("../package.json", import.meta.url), "utf8");
  const { version } = JSON.parse(text) as { version: string };
  return version;
}

/**
 * The files git sees changed under the root, from the repo's top: staged, not staged, or not
 * tracked; the files of a version move left out. None when the root is in no repo. A `GIT_`
 * variable is dropped: a commit hook sets `GIT_INDEX_FILE`, which would read another repo.
 */
function changesUnder(root: string) {
  const env = Object.entries(process.env).filter(([name]) => !name.startsWith("GIT_"));
  const args = ["status", "--porcelain", "-z", "--untracked-files=all", "--", "."];
  const done = spawnSync("git", args, {
    cwd: root,
    env: Object.fromEntries(env),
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
 * the CLI's own version `own`, in version order. It refuses a tree with changes under the root,
 * so the diff is only the upgrade, and never commits.
 */
export function upgradeFrom(root: string, from: string, own: string): Main.Result {
  const since = partsOf(from);
  const upTo = partsOf(own) ?? [];
  if (!since) {
    return { code: 2, out: "", err: `tinker upgrade: --from ${from} is no version, as 0.36.12\n` };
  }

  const changed = changesUnder(root);
  if (changed.length) {
    const named = changed.join(", ");
    const err = `tinker upgrade: commit or drop the changes first, so the diff is only the upgrade: ${named}\n`;
    return { code: 2, out: "", err };
  }

  const due = codemods.filter(({ version }) => {
    const parts = partsOf(version) ?? [];
    return compared(parts, since) > 0 && compared(parts, upTo) <= 0;
  });
  const lines = due.length
    ? due.flatMap((codemod) => ran(root, codemod))
    : [`no codemod is past ${from}`];
  const next = "Next: run `tinker check --write`, then read the diff.";
  return { code: 0, out: [...lines, next, ""].join("\n"), err: "" };
}
