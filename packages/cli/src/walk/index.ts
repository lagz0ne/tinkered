import { causesOf } from "./causes";
import type { Orders } from "./orders";
import { type Walk, runWalk } from "./run";

export { pgWorld } from "./pg-world";
export { sqliteWorld } from "./sqlite-world";
export type { PgWorld } from "./pg-world";
export type { SqliteWorld } from "./sqlite-world";
export type { Rows, World } from "./world";
export type { Walk } from "./run";

/**
 * Walks the states an app can reach, by real calls of its people on its real database, and holds
 * each call to its rules. The calls come from the operations' own schemas, so a new operation
 * joins with no line of test. A few rules hold for any app; `always` and `judge` add the app's own.
 */
export async function walk(options: Walk.Options): Promise<Walk.Found> {
  const { found, pairs, racesOf, putBack } = await runWalk(options);

  return {
    ...found,
    atOnce: async ({ lane: [at, of] = [0, 1], only = () => true, ...how } = {}) => {
      const race = racesOf(how);
      const mine = pairs.filter(only).filter((_, nth) => nth % of === at);
      const bad: Orders.Told[] = [];
      for (const pair of mine) bad.push(...(await race(pair)));

      await putBack();
      return causesOf(bad);
    },
  };
}
