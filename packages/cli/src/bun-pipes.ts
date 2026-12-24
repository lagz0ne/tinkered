import * as childProcess from "node:child_process";
import type { ChildProcess, SpawnOptions } from "node:child_process";
import { closeSync, mkdtempSync, openSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { raise } from "./errors";

// TypeScript 7's sync API talks to its compiler over the fds of the child's pipes, which it reads
// from Node's `_handle`. Bun's child has none. So under Bun the child gets two named pipes
// (`mkfifo`, POSIX), and this side opens them: an open file always has an fd.

/** What the API reads from a stream of its child. */
type Pipe = {
  readonly _handle: { readonly fd: number };
  destroy(): void;
  pause(): void;
  unref(): void;
};

/** One end of a named pipe, with the calls the API makes on a stream. */
function pipeOf(fd: number): Pipe {
  let isOpen = true;
  const destroy = () => {
    if (isOpen) closeSync(fd);
    isOpen = false;
  };
  return { _handle: { fd }, destroy, pause: () => {}, unref: () => {} };
}

/**
 * Starts a command whose stdin and stdout are named pipes. The shell opens both before it
 * becomes the command, in the order this side does, so neither waits on the other.
 */
function spawnOnPipes(command: string, args: readonly string[], options: SpawnOptions) {
  const folder = mkdtempSync(join(tmpdir(), "tinker-types-"));
  const [stdin, stdout] = [join(folder, "in"), join(folder, "out")];
  try {
    childProcess.execFileSync("mkfifo", [stdin, stdout]);
    const script = 'i=$1 o=$2; shift 2; exec "$@" <"$i" >"$o"';
    const child: ChildProcess = childProcess.spawn(
      "sh",
      ["-c", script, "sh", stdin, stdout, command, ...args],
      { ...options, stdio: ["ignore", "ignore", "inherit"] },
    );
    const streams = { stdin: pipeOf(openSync(stdin, "w")), stdout: pipeOf(openSync(stdout, "r")) };
    return Object.defineProperties(child, {
      stdin: { value: streams.stdin },
      stdout: { value: streams.stdout },
    });
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

/**
 * Runs `open`, which starts the API. Under Bun the API gets the named pipes in place of Node's
 * `spawn` (ADR 0220).
 *
 * @throws `NeedsNode` under Bun on Windows: it has no `mkfifo`.
 */
export function withPipes<T>(open: () => T): T {
  if (!process.versions.bun) return open();
  if (process.platform === "win32") raise("NeedsNode", { runtime: "Bun" });

  const own: unknown = Reflect.get(process, "getBuiltinModule");
  const pipes = { ...childProcess, spawn: spawnOnPipes };
  const load = createRequire(import.meta.url);
  Object.assign(process, {
    getBuiltinModule: (id: string) => (id === "node:child_process" ? pipes : load(id)),
  });
  try {
    return open();
  } finally {
    Object.assign(process, { getBuiltinModule: own });
  }
}
