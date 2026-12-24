/* oxlint-disable eslint/complexity, tinker/body-steps -- a trial (2026-12-24): split these functions before it lands. */
import type { Explore } from "./explore";
import type { World, Rows, Shot } from "./world";

export declare namespace Views {
  /** One list a person has open: what the page holds now, and what a new read gives. */
  type View = {
    name: string;
    live: () => unknown;
    fresh: () => Promise<unknown>;
    /** True while the server refuses this list to its reader: then it follows nothing. */
    refused?: () => boolean;
  };
  type Options = {
    world: World;
    send: (act: Explore.Act) => Promise<unknown>;
    views: View[];
    /** Makes every open list ask again, after the database was put back under it. */
    refresh: () => Promise<void>;
    /** What a list must hold, by a model of the app; gives what is wrong. */
    shows?: (rows: Rows, view: string, value: unknown) => string | undefined;
    /** How long an open list may take to follow a write. */
    limit?: number;
  };
  type Told = {
    act: Explore.Act;
    said: unknown;
    to: Shot;
    from: Shot;
    views: Record<string, string>;
    broken: { rule: string; what: string }[];
  };
}

const sorted = (value: unknown) =>
  JSON.stringify(
    Array.isArray(value) ? value.map((each) => JSON.stringify(each)).toSorted() : value,
  ) ?? "";

/**
 * The law of a live list: after a write, what each open page shows is what a new read gives. It
 * needs no knowledge of the app, and it breaks when a write forgets to tell a list.
 */
export function viewsOf({ world, send, views, refresh, shows, limit = 1500 }: Views.Options) {
  const read = async () => {
    const all: Record<string, string> = {};
    const raw: Record<string, unknown> = {};
    for (const view of views) {
      raw[view.name] = await view.fresh();
      all[view.name] = sorted(raw[view.name]);
    }
    return { all, raw };
  };
  const behind = (fresh: Record<string, string>) =>
    views.filter(({ name, live, refused }) => !refused?.() && sorted(live()) !== fresh[name]);
  const follow = async (fresh: Record<string, string>, most: number) => {
    const until = Date.now() + most;
    while (behind(fresh).length && Date.now() < until) await new Promise((r) => setTimeout(r, 2));
    return behind(fresh);
  };

  return async (from: Shot, act: Explore.Act, now: Shot): Promise<Views.Told> => {
    await world.put(from, now);
    await refresh();
    await follow((await read()).all, 5000);
    // Lists that ask again a second time would hide a write that tells no one.
    await new Promise((r) => setTimeout(r, 25));
    const said = await send(act);
    const to = await world.read();
    const { all, raw } = await read();
    const late = await follow(all, limit);
    const rows = world.rows(to);
    return {
      from,
      act,
      said,
      to,
      views: all,
      broken: [
        ...late.map(({ name, live }) => ({
          rule: `stale: ${name} after ${act.op}`,
          what: `it shows ${sorted(live()).slice(0, 160)}, a new read gives ${all[name]!.slice(0, 160)}`,
        })),
        ...views.flatMap(({ name }) => {
          const what = shows?.(rows, name, raw[name]);
          return what ? [{ rule: `shows: ${name}`, what }] : [];
        }),
      ],
    };
  };
}
