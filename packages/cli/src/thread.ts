import { MessageChannel, receiveMessageOnPort, Worker } from "node:worker_threads";

import { raise } from "./errors";

export declare namespace Thread {
  /** What one run of a tool needs. A tool with no `env` gets the command's own. */
  type Run = { root: string; bin: string; args: readonly string[]; env?: NodeJS.ProcessEnv };
  /** A run of a tool. `stdout` is its answer; `output` is all it said, and why it could not start. */
  type Ran = { status: number | null; stdout: string; output: string };
}

/**
 * The thread's own module, which the worker loads from a `data:` URL, so the CLI ships it in its
 * code. It says it ended also when a run throws, so the wait for it ends too.
 */
const script = `
import { spawnSync } from "node:child_process";
import { workerData } from "node:worker_threads";

const { runs, port, ended } = workerData;
const ran = ({ root, bin, args, env }) => {
  const options = { cwd: root, encoding: "utf8", maxBuffer: 1 << 28, env };
  const { status, stdout, stderr, error } = spawnSync(bin, args, options);
  const why = error ? error.message + "\\n" : "";
  return { status, stdout: stdout ?? "", output: why + (stdout ?? "") + (stderr ?? "") };
};
try {
  port.postMessage(Object.fromEntries(runs.map(([name, run]) => [name, ran(run)])));
} finally {
  Atomics.store(ended, 0, 1);
  Atomics.notify(ended, 0);
}
`;

const url = new URL(`data:text/javascript,${encodeURIComponent(script)}`);

/**
 * Starts tools in the app's folder, one after another, on a thread of their own, so this one
 * reads on. The answer waits for the last of them to end.
 */
export function started<Name extends string>(
  runs: Readonly<Record<Name, Thread.Run>>,
): () => Record<Name, Thread.Ran> {
  const ended = new Int32Array(new SharedArrayBuffer(4));
  const { port1: port, port2 } = new MessageChannel();
  const workerData = { runs: Object.entries(runs), port: port2, ended };
  new Worker(url, { workerData, transferList: [port2] }).unref();

  return () => {
    Atomics.wait(ended, 0, 0);
    const ran: Record<Name, Thread.Ran> | undefined = receiveMessageOnPort(port)?.message;
    port.close();
    const tool = Object.keys(runs).join(", ");
    return ran ?? raise("ToolFailed", { tool, output: "its thread gave no answer" });
  };
}
