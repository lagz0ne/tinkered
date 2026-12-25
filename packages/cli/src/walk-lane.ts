import { pathToFileURL } from "node:url";

import type { Lanes } from "./walk-command";
import type { Crew } from "./walk/crew";
import { type Walk, runWalk } from "./walk/run";

// One lane of `tinker walk` (ADR 0231): its own program, on Bun, in the app's folder, so the
// app's code loads as its server does, with the `paths` of its tsconfig.json. It walks, then
// tries each pair the command hands it.
const [file, lane, lanes, atOnce] = process.argv.slice(2);

const tell = (word: Lanes.FromLane) => void process.send?.(word);

/** An error of the walk says what to do in its text. Any other one needs its stack. */
function fail(error: unknown) {
  if (!Object(error).kind) console.error(error);
  tell({ kind: "failed", reason: String(Object(error).message ?? error) });
}

/** The lanes meet here: each one tells what it has, and waits until all of them did. */
const crew: Crew.Handle = {
  at: Number(lane),
  of: Number(lanes),
  trade: <Mine>(mine: Mine) =>
    new Promise<Mine[]>((hear) => {
      process.once("message", ({ all }: Extract<Lanes.ToLane, { kind: "traded" }>) =>
        hear(all.map((each): Mine => JSON.parse(each))),
      );
      tell({ kind: "trade", mine: JSON.stringify(mine) });
    }),
};

async function open(): Promise<Walk.App> {
  const { default: start } = await import(pathToFileURL(file).href);
  if (typeof start === "function") return start({ lane: Number(lane) } satisfies Walk.Lane);
  throw new Error(`${file} has no function as its default export`);
}

async function main() {
  const { atOnce: how = {}, close, ...options } = await open();
  const { found, pairs, racesOf, putBack } = await runWalk(options, crew.of > 1 ? crew : undefined);
  const race = atOnce ? racesOf(how) : undefined;
  const { only = () => true } = how;

  const answer = async (word: Lanes.ToLane): Promise<Lanes.FromLane> => {
    if (word.kind === "try") return { kind: "tried", bad: (await race?.(word.pair)) ?? [] };
    await putBack();
    await close?.();
    return { kind: "stopped" };
  };
  process.on("message", (word: Lanes.ToLane) => void answer(word).then(tell, fail));
  tell({ kind: "walked", found, pairs: race ? pairs.filter(only) : [] });
}

/** The command is gone: nobody waits for this lane. */
process.on("disconnect", () => process.exit());

await main().catch(fail);
