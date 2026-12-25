import { existsSync, mkdirSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { hashOf } from "./hash";

/** The nearest `node_modules`: tools keep their own files in its `.cache`. */
function modulesOf(root: string) {
  for (let dir = root; ; dir = dirname(dir)) {
    const found = join(dir, "node_modules");
    if (existsSync(found)) return found;
    if (dirname(dir) === dir) return undefined;
  }
}

/** Where a file of an app is in the cache: worktrees may share one `node_modules`. */
export function cachePath(root: string, name: string, end: string) {
  const modules = modulesOf(root);
  return modules && join(modules, ".cache", "tinker", `${name}-${hashOf(root)}.${end}`);
}

/** Whether the disk does not let the CLI write, `.cache` is a file, or the text is too long. */
const isRefused = (error: unknown) =>
  error instanceof RangeError ||
  (error instanceof Error &&
    "code" in error &&
    /^(?:EACCES|EEXIST|ENOSPC|ENOTDIR|EPERM|EROFS)$/.test(String(error.code)));

/**
 * Writes a cache file whole: another run that reads it at this moment sees the old one or the new.
 * Says whether it is there: a text that is longer than one can be, or that the disk refuses, is not.
 */
export function writeCache(path: string, textOf: () => string) {
  const next = `${path}.${process.pid}`;
  try {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(next, textOf());
    renameSync(next, path);
    return true;
  } catch (error) {
    if (!isRefused(error)) throw error;
    return false;
  }
}
