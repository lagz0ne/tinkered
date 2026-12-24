import type { rulesOf } from "./rules";
import type { Act, Stage } from "./stage";
import { type Shot, type World, idKey, mapLeaves, rowsOf } from "./world";

/** An input as it is when `gone` rows made before it are not there: each later id is so much less. */
const earlier = (input: unknown, from: number, gone: number) =>
  mapLeaves(input, (each, key) =>
    typeof each === "number" && idKey.test(key) && each > from ? each - gone : each,
  );

/** For each count of ids that a call moved: the last id before it, and how many it took. */
function takenBy(world: World.Schema, before: Shot, after: Shot) {
  const lastIds = (shot: Shot) =>
    Object.values(rowsOf(world, shot)).map((rows) =>
      Math.max(0, ...rows.map(({ id }) => Number(id) || 0)),
    );
  const is = lastIds(after);
  return lastIds(before)
    .map((from, at) => ({ from, gone: is[at] - from }))
    .filter(({ gone }) => gone > 0);
}

/**
 * A shorter way to a broken rule, as `ddmin` (Zeller) finds it: each call is left out in turn, and
 * stays out when the rule still breaks at the end. Every way it gives was run on the real app.
 */
export async function shorten(
  stage: Stage,
  rules: ReturnType<typeof rulesOf>,
  first: Shot,
  broken: Act.Broken,
): Promise<Act.Broken> {
  const run = async (path: Act.Call[]) => {
    const shots = [first];
    let last: string | undefined;
    for (const act of path) {
      const done = await stage.play(shots[shots.length - 1], act);
      shots.push(done.to);
      last = rules.inCall(done).find(({ rule }) => rule === broken.rule)?.what;
    }
    return last === undefined ? undefined : { path, shots, what: last };
  };
  /** It leaves out one call; the calls after it may name rows by an id that is now less. */
  const without = async ({ path, shots }: { path: Act.Call[]; shots: Shot[] }, at: number) => {
    const rest = path.toSpliced(at, 1);
    const moved = takenBy(stage.world, shots[at], shots[at + 1]).map(({ from, gone }) =>
      rest.map((act, nth) => (nth < at ? act : { ...act, input: earlier(act.input, from, gone) })),
    );
    for (const each of [rest, ...moved]) {
      const ran = await run(each);
      if (ran) return ran;
    }
    return undefined;
  };

  /** A way that does not break the rule twice needs a clock, or luck: it cannot be made shorter. */
  let best = await run(broken.path);
  if (!best) return broken;

  /** A call left out may let one after it go, so it looks again until no single call can go. */
  for (let at = best.path.length - 2; at >= 0; at--) {
    const shorter = await without(best, at);
    if (!shorter) continue;
    best = shorter;
    at = best.path.length - 1;
  }
  return { rule: broken.rule, what: best.what, path: best.path };
}
