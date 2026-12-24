/* oxlint-disable eslint/complexity, tinker/body-steps -- a trial (2026-12-24): split these functions before it lands. */
import * as fc from "fast-check";

import type { Calls } from "./calls";
import { opens } from "./gate";
import type { Gate } from "./gate";
import { saysNo } from "./says-no";
import { shorten } from "./shorten";
import { spreadBy } from "./spread";
import type { World, Rows, Shot } from "./world";

export declare namespace Explore {
  /** A call, and the person who makes it. */
  type Act = Calls.Call & { by: string };
  /** One place the app can be in: its rows, and the shortest way found to it. */
  type State = {
    id: number;
    shot: Shot;
    parts: string[];
    path: Act[];
    can: Act[];
    /** What each of `can` writes over (`marksOf`). */ marks: Map<Act, Set<string>>;
  };
  /** A rule of the app that must hold after every call. It gives what is wrong, or nothing. */
  type Always = Record<string, (rows: Rows) => string | undefined>;
  /** What the app must answer and hold after a call, by a model of it; gives what is wrong. */
  type Judge = (step: { before: Rows; act: Act; said: unknown; after: Rows }) => string | undefined;
  type Broken = { rule: string; what: string; path: Act[] };
  type Options = {
    /** What the rows and the inputs call the person `by`: their email, their id. */
    who?: (by: string) => string;
    world: World;
    calls: Record<string, fc.Arbitrary<Calls.Call>>;
    people: string[];
    send: (act: Act) => Promise<unknown>;
    /** The parts that tell one state from another, each a short text: a PR's status, a team count. */
    parts: (rows: Rows) => string[];
    always?: Always;
    judge?: Judge;
    seed?: number;
    /** Most states to keep, and the calls tried of each operation in each state. */
    states?: number;
    tries?: number;
    /** Hears of each call that was tried. */
    steps?: (step: Step) => void;
  };
  type Step = { state: State; act: Act; said: unknown; after: Shot };
  type Told = { from: Shot; act: Act; said: unknown; to: Shot };
}

export const actText = ({ by, op, input }: Explore.Act) => `${by}: ${op} ${JSON.stringify(input)}`;

/** A rule that cannot read the rows has found some that do not hold together: that is a break too. */
function tried(rule: () => string | undefined) {
  try {
    return rule();
  } catch (error) {
    return `the rows do not hold together: ${String(error)}`;
  }
}

/** What is wrong with one call, by every rule there is: those of any app, then the app's own. */
export function rulesOf({
  world,
  always = {},
  judge,
}: Pick<Explore.Options, "world" | "always" | "judge">) {
  const wrongAt = new WeakMap<Shot, Set<string>>();
  const wrongBefore = (shot: Shot) => {
    const known = wrongAt.get(shot);
    if (known) return known;
    const rows = world.rows(shot);
    const found = new Set(Object.keys(always).filter((rule) => tried(() => always[rule]!(rows))));
    wrongAt.set(shot, found);
    return found;
  };
  return ({ from, act, said, to }: Explore.Told) => {
    const found: { rule: string; what: string }[] = [];
    const { kind, reason } = Object(said) as { kind?: unknown; reason?: unknown };
    const changed = world.tables.filter((table) => from.tables[table] !== to.tables[table]);
    if (kind === "threw") {
      found.push({ rule: `threw: ${act.op} ${String(reason).slice(0, 60)}`, what: String(reason) });
    }
    if (["threw", "refused", "failed"].includes(String(kind)) && changed.length) {
      found.push({
        rule: `says no but writes: ${act.op}`,
        what: `${JSON.stringify(said)}, and ${changed.join(", ")} changed`,
      });
    }
    const [odd] = changed.length ? world.strangers(from, to, [act.input, said]) : [];
    if (odd) found.push({ rule: `touches a row it does not name: ${act.op}`, what: odd });
    const [other] = changed.length ? world.mistaken(from, to, act.input) : [];
    if (other) found.push({ rule: `names one row and changes another: ${act.op}`, what: other });

    const after = world.rows(to);
    const wrong = tried(() => judge?.({ before: world.rows(from), act, said, after }));
    if (wrong) found.push({ rule: `model: ${act.op}`, what: wrong });
    if (changed.length) {
      for (const [rule, holds] of Object.entries(always)) {
        const what = wrongBefore(from).has(rule) ? undefined : tried(() => holds(after));
        if (what) found.push({ rule: `always: ${rule}`, what });
      }
    }
    return found;
  };
}

/**
 * Walks the real app from its first state. In each state it tries calls of every operation, made
 * from the api's own schemas. A call that brings a state not seen yet gives the next place to
 * search from, so deep states are reached step by step and not by luck. Each call is judged.
 */
export async function explore(options: Explore.Options) {
  const {
    world,
    calls,
    people,
    send,
    parts: partsOf,
    seed = 1,
    states: most = 60,
    tries = 3,
    steps,
    who = (by) => by,
  } = options;
  const rules = rulesOf(options);
  const broken = new Map<string, Explore.Broken>();
  const counts = { calls: 0, changed: 0 };
  let now = await world.read();
  const parts = partsOf(world.rows(now)).toSorted();
  const first: Explore.State = { id: 0, shot: now, parts, path: [], can: [], marks: new Map() };
  const states: Explore.State[] = [];
  const signs = new Set([parts.join()]);
  const waiting = [first];
  /** How often each part was in a state that was searched. */
  const met = new Map<string, number>();
  /**
   * The next place to search: the one with the rarest part, then the one with the rarest two
   * parts, so no part of the app takes all the time. A part never met wins over any new mix of
   * known ones: a PR that is approved for the first time leads to more than one more person.
   */
  const take = () => {
    const least = (all: string[]) => Math.min(...all.map((part) => met.get(part) ?? 0));
    const [best] = waiting
      .map((state) => ({ state, one: least(state.parts), two: least(both(state.parts)) }))
      .toSorted(
        (a, b) => a.one - b.one || a.two - b.two || a.state.path.length - b.state.path.length,
      )
      .map(({ state }) => state);
    if (!best) return undefined;
    waiting.splice(waiting.indexOf(best), 1);
    for (const part of both(best.parts)) met.set(part, (met.get(part) ?? 0) + 1);
    return best;
  };
  /** Operations that changed nothing so far, with what they answered and how often. */
  const never = new Map(Object.keys(calls).map((op) => [op, new Map<string, number>()]));
  /**
   * How often each operation changed something. One that seldom does gets more tries, as a fuzzer
   * gives more of its time to what few runs reach (the power schedule of AFLFast): two owners are
   * rare, and only the call that names one of them shows how the last one is kept.
   */
  const wins = new Map<string, number>();
  let at = seed;

  const note = (rule: string, what: string, path: Explore.Act[]) => {
    const known = broken.get(rule);
    if (!known || path.length < known.path.length) broken.set(rule, { rule, what, path });
  };

  for (let state = take(); state && states.length < most; state = take()) {
    states.push(state);
    const acts: Explore.Act[] = [];
    for (const [op, arbitrary] of Object.entries(calls)) {
      const some = fc.tuple(arbitrary, fc.constantFrom(...people));
      const numRuns = (wins.get(op) ?? 0) * 2 < states.length ? tries * 4 : tries;
      for (const [call, by] of await fc.sample(some, { numRuns, seed: at++ })) {
        acts.push({ ...call, by });
      }
    }
    // A call that names a person is also made by that person: an owner who takes away their own
    // role is rare by chance, and a check of rights is easy to forget for just that case.
    for (const act of [...acts]) {
      const names = new Set(namesIn(act.input).map(([, text]) => text));
      const self = people.find((by) => by !== act.by && names.has(who(by)));
      if (self) acts.push({ ...act, by: self });
    }
    for (const act of acts) {
      await world.put(state.shot, now);
      const said = await send(act);
      now = await world.read();
      counts.calls++;
      const path = [...state.path, act];
      const after = world.rows(now);
      steps?.({ state, act, said, after: now });
      const changed = world.tables.some((table) => state.shot.tables[table] !== now.tables[table]);
      for (const { rule, what } of rules({ from: state.shot, act, said, to: now })) {
        note(rule, what, path);
      }

      const answers = never.get(act.op);
      if (!changed) {
        const text = JSON.stringify(said).slice(0, 80);
        answers?.set(text, (answers.get(text) ?? 0) + 1);
        continue;
      }
      counts.changed++;
      never.delete(act.op);
      wins.set(act.op, (wins.get(act.op) ?? 0) + 1);
      state.can.push(act);
      state.marks.set(act, world.marksOf(state.shot, now));
      const parts = partsOf(after).toSorted();
      if (signs.has(parts.join())) continue;
      signs.add(parts.join());
      waiting.push({ id: signs.size - 1, shot: now, parts, path, can: [], marks: new Map() });
    }
  }
  const short: Explore.Broken[] = [];
  for (const each of broken.values()) {
    short.push(await shorten({ world, send, rules, first: first.shot }, each));
  }
  await world.put(first.shot, await world.read());

  return {
    states,
    broken: short,
    counts,
    /** Tables with no row in any state: no rule here can speak for them. */
    empty: world.tables.filter((table) => states.every(({ shot }) => shot.tables[table] === "[]")),
    never: [...never].map(([op, all]) => ({
      op,
      said: [...all].toSorted((a, b) => b[1] - a[1]).slice(0, 4),
    })),
  };
}

/** Each part, and each two parts together: a call often needs two things to be there at once. */
function both(parts: string[]) {
  const all = [...new Set(parts)];
  return all.flatMap((part, at) => [
    part,
    ...all.slice(at + 1).map((other) => `${part} & ${other}`),
  ]);
}

/** The tables a call reads and writes, from the statements it ran. */
function touched(steps: Gate.Step[], call: number, tables: string[]) {
  const reads = new Set<string>();
  const puts = new Set<string>();
  const sets = new Set<string>();
  for (const { sql } of steps.filter((step) => step.call === call && !opens(step.sql))) {
    for (const table of tables) {
      if (!new RegExp(`\\b${table}\\b`).test(sql)) continue;
      const verb = new RegExp(
        `(insert\\s+into|update|delete\\s+from)\\s+("?public"?\\.)?"?${table}"?\\b`,
        "i",
      ).exec(sql)?.[1];
      if (!verb) reads.add(table);
      else if (/insert/i.test(verb)) puts.add(table);
      else sets.add(table);
    }
  }
  return { reads, puts, sets };
}

export declare namespace Orders {
  type Bad = {
    pair: string;
    /** `mixed`: an end that no order gives; `log`: only in a table of `logs`. `threw`: a call failed that fails in no order. */
    kind: "mixed" | "log" | "threw" | "stuck" | "refused";
    path: Explore.Act[];
    acts: [Explore.Act, Explore.Act];
    cut: Gate.Cut;
    said: unknown[];
    /** What differs from the nearest order, by table. */
    differs: string[];
    orders: string[][];
  };
}

/**
 * Two calls at once must end as one after the other. For each pair of operations it takes a state
 * where both do something, cuts the first call at each of its statements, and runs the second one
 * there. The end is right when it is the end of "A then B" or of "B then A", so no one writes
 * what the right end is.
 */
export async function everyOrder(
  { world, send, who = (by) => by }: Pick<Explore.Options, "world" | "send" | "who">,
  states: Explore.State[],
  gate: { run: (works: (() => Promise<unknown>)[], cut: Gate.Cut) => Promise<Gate.Ran> },
  {
    places = 3,
    only,
    logs = [],
    full = false,
  }: {
    /** Cut at each statement, also where the two calls do not meet. */ full?: boolean;
    places?: number;
    only?: (pair: string) => boolean;
    logs?: string[];
  } = {},
) {
  const bad = new Map<string, Orders.Bad>();
  const counts = { pairs: 0, apart: 0, runs: 0, met: 0 };
  /** Columns, and fields of an answer, that a second run of the same calls in the same order gives anew. */
  const noise = { columns: new Set<string>(), fields: new Set<string>() };
  let now = await world.read();
  const put = (shot: Shot) => world.put(shot, now);
  const over = async (acts: Explore.Act[], said: unknown[]): Promise<Run> => {
    now = await world.read();
    return { acts, said, shot: now };
  };
  /** What a run came to, kept until more noise is known: each order is held against every cut. */
  const seen = new WeakMap<
    Run,
    { noise: number; end: { said: string[]; rows: Record<string, string[]> }; text: string }
  >();
  const lookAt = (run: Run) => {
    const known = seen.get(run);
    const size = noise.columns.size + noise.fields.size;
    if (known?.noise === size) return known;

    const end = {
      said: run.said.map((each, call) =>
        JSON.stringify(blur(world.plain(each), run.acts[call]!.op, noise.fields)),
      ),
      rows: world.shape(run.shot, noise.columns),
    };
    const fresh = { noise: size, end, text: JSON.stringify(end) };
    seen.set(run, fresh);
    return fresh;
  };
  const see = (run: Run) => lookAt(run).end;
  /** Only two runs of one order may teach this: two runs of a race can differ because of the race. */
  const learn = (one: Run, two: Run) => {
    for (const column of world.noiseOf(one.shot, two.shot)) noise.columns.add(column);
    for (const [call, act] of one.acts.entries()) {
      for (const field of unlike(
        world.plain(one.said[call]),
        world.plain(two.said[call]),
        act.op,
      )) {
        noise.fields.add(field);
      }
    }
  };
  type End = ReturnType<typeof see>;
  const text = (run: Run) => lookAt(run).text;
  const differs = (one: End, two: End) => [
    ...one.said.flatMap((each, call) =>
      each === two.said[call] ? [] : [`answer ${call + 1}: ${each}, not ${two.said[call]}`],
    ),
    ...world.tables.flatMap((table) => {
      const has = one.rows[table]!;
      const wants = two.rows[table]!;
      const more = has.filter((row) => !wants.includes(row));
      const less = wants.filter((row) => !has.includes(row));
      if (!more.length && !less.length && has.length === wants.length) return [];
      return [
        `${table}: ${more.join(" ") || `${has.length} rows`}, not ${less.join(" ") || `${wants.length} rows`}`,
      ];
    }),
  ];

  const pairs = new Map<string, { state: Explore.State; acts: [Explore.Act, Explore.Act] }[]>();
  for (const state of states) {
    for (const [at, a] of state.can.entries()) {
      for (const b of state.can.slice(at)) {
        const acts: [Explore.Act, Explore.Act] = a.op <= b.op ? [a, b] : [b, a];
        const pair = `${acts[0].op} | ${acts[1].op}`;
        if (only && !only(pair)) continue;
        const list = pairs.get(pair) ?? [];
        list.push({ state, acts });
        pairs.set(pair, list);
      }
    }
  }

  for (const [pair, all] of pairs) {
    counts.pairs++;
    let tried = 0;
    let looked = 0;
    for (const { state, acts } of placesOf(all, 4 * places, who)) {
      if (tried >= places || looked++ >= 4 * places) break;
      const works = acts.map((act) => () => send(act));
      const alone = async (order: number[]) => {
        await put(state.shot);
        const said: unknown[] = [];
        const steps: Gate.Step[] = [];
        for (const call of order) {
          const ran = await gate.run([works[call]!], { first: 0, after: Infinity });
          said[call] = ran.said[0];
          steps.push(...ran.steps.map((step) => ({ ...step, call })));
        }
        return { ...(await over(acts, said)), steps };
      };
      let ab = await alone([0, 1]);
      let ba = await alone([1, 0]);
      // Each call as it is when it comes first, and as it is after the other.
      const all = [...ab.steps, ...ba.steps];
      const [one, two] = [touched(all, 0, world.tables), touched(all, 1, world.tables)];
      if (!meet(one, two, world.unique)) {
        counts.apart++;
        continue;
      }
      tried++;
      counts.met++;
      const again = async () => {
        const next = { ab: await alone([0, 1]), ba: await alone([1, 0]) };
        learn(ab, next.ab);
        learn(ba, next.ba);
        ({ ab, ba } = next);
      };
      await again();
      const good = (run: Run) => [ab, ba].some((order) => text(order) === text(run));
      const solo: (Run | undefined)[] = [];

      for (const first of [0, 1] as const) {
        const mine = (first ? ba : ab).steps.filter(({ call }) => call === first);
        for (let after = 1; ; after++) {
          // A cut after a statement the other call does not meet ends as the cut before it.
          const passed = mine[after - 1];
          if (!full && passed && !matters(passed, first ? one : two, world.tables)) continue;
          await put(state.shot);
          const ran = await gate.run(works, { first, after });
          counts.runs++;
          const run = await over(acts, ran.said);
          // The clock moved since the two orders ran: run them again before this counts as a finding.
          if (!ran.stuck && !good(run)) await again();
          if (!ran.stuck && !good(run)) {
            const ended = see(run);
            const near = [ab, ba]
              .map((order) => differs(ended, see(order)))
              .toSorted((x, y) => x.length - y.length)[0]!;
            const threw = ran.said.some((each) => Object(each).kind === "threw");
            let kind: Orders.Bad["kind"] = threw ? "threw" : "mixed";
            if (near.every((each) => logs.some((table) => each.startsWith(`${table}:`)))) {
              kind = "log";
            }
            // A refusal that wrote nothing, beside the other call as it is alone, is honest.
            const no = ran.said.findIndex(saysNo);
            if (no >= 0 && !threw) {
              const other = (solo[1 - no] ??= await alone([1 - no]));
              if (JSON.stringify(see(other).rows) === JSON.stringify(ended.rows)) kind = "refused";
            }
            keep(bad, {
              pair,
              kind,
              path: state.path,
              acts,
              cut: { first, after },
              said: ran.said,
              differs: near,
              orders: [see(ab).said, see(ba).said],
            });
          }
          if (ran.stuck) {
            keep(bad, {
              pair,
              kind: "stuck",
              path: state.path,
              acts,
              cut: { first, after },
              said: ran.said,
              differs: [],
              orders: [],
            });
            now = await world.read();
          }
          if (!ran.cut || ran.stuck) break;
        }
      }
    }
  }
  return { bad: [...bad.values()], counts, noise: [...noise.columns, ...noise.fields] };
}

/** What calls said, and the database after them. */
type Run = { acts: Explore.Act[]; said: unknown[]; shot: Shot };
type Touch = ReturnType<typeof touched>;

/**
 * Whether the other call must be tried on both sides of this statement (partial-order reduction):
 * one of the two writes what the other touches, or it takes a lock, or it ends the transaction.
 */
function matters(step: Gate.Step, other: Touch, tables: string[]) {
  if (
    /^\s*(commit|rollback|end)\b|\bfor\s+(update|share|no key)|advisory|repeatable|serializable/i.test(
      step.sql,
    )
  ) {
    return true;
  }
  const { reads, puts, sets } = touched([{ ...step, call: 0 }], 0, tables);
  const writes = (table: string) => other.puts.has(table) || other.sets.has(table);
  return (
    [...puts, ...sets].some((table) => writes(table) || other.reads.has(table)) ||
    [...reads].some(writes)
  );
}

/** Whether one call writes what the other reads or writes. */
function meet(one: Touch, two: Touch, unique: ReadonlySet<string>) {
  const hits = (a: Touch, b: Touch) =>
    [...a.sets, ...a.puts].some((table) => b.reads.has(table) || b.sets.has(table));
  const both = [...one.puts].some((table) => two.puts.has(table) && unique.has(table));
  return hits(one, two) || hits(two, one) || both;
}

/** The places, under `at`, where two answers of the same calls differ in text or number. A list counts as one place for all its items. */
function unlike(one: unknown, two: unknown, at: string): string[] {
  if (typeof one !== typeof two || one === null || two === null) return [];
  if (typeof one === "string" || typeof one === "number") return one === two ? [] : [at];
  if (typeof one !== "object" || typeof two !== "object") return [];
  const other = new Map(Object.entries(two));
  return Object.entries(one).flatMap(([name, value]) =>
    unlike(value, other.get(name), Array.isArray(one) ? `${at}.*` : `${at}.${name}`),
  );
}

/** An answer with the fields in `fresh` hidden. */
function blur(value: unknown, at: string, fresh: ReadonlySet<string>): unknown {
  if (fresh.has(at)) return "~";
  if (Array.isArray(value)) return value.map((each) => blur(each, `${at}.*`, fresh));
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value).map(([name, each]) => [name, blur(each, `${at}.${name}`, fresh)]),
  );
}

type Place = { state: Explore.State; acts: [Explore.Act, Explore.Act] };

/** Each value in a call with the field it stands in. */
function namesIn(value: unknown, field = ""): (readonly [string, string])[] {
  if (Array.isArray(value)) return value.flatMap((each) => namesIn(each, field));
  if (typeof value === "object" && value !== null) {
    return Object.entries(value).flatMap(([key, each]) => namesIn(each, key));
  }
  const names = typeof value === "number" || (typeof value === "string" && value !== "");
  return names ? [[field, String(value)]] : [];
}

/**
 * The ways in which two calls of a place meet: a row that both write, a field of one that names
 * what the other writes over, a field with the same value in both.
 */
function waysOf({ state, acts: [a, b] }: Place, who: (by: string) => string) {
  // A call hangs on the rights of the one who makes it as much as on what it names.
  const namesOf = ({ by, input }: Explore.Act) => [...namesIn(input), ["by", who(by)] as const];
  const [one, two] = [namesOf(a), namesOf(b)];
  const [mine, theirs] = [state.marks.get(a)!, state.marks.get(b)!];
  const rows = [...mine].filter((mark) => mark.includes("#") && theirs.has(mark));
  const named = (names: typeof one, marks: Set<string>, call: string) =>
    names.filter(([, text]) => marks.has(text)).map(([field]) => `${call}.${field}`);
  const same = one.filter(
    ([field, text]) =>
      field !== "by" && two.some(([other, its]) => other === field && its === text),
  );

  return new Set([
    ...rows.map((mark) => mark.slice(0, mark.indexOf("#"))),
    ...named(one, theirs, "1"),
    ...named(two, mine, "2"),
    ...same.map(([field]) => `= ${field}`),
  ]);
}

/**
 * The places of a pair in the order to try: one for each way to meet, those that meet in the most
 * ways first, then a second of each. Two calls that meet in no way they show may still meet
 * through what the app counts (the last owner), so they are one group too.
 */
function placesOf(all: Place[], most: number, who: (by: string) => string) {
  const met = all.map((place) => ({ place, ways: waysOf(place, who) }));
  const ranked = met.toSorted((one, two) => two.ways.size - one.ways.size);
  const none = ranked.filter(({ ways }) => !ways.size);
  const first = [...ranked.slice(0, 1), ...none.slice(0, 1), ...ranked];
  return spreadBy([...new Set(first)], ({ ways }) => [...ways].toSorted().join(), most).map(
    ({ place }) => place,
  );
}

/** One bad end for each pair and kind: the one with the shortest way to it. */
function keep(all: Map<string, Orders.Bad>, bad: Orders.Bad) {
  const key = `${bad.pair} ${bad.kind}`;
  const known = all.get(key);
  if (!known || bad.path.length < known.path.length) all.set(key, bad);
}
