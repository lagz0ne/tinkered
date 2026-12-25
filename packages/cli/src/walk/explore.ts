import * as fc from "fast-check";

import { type Crew, agree, shareOut } from "./crew";
import { marksOf } from "./marks";
import { type Rules, rulesOf } from "./rules";
import { type Act, type Stage, actText, createCallNames, namesIn } from "./stage";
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
  /** A call that was made. Only the lane that made it has `done`, all there is to know of it. */
  type Step = Tried & { act: Act.Call; state: State; lane: number; done?: Act.Done };
  /** What came of a call, as one lane tells the others. */
  type Tried = {
    kind: string;
    /** The start of the answer, as text. */
    said: string | undefined;
    changed: boolean;
    marks: string[];
    found: Rules.Found[];
    /** The rows after it, when they are a place that no lane knew. */
    to?: Shot;
  };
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
    knows: (parts: string[]) => signs.has(parts.join()),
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
  const nameOf = createCallNames();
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
      /** The state is put back before each call: the same call again would show nothing more. */
      const all = new Map(acts.flatMap(byTheNamed).map((act) => [nameOf(act), act]));
      return [...all.values()];
    },
  };
}

/**
 * Walks the real app from its first state. In each state it tries calls of every operation. A call
 * that brings a state not seen yet gives the next place to search from, so deep states are reached
 * step by step and not by luck. Each call is held to the rules. The lanes share the calls of one
 * state, for none of them hangs on another, and go on to the next state together.
 */
export async function explore(
  stage: Stage,
  rules: ReturnType<typeof rulesOf>,
  first: Shot,
  crew: Crew.Handle,
  options: Explore.Options,
) {
  const { world } = stage;
  const queue = createQueue();
  const caller = createCaller(options);
  const states: Explore.State[] = [];
  const steps: Explore.Step[] = [];
  const broken = new Map<string, Act.Broken>(
    rules.inFirst(first).map((found) => [found.rule, { ...found, path: [] }]),
  );
  const partsOf = (shot: Shot) => options.parts(rowsOf(world, shot)).toSorted();
  const placeOf = (shot: Shot, path: Act.Call[]): Explore.State => ({
    shot,
    path,
    parts: partsOf(shot),
    can: new Map(),
  });

  /** All that is known of a call before the lanes tell each other. */
  const factsOf = (done: Act.Done): Explore.Tried => {
    const { from, said, to } = done;
    const changed = changedIn(world, from, to).length > 0;
    return {
      kind: String(Object(said).kind),
      said: JSON.stringify(said)?.slice(0, 80),
      changed,
      marks: changed ? [...marksOf(world, from, to)] : [],
      found: rules.inCall(done),
      ...(changed && !queue.knows(partsOf(to)) ? { to } : {}),
    };
  };
  const take = (step: Explore.Step) => {
    const { act, state, found, changed, marks, to } = step;
    const path = [...state.path, act];
    steps.push(step);
    for (const { rule, what } of found) {
      const known = broken.get(rule);
      if (!known || path.length < known.path.length) broken.set(rule, { rule, what, path });
    }

    if (!changed) return;
    caller.won(act.op);
    state.can.set(act, new Set(marks));
    if (to) queue.add(placeOf(to, path));
  };

  queue.add(placeOf(first, []));
  for (let state = queue.take(); state; state = queue.take()) {
    const here = state;
    states.push(here);
    const acts = await caller.calls();
    await agree(crew, "make other calls", () => acts.map(actText));

    const made = new Map<Act.Call, Act.Done>();
    const tried = await shareOut(crew, acts, async (act) => {
      const done = await stage.play(here.shot, act);
      made.set(act, done);
      return factsOf(done);
    });
    for (const [nth, act] of acts.entries()) {
      take({ ...tried[nth], act, state: here, lane: nth % crew.of, done: made.get(act) });
    }
    if (states.length >= options.states) break;
  }
  return { states, steps, broken: [...broken.values()] };
}
