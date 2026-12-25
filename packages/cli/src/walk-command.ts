import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { configName, configOf } from "./config";
import { isError, raise } from "./errors";
import { type WalkText, walkText } from "./walk-text";
import { causesOf } from "./walk/causes";
import type { Orders } from "./walk/orders";

export declare namespace Lanes {
  type Options = { atOnce: boolean; lanes: number };
  type FromLane =
    | { kind: "walked"; found: WalkText.Found; pairs: string[] }
    | { kind: "tried"; bad: Orders.Told[] }
    /** What this lane has for all of them, as JSON. */
    | { kind: "trade"; mine: string }
    | { kind: "stopped" }
    | { kind: "failed"; reason: string };
  type ToLane = { kind: "try"; pair: string } | { kind: "traded"; all: string[] } | { kind: "end" };
  type Result = { code: number; out: string; err: string };
}

/** The lane's own program, beside this file: `.mjs` in the package, `.ts` in its source. */
const laneFile = fileURLToPath(new URL(`./walk-lane${extname(import.meta.url)}`, import.meta.url));

/** One lane as the command sees it: it gets a word, and gives one answer. */
function openLane(root: string, file: string, lane: number, { atOnce, lanes }: Lanes.Options) {
  const args = [laneFile, file, String(lane), String(lanes), ...(atOnce ? ["at-once"] : [])];
  /** What the app prints goes to stderr: stdout is for the findings. */
  const child = spawn("bun", args, { cwd: root, stdio: ["ignore", 2, 2, "ipc"] });
  const gone = new Promise<Lanes.FromLane>((end) => {
    child.once("error", ({ message }) => end({ kind: "failed", reason: message }));
    child.once("close", (code, signal) =>
      end({ kind: "failed", reason: `it stopped with ${signal ?? `code ${code}`}` }),
    );
  });

  const answer = async () => {
    const heard = new Promise<Lanes.FromLane>((hear) => child.once("message", hear));
    const said = await Promise.race([heard, gone]);
    if (said.kind !== "failed") return said;
    return raise("ToolFailed", { tool: `lane ${lane + 1}`, output: said.reason });
  };
  return {
    first: answer(),
    ask: (word: Lanes.ToLane) => {
      const said = answer();
      /** A lane that is gone cannot be sent a word: `gone` says so. */
      child.send(word, () => {});
      return said;
    },
    kill: () => child.kill(),
  };
}

type Lane = ReturnType<typeof openLane>;

/** Hands the pairs out one by one, each to the next free lane: some pairs take far longer. */
async function tryPairs(lanes: Lane[], known: string[][]) {
  const left = new Set(known.flat());
  const pairs = left.size;
  const bad: Orders.Told[] = [];
  const step = Math.ceil(pairs / 10);
  let done = 0;

  await Promise.all(
    lanes.map(async (lane, at) => {
      for (const pair of known[at]) {
        if (!left.delete(pair)) continue;
        const said = await lane.ask({ kind: "try", pair });
        if (said.kind === "tried") bad.push(...said.bad);
        done += 1;
        if (done % step === 0) console.error(`tinker walk: pair ${done} of ${pairs}`);
      }
    }),
  );
  /** The lanes end in any order: the findings do not. */
  const sorted = bad.toSorted((one, two) => one.pair.localeCompare(two.pair));
  return { causes: causesOf(sorted), pairs };
}

/** Passes on what the lanes tell each other, until the walk they share is done. */
async function walkTogether(lanes: Lane[]) {
  let said = await Promise.all(lanes.map(({ first }) => first));
  for (;;) {
    const all = said.flatMap((each) => (each.kind === "trade" ? [each.mine] : []));
    if (!all.length) return said.flatMap((each) => (each.kind === "walked" ? [each] : []));
    said = await Promise.all(lanes.map((lane) => lane.ask({ kind: "traded", all })));
  }
}

/** The lanes share one walk, each on rows of its own; the pairs are then shared out. */
async function walkLanes(lanes: Lane[], atOnce: boolean) {
  const walked = await walkTogether(lanes);
  const [{ found }] = walked;
  const tried = atOnce
    ? await tryPairs(
        lanes,
        walked.map(({ pairs }) => pairs),
      )
    : undefined;

  await Promise.all(lanes.map((lane) => lane.ask({ kind: "end" })));
  const code = found.broken.length || tried?.causes.length ? 1 : 0;
  return { code, out: walkText(found, tried), err: "" };
}

/**
 * `tinker walk` (ADR 0231): the file `walk` of tinker.json opens the app, and the walk runs in it.
 * Each lane is a process of its own with an app of its own. It gives back what starts them.
 *
 * @throws `BadConfig` when `tinker.json` names no file, or one that is not there.
 */
export function walkOf(root: string, options: Lanes.Options): () => Promise<Lanes.Result> {
  const { walk } = configOf(root);
  if (!walk) {
    const reason = '`tinker walk` needs `"walk": "tests/walk.ts"`, the file that opens the app';
    return raise("BadConfig", { path: configName, reason });
  }

  const file = join(root, walk);
  if (!existsSync(file)) {
    return raise("BadConfig", { path: configName, reason: `\`walk\` names no file: ${walk}` });
  }

  return async () => {
    const open = Array.from({ length: options.lanes }, (_, lane) =>
      openLane(root, file, lane, options),
    );
    try {
      return await walkLanes(open, options.atOnce);
    } catch (error) {
      if (!isError(error, "ToolFailed")) throw error;
      const { tool, output } = error.payload;
      return { code: 2, out: "", err: `tinker walk: ${tool} failed: ${output}\n` };
    } finally {
      for (const lane of open) lane.kill();
    }
  };
}
