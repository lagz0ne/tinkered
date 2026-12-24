import * as fc from "fast-check";

import { marksOf } from "./marks";
import { type Rules, rulesOf } from "./rules";
import { shorten } from "./shorten";
import { type Act, type Stage, namesIn } from "./stage";
import { type Rows, type Shot, changedIn, rowsOf } from "./world";

export declare namespace Explore {
  /** One place the app can be in: its rows, and the way that was found to it. */
  type State = {
    shot: Shot;
    parts: string[];
    path: Act.Call[];
    /** The calls that changed something here, each with what it writes over (`marksOf`). */
    can: Map<Act.Call, ReadonlySet<string>>;
  };
  type Step = Act.Done & { state: State };
  type Options = Rules.Own & {
    /** An input of each operation, by its name. */
    inputs: Map<string, fc.Arbitrary<unknown>>;
    people: string[];
    /** The parts that tell one state from another, each a short text: a status, a count. */
    parts: (rows: Rows) => string[];
    /** The most states to search from. */
    states: number;
    seed: number;
  };
}

/** Each part, and each two parts together: a call often needs two things to be there at once. */
const withPairs = (parts: string[]) =>
  parts.flatMap((part, at) => [part, ...parts.slice(at + 1).map((other) => `${part} & ${other}`)]);

/**
 * The places still to search. The one with the rarest part goes first, so no part of the app takes
 * all the time; then the one with the most pairs of parts not met yet (greedy pairwise coverage),
 * for almost every place has some new pair, and only their number tells two places apart.
 */
function createQueue() {
  const met = new Map<string, number>();
  const signs = new Set<string>();
  const waiting: { state: Explore.State; pairs: string[] }[] = [];
  const rarest = (all: string[]) => Math.min(...all.map((part) => met.get(part) ?? 0));
  const newIn = (all: string[]) => all.filter((part) => !met.has(part)).length;

  return {
    add: (state: Explore.State) => {
      const sign = state.parts.join();
      if (signs.has(sign)) return;
      signs.add(sign);
      waiting.push({ state, pairs: withPairs([...new Set(state.parts)]) });
    },
    take: () => {
      const ranked = waiting.map((each) => ({
        each,
        rare: rarest(each.state.parts),
        fresh: newIn(each.pairs),
        far: each.state.path.length,
      }));
      const [best] = ranked.toSorted(
        (a, b) => a.rare - b.rare || b.fresh - a.fresh || a.far - b.far,
      );
      if (!best) return undefined;

      waiting.splice(waiting.indexOf(best.each), 1);
      for (const part of best.each.pairs) met.set(part, (met.get(part) ?? 0) + 1);
      return best.each.state;
    },
  };
}

/**
 * Calls of every operation to try in one state. One that seldom changes something gets more tries,
 * as a fuzzer gives more time to what few runs reach (the power schedule of AFLFast).
 */
function createCaller({ inputs, people, seed }: Explore.Options) {
  const wins = new Map<string, number>();
  let searched = 0;
  let at = seed;

  /**
   * A call that names a person is also made by that person: an owner who takes away their own role
   * is rare by chance, and a check of rights is easy to forget for just that case.
   */
  const byTheNamed = (act: Act.Call) => {
    const texts = new Set(namesIn(act.input).map(({ text }) => text));
    const self = people.find((by) => by !== act.by && texts.has(by));
    return self === undefined ? [act] : [act, { ...act, by: self }];
  };

  return {
    won: (op: string) => wins.set(op, (wins.get(op) ?? 0) + 1),
    calls: async () => {
      searched++;
      const acts: Act.Call[] = [];
      for (const [op, input] of inputs) {
        const seldom = (wins.get(op) ?? 0) * 2 < searched;
        const calls = fc.record({ by: fc.constantFrom(...people), op: fc.constant(op), input });
        acts.push(...(await fc.sample(calls, { numRuns: seldom ? 12 : 3, seed: at++ })));
      }
      return acts.flatMap(byTheNamed);
    },
  };
}

/**
 * Walks the real app from its first state. In each state it tries calls of every operation. A call
 * that brings a state not seen yet gives the next place to search from, so deep states are reached
 * step by step and not by luck. Each call is held to the rules.
 */
export async function explore(stage: Stage, first: Shot, options: Explore.Options) {
  const { world } = stage;
  const rules = rulesOf(world, options);
  const queue = createQueue();
  const caller = createCaller(options);
  const states: Explore.State[] = [];
  const steps: Explore.Step[] = [];
  const broken = new Map<string, Act.Broken>(
    rules.inFirst(first).map((found) => [found.rule, { ...found, path: [] }]),
  );
  const placeOf = (shot: Shot, path: Act.Call[]): Explore.State => ({
    shot,
    path,
    parts: options.parts(rowsOf(world, shot)).toSorted(),
    can: new Map(),
  });

  const tryCall = async (state: Explore.State, act: Act.Call) => {
    const done = await stage.play(state.shot, act);
    const path = [...state.path, act];
    const changed = changedIn(world, done.from, done.to).length > 0;
    steps.push({ ...done, to: changed ? done.to : done.from, state });
    for (const { rule, what } of rules.inCall(done)) {
      const known = broken.get(rule);
      if (!known || path.length < known.path.length) broken.set(rule, { rule, what, path });
    }

    if (!changed) return;
    caller.won(act.op);
    state.can.set(act, marksOf(world, done.from, done.to));
    queue.add(placeOf(done.to, path));
  };

  queue.add(placeOf(first, []));
  for (let state = queue.take(); state; state = queue.take()) {
    states.push(state);
    for (const act of await caller.calls()) await tryCall(state, act);
    if (states.length >= options.states) break;
  }

  const short: Act.Broken[] = [];
  for (const each of broken.values()) short.push(await shorten(stage, rules, first, each));
  return { states, steps, broken: short };
}
