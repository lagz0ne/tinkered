import { MessageChannel, receiveMessageOnPort, Worker } from "node:worker_threads";

export declare namespace Thread {
  /** What one run of a tool needs. A tool with no `env` gets the command's own. */
  type Run = { root: string; bin: string; args: readonly string[]; env?: NodeJS.ProcessEnv };
  /** A run of a tool. `stdout` is its answer; `output` is all it said, and why it could not start. */
  type Ran = { status: number | null; stdout: string; output: string };
}

/**
 * The thread's own module, which the worker loads from a `data:` URL, so the CLI ships it in its
 * code. It says it ended also when the run throws, so the wait for it ends too.
 */
const script = `
import { spawnSync } from "node:child_process";
import { workerData } from "node:worker_threads";

const { bin, args, options, port, ended } = workerData;
try {
  const { status, stdout, stderr, error } = spawnSync(bin, args, options);
  const why = error ? error.message + "\\n" : "";
  port.postMessage({ status, stdout: stdout ?? "", output: why + (stdout ?? "") + (stderr ?? "") });
} finally {
  Atomics.store(ended, 0, 1);
  Atomics.notify(ended, 0);
}
`;

const url = new URL(`data:text/javascript,${encodeURIComponent(script)}`);

/**
 * Starts a tool in the app's folder, on its own thread, so this one reads on. The answer waits
 * for the tool to end.
 */
export function started({ root, bin, args, env }: Thread.Run): () => Thread.Ran {
  const ended = new Int32Array(new SharedArrayBuffer(4));
  const { port1: port, port2 } = new MessageChannel();
  const options = { cwd: root, encoding: "utf8", maxBuffer: 1 << 28, env };
  const workerData = { bin, args, options, port: port2, ended };
  new Worker(url, { workerData, transferList: [port2] }).unref();

  return () => {
    Atomics.wait(ended, 0, 0);
    const ran: Thread.Ran | undefined = receiveMessageOnPort(port)?.message;
    port.close();
    return ran ?? { status: null, stdout: "", output: `${bin}: its thread gave no answer\n` };
  };
}
