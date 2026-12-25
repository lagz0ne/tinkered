import { type Crew, shareOut } from "./crew";
import type { Explore } from "./explore";
import { placeOthers, takeOthers } from "./others";
import { type Shape, answerText, learn, shapeOf } from "./shape";
import { coverBy, spreadBy } from "./spread";
import type { Act, Stage } from "./stage";
import type { Shot } from "./world";

export declare namespace Beside {
  type Options = {
    /** The most calls to make again. */
    most: number;
    /** Whether an answer is about everyone, such as a count of all: only its writes are held. */
    everyone: (act: Act.Call) => boolean;
  };
}

/** The first row that only one of two lists has. */
const onlyIn = (some: string[], other: string[]) =>
  some.find((row) => !other.includes(row))?.slice(0, 240) ?? "no such row";

/**
 * Other people's data beside mine changes nothing. The same call, made again with the rows of
 * another state beside it, gives the same answer, leaves the same rows, and touches none of the
 * others. It sees what a small database hides: a lost `where`, and a read that takes the first row.
 */
function createLaw(stage: Stage, everyone: Beside.Options["everyone"]) {
  const { world } = stage;
  const noise: Shape.Noise = { columns: new Set(), fields: new Set() };
  const endOf = ({ act, said, to }: Act.Done): Shape.End => ({
    ops: [act.op],
    said: [said],
    shot: to,
  });

  const differs = (act: Act.Call, alone: Act.Done, beside: Act.Done) => {
    const [a, b] = [alone, beside].map(({ said }) => answerText(act.op, said, noise));
    if (a !== b && !everyone(act)) {
      const what = `${a} alone, ${b} beside others`;
      return { rule: `answers another thing beside others: ${act.op}`, what };
    }

    const [mine, theirs] = [alone, beside].map(({ to }) => shapeOf(world, to, noise));
    const table = world.tables.find((each) => mine[each].join() !== theirs[each].join());
    if (!table) return undefined;
    const [one, two] = [onlyIn(mine[table], theirs[table]), onlyIn(theirs[table], mine[table])];
    const what = `${table}: ${one} alone, ${two} beside others`;
    return { rule: `leaves other rows beside others: ${act.op}`, what };
  };

  return async (alone: Act.Done, other: Shot) => {
    const { from, act } = alone;
    const placed = placeOthers(world, from, other);
    const ran = await stage.play(placed.shot, act);
    const { own, touched } = takeOthers(world, ran.to, placed.others);
    if (touched.length) return { rule: `changes a row of others: ${act.op}`, what: touched[0] };
    const beside = { ...ran, to: own };
    if (!differs(act, alone, beside)) return undefined;

    /** It may be a clock or a random name that no run gives twice: a second run alone tells. */
    learn(world, noise, endOf(alone), endOf(await stage.play(from, act)));
    return differs(act, alone, beside);
  };
}

/**
 * Makes some of the walk's calls again beside other people's rows, each kind of answer in turn.
 * The shortest way to each broken rule is the one it gives.
 */
export async function besideOthers(
  stage: Stage,
  { states, steps }: { states: Explore.State[]; steps: Explore.Step[] },
  crew: Crew.Handle,
  { most, everyone }: Beside.Options,
) {
  const law = createLaw(stage, everyone);
  const cover = coverBy(states, ({ parts }) => parts);
  const others = cover.length ? cover : states;
  const some = spreadBy(steps, ({ act, kind }) => `${act.op} ${kind}`, most);
  const broken = new Map<string, Act.Broken>();

  /** Each call once, then each once more beside the next state, for as long as calls are left. */
  const works = others
    .flatMap((_, turn) =>
      some.map((step, at) => ({ step, other: others[(at + turn) % others.length].shot })),
    )
    .slice(0, most);
  /** The lane that made a call has all that came of it, so it makes that call again. */
  const all = await shareOut(
    crew,
    works,
    async ({ step: { done }, other }) =>
      [done && (await law(done, other))].filter((each) => each !== undefined),
    ({ step }) => step.lane,
  );
  for (const [at, found] of all.entries()) {
    const { state, act } = works[at].step;
    const path = [...state.path, act];
    for (const { rule, what } of found) {
      const known = broken.get(rule);
      if (!known || path.length < known.path.length) broken.set(rule, { rule, what, path });
    }
  }
  return [...broken.values()];
}
