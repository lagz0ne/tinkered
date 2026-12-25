import { spawnSync } from "node:child_process";
import { readFileSync, realpathSync, statSync } from "node:fs";
import { join, relative } from "node:path";

import { cachePath, writeCache } from "./cache";
import { effectsFile } from "./effects";
import { graphFile } from "./graph";
import { hashOf } from "./hash";
import { cliVersion } from "./version";

export declare namespace TestTrace {
  /**
   * What one test file reached: each fact as the capsule writes it (`exit<tab>op<tab>exit`,
   * `write<tab>op<tab>cell`, `call<tab>op<tab>callee`), and one sample answer's JSON by
   * `op<tab>exit`.
   */
  type File = { facts: Set<string>; samples: Map<string, string> };
  /** A green run of all the tests: its time, and what each test file reached. */
  type Run = { ms: number; files: Map<string, File> };
}

export const emptyTrace = (): TestTrace.File => ({ facts: new Set(), samples: new Map() });

/** This process's env with no `GIT_` value: a git hook sets `GIT_DIR`, to the hook's own repo. */
export const envNoGit = () =>
  Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith("GIT_")));

/** The files that the check itself writes: no test reads them. */
const written = [graphFile, effectsFile];

/**
 * The app's code and its tests as the disk has them now, in one word: each file that git tracks or
 * would track, of the whole repo, as a package beside the app is a part of it. None outside a
 * repo, and none in a CI run, where nothing is kept.
 */
export function treeOf(root: string) {
  if (process.env.CI) return undefined;
  const { status, stdout } = spawnSync(
    "git",
    ["ls-files", "-z", "--cached", "--others", "--exclude-standard", ":/"],
    { cwd: root, env: envNoGit(), encoding: "utf8", maxBuffer: 1 << 28 },
  );
  if (status !== 0) return undefined;

  const paths = [...new Set(stdout.split("\0"))].filter((path) => path && !written.includes(path));
  const stamps = paths.sort().map((path) => {
    const stat = statSync(join(root, path), { throwIfNoEntry: false });
    return `${path} ${stat?.size} ${stat?.mtimeMs}`;
  });
  return hashOf([cliVersion(), ...stamps].join("\n"));
}

/**
 * How long the tests take, in ms: the CLI has no scope, so no `ctx.clock`.
 *
 * @ambientSource
 */
export const now = () => performance.now();

const pathOf = (root: string) => cachePath(root, "pins", "tsv");

/** Keep the trace of a green run of all the tests, for the next `tinker pins` of the same code. */
export function keepTrace(root: string, tree: string | undefined, ms: number, lines: string[]) {
  const path = pathOf(root);
  if (tree && path) writeCache(path, () => [`${tree}\t${ms}`, ...lines].join("\n"));
}

/** The trace of the last green run of all the tests, when the code is still the same. */
export function keptTrace(root: string, tree: string | undefined): TestTrace.Run | undefined {
  const path = pathOf(root);
  if (!tree || !path || !statSync(path, { throwIfNoEntry: false })) return undefined;

  const [head = "", ...lines] = readFileSync(path, "utf8").split("\n");
  const [kept, ms] = head.split("\t");
  return kept === tree ? { ms: Number(ms), files: traceIn(root, lines) } : undefined;
}

/**
 * The trace's lines by test file, each path from the app's root: `<file><tab>` and the fact, or
 * `sample`, its op and exit, and its JSON, which has no tab of its own.
 */
export function traceIn(root: string, lines: readonly string[]) {
  const files = new Map<string, TestTrace.File>();
  const real = realpathSync(root);
  for (const line of lines.filter(Boolean)) {
    const [file = "", kind, op, exit, json] = line.split("\t");
    const path = relative(file.startsWith(real) ? real : root, file).replaceAll("\\", "/");
    const trace = files.get(path) ?? emptyTrace();
    files.set(path, trace);

    if (kind === "sample") trace.samples.set(`${op}\t${exit}`, json ?? "null");
    else trace.facts.add([kind, op, exit].join("\t"));
  }
  return files;
}
