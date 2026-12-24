/* oxlint-disable eslint/complexity, tinker/body-steps -- a trial (2026-12-24): split these functions before it lands. */
import type { Explore } from "./explore";
import { actText } from "./explore";
import type { TwinReads } from "./twins";
import type { World, Shot, Twin } from "./world";

export declare namespace Load {
  type Options = {
    world: World;
    /** Hears each statement (`gate.hear`). */
    hear: (told: ((sql: string) => void) | undefined) => void;
  } & Twin;
  /** What one call or read asks of the database. */
  type Line = {
    name: string;
    /** Fewest and most statements of one call. */
    statements: [number, number];
    /** A statement that one call ran more than once, with the most times and that call. */
    again: { sql: string; times: number; call: string }[];
    /** Statements alone and beside others, when other people's rows make it ask more. */
    grows?: { alone: number; beside: number; call: string };
  };
}

/** A statement with no values: `IN ($1, $2)` and `IN ($1)` ask one thing. */
const plain = (sql: string) =>
  sql
    .replace(/\s+/g, " ")
    .replace(/\$\d+/g, "?")
    .replace(/\?(::\w+(\[\])?)?(, \?(::\w+(\[\])?)?)+/g, "?")
    .replace(/\(\?\)(, \(\?\))+/g, "(?)")
    .trim();

/**
 * Counts what each call and each read asks of the database. A statement that runs again in one
 * call, and a read that asks more when there are more rows, is the N+1 of a loop with a query in
 * it. The count is a fact with no clock in it, so it is the same on every machine.
 */
export function loadOf({ world, hear, ...apart }: Load.Options) {
  const lines = new Map<string, Load.Line>();
  const count = async (work: () => Promise<unknown>) => {
    const ran: string[] = [];
    hear((sql) => ran.push(plain(sql)));
    await work();
    hear(undefined);
    return ran;
  };
  const note = (name: string, ran: string[], call: string) => {
    const line = lines.get(name) ?? { name, statements: [ran.length, ran.length], again: [] };
    lines.set(name, line);
    line.statements = [
      Math.min(line.statements[0], ran.length),
      Math.max(line.statements[1], ran.length),
    ];
    for (const sql of new Set(ran)) {
      const times = ran.filter((each) => each === sql).length;
      if (times < 2) continue;
      const known = line.again.find((each) => each.sql === sql);
      if (!known) line.again.push({ sql, times, call });
      else if (times > known.times) Object.assign(known, { times, call });
    }
    return line;
  };
  const both = async (
    name: string,
    call: string,
    work: () => Promise<unknown>,
    from: Shot,
    other: Shot,
    now: Shot,
  ) => {
    await world.put(from, now);
    const alone = await count(work);
    const line = note(name, alone, call);
    const after = await world.read();
    const { shot } = world.twin(from, other, apart);
    await world.put(shot, after);
    const beside = await count(work);
    if (beside.length > alone.length && !line.grows) {
      line.grows = { alone: alone.length, beside: beside.length, call };
    }
    return await world.read();
  };
  return {
    call: (
      send: Explore.Options["send"],
      { state, act }: Pick<Explore.Step, "state" | "act">,
      other: Shot,
      now: Shot,
    ) => both(act.op, actText(act), () => send(act), state.shot, other, now),
    read: ({ name, read }: TwinReads.Read, from: Shot, other: Shot, now: Shot) =>
      both(name, "", read, from, other, now),
    lines: () => [...lines.values()].toSorted((a, b) => (a.name < b.name ? -1 : 1)),
  };
}
