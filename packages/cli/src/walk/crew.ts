import { raise } from "@/errors";

export declare namespace Crew {
  /**
   * The lanes that share one walk: each is a process with an app of its own. They all make the
   * same choices in the same order, so a piece of work has the same number in each of them.
   */
  type Handle = {
    /** Which lane this one is, from 0. */
    at: number;
    of: number;
    /** Gives what this lane has to every lane, and gets what each one has, in their order. */
    trade: <Mine>(mine: Mine) => Promise<Mine[]>;
  };
}

/** A walk in one process. */
export const alone: Crew.Handle = { at: 0, of: 1, trade: async (mine) => [mine] };

/**
 * Stops the walk when the lanes are not at the same place: a lane would then take the work of
 * another one for its own. `what` says how they then differ.
 *
 * @throws `LanesDiffer` with the first text that two lanes do not have alike.
 */
export async function agree({ of, trade }: Crew.Handle, what: string, textsOf: () => string[]) {
  if (of === 1) return;

  const [first, ...others] = await trade(textsOf());
  for (const other of others) {
    const at = Array.from({ length: Math.max(first.length, other.length) }, (_, nth) => nth);
    const odd = at.find((nth) => first[nth] !== other[nth]);
    if (odd === undefined) continue;
    raise("LanesDiffer", { reason: `the lanes ${what}: ${first[odd]} | ${other[odd]}` });
  }
}

/**
 * Does each piece of work in one lane, and tells every lane what came of it, in the order of the
 * work. What comes of it is plain data: it goes from one process to another.
 */
export async function shareOut<Item, Out>(
  { at, of, trade }: Crew.Handle,
  items: Item[],
  work: (item: Item) => Promise<Out>,
  laneOf = (_item: Item, nth: number) => nth % of,
): Promise<Out[]> {
  const mine: [number, Out][] = [];
  for (const [nth, item] of items.entries()) {
    if (laneOf(item, nth) === at) mine.push([nth, await work(item)]);
  }

  const all = await trade(mine);
  return all
    .flat()
    .toSorted(([one], [two]) => one - two)
    .map(([, out]) => out);
}
