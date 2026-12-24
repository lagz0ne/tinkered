import type { Explore, rulesOf } from "./explore";
import type { World, Shot } from "./world";

export declare namespace Shorten {
  type Options = Pick<Explore.Options, "world" | "send"> & {
    rules: ReturnType<typeof rulesOf>;
    first: Shot;
  };
  /** Each state a path goes through, from the first. */
  type Ran = { shots: Shot[]; what?: string };
}

/** Keys that hold an id in an input. */
const idKey = /(^|_)ids?$|[a-z]Ids?$/;

/** An input as it is when `gone` rows made before it are not there: each later id is so much less. */
function earlier(each: unknown, from: number, gone: number, isId = false): unknown {
  if (Array.isArray(each)) return each.map((inner) => earlier(inner, from, gone, isId));
  if (typeof each === "number") return isId && each > from ? each - gone : each;
  if (typeof each !== "object" || each === null) return each;
  return Object.fromEntries(
    Object.entries(each).map(([key, inner]) => [key, earlier(inner, from, gone, idKey.test(key))]),
  );
}

/** For each count of ids that a call moved: the last id before it, and how many it took. */
function takenBy(world: World, before: Shot, after: Shot) {
  const [was, is] = [world.rows(before), world.rows(after)];
  return world.tables.flatMap((table) => {
    const top = (rows = was[table]!) => Math.max(0, ...rows.map(({ id }) => Number(id) || 0));
    const [from, to] = [top(), top(is[table]!)];
    return to > from ? [{ from, gone: to - from }] : [];
  });
}

/**
 * A shorter way to a broken rule, as `ddmin` (Zeller) finds it: each call is left out in turn, and
 * stays out when the rule still breaks at the end. Every way that it gives was run on the real app.
 */
export async function shorten(
  { world, send, rules, first }: Shorten.Options,
  broken: Explore.Broken,
): Promise<Explore.Broken> {
  const run = async (path: Explore.Act[]): Promise<Shorten.Ran> => {
    await world.put(first, await world.read());
    const shots = [first];
    let what: string | undefined;
    for (const act of path) {
      const from = shots.at(-1)!;
      const said = await send(act);
      const to = await world.read();
      shots.push(to);
      what = rules({ from, act, said, to }).find(({ rule }) => rule === broken.rule)?.what;
    }
    return what === undefined ? { shots } : { shots, what };
  };

  let best = broken;
  let { shots, what } = await run(best.path);
  // It needs a clock, or luck: a way that does not break the rule twice cannot be made shorter.
  if (what === undefined) return broken;

  for (let at = best.path.length - 2; at >= 0; at--) {
    const rest = best.path.toSpliced(at, 1);
    const moved = takenBy(world, shots[at]!, shots[at + 1]!).map(({ from, gone }) =>
      rest.map((act, nth) => (nth < at ? act : { ...act, input: earlier(act.input, from, gone) })),
    );
    for (const path of [rest, ...moved]) {
      const ran = await run(path);
      if (ran.what === undefined) continue;

      best = { rule: broken.rule, what: ran.what, path };
      ({ shots, what } = ran);
      break;
    }
  }
  return best;
}
