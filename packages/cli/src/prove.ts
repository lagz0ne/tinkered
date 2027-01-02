import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { raise } from "./errors";

export declare namespace Prove {
  /**
   * What tla-ts says of one model (ADR 0248): an input where its check fails, as the `label` of
   * the last step; `alike`, when no small input fails it; or why it did not run the model.
   */
  type Answer =
    | { kind: "differ"; label: string }
    | { kind: "alike" }
    | { kind: "unread"; why: string };
}

/** The program that runs the models, beside the package's code. It reads them from its input. */
const prover = fileURLToPath(new URL("../prove/near.mjs", import.meta.url));

/** What an answer hangs on, with its model: another tla-ts may answer another way. */
export const proverName = "tla@0.0.37";

/**
 * Runs each model in tla-ts, in one process of their own: its API is async, and the command is
 * not. The answers have a pipe of their own, for tla-ts writes what a model throws to the output.
 *
 * @throws `ToolFailed` when the process fails: then no answer can be trusted.
 */
export function proved(models: readonly string[]): Prove.Answer[] {
  const done = spawnSync(process.execPath, [prover], {
    input: JSON.stringify(models),
    stdio: ["pipe", "ignore", "pipe", "pipe"],
    encoding: "utf8",
    maxBuffer: 1 << 28,
  });
  if (done.status !== 0) {
    return raise("ToolFailed", { tool: "tla", output: done.stderr || String(done.error) });
  }

  const answers: Prove.Answer[] = JSON.parse(done.output[3] ?? "");
  return answers;
}
