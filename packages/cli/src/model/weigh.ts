/* oxlint-disable eslint/complexity, tinker/body-steps -- a trial (2026-12-24): split these functions before it lands. */
import type { Explore } from "./explore";
import { rulesOf } from "./explore";
import { spreadBy } from "./spread";
import type { Twins, twinReadsOf, twinsOf } from "./twins";
import { learn } from "./twins";
import type { Views } from "./views";
import type { Shot } from "./world";

export declare namespace Weigh {
  /** Wakes one planted fault in the running app, and tells which of them a call reaches. */
  type Faults = { set: (id: number) => void; tap: (set: Set<number> | undefined) => void };
  type Result = {
    id: number;
    /** Calls tried with the fault awake. */
    tried: number;
    /** Calls that ended another way than with no fault. */
    moved: number;
    /** The rules that saw it, by their first word: `threw`, `says no`, `touches`, `always`, `model`. */
    by: Record<string, string>;
    /** One call that ended another way. */
    case?: { op: string; input: unknown; by: string; said: string; was: string; rows: boolean };
  };
}

const layer = (rule: string) => rule.split(/[: ]/)[0]!;

/**
 * Weighs the rules with planted faults. Each fault is tried on the calls of a walk that reach it.
 * A fault that moves no call has no effect that the walk can see; one that moves a call with no
 * rule broken is a hole in the rules.
 */
export async function weigh(
  options: Pick<Explore.Options, "world" | "always" | "judge" | "send"> & {
    faults: Weigh.Faults;
    steps: (Explore.Step & { reached: ReadonlySet<number> })[];
    /** Frees the database of a call that never ended. */
    free: () => Promise<void>;
    most?: number;
    limit?: number;
    /** The law of the twin (`twinsOf`). */
    twins?: ReturnType<typeof twinsOf>;
    /** States of the app whose rows stand beside, as other people's. */
    others?: Shot[];
    /** The law of the twin for the reads (`twinReadsOf`), at a few states. */
    reads?: { at: ReturnType<typeof twinReadsOf>; states: Shot[] };
    /** The open lists, looked at on a few calls: `steps` are the ones to try, `most` those per fault. */
    look?: {
      at: (from: Shot, act: Explore.Act, now: Shot) => Promise<Views.Told>;
      steps: Explore.Step[];
      most: number;
    };
  },
  ids: number[],
  told: (result: Weigh.Result) => void,
) {
  const {
    world,
    send,
    faults,
    steps,
    free,
    most = 40,
    limit = 3000,
    look,
    twins,
    reads,
    others = [],
  } = options;
  const rules = rulesOf(options);
  const noise: Twins.Noise = { columns: new Set(), fields: new Set() };
  let turn = 0;
  const known = new Map<Explore.Step, { said: string; broken: Set<string>; shot: Shot }>();
  let now: Shot = await world.read();

  const run = async ({ state, act }: Explore.Step) => {
    await world.put(state.shot, now);
    const late = Symbol("late");
    let timer: ReturnType<typeof setTimeout> | undefined;
    const asked = send(act);
    const got = await Promise.race([
      asked,
      new Promise((done) => (timer = setTimeout(done, limit, late))),
    ]);
    clearTimeout(timer);
    if (got === late) {
      await free();
      await asked;
    }
    const said = got === late ? { kind: "threw", reason: "no answer" } : got;
    now = await world.read();
    return { from: state.shot, act, said, to: now };
  };
  /** The same call beside a twin of the data; a call that never ends there is the rules' to see. */
  const beside = async (told: Twins.Told) => {
    if (!twins || Object(told.said).reason === "no answer") return [];
    const asked = twins(told, others[turn++ % others.length]!, now, noise);
    const got = await Promise.race([
      asked,
      new Promise<undefined>((done) => setTimeout(done, limit * 2)),
    ]);
    if (!got) {
      // It still writes until its connection is gone: the next call must not start before.
      await free();
      await asked.catch(() => undefined);
    }
    now = got ? got.now : await world.read();
    return got?.found ?? [];
  };
  const baseOf = async (step: Explore.Step) => {
    const before = known.get(step);
    if (before) return before;
    const [one, two] = [await run(step), await run(step)];
    learn(world, noise, { said: one.said, shot: one.to }, { said: two.said, shot: two.to });
    const broken = new Set([...rules(one), ...rules(two)].map(({ rule }) => rule));
    for (const { rule } of await beside(two)) broken.add(rule);
    // An answer with a random name in it is not compared.
    const same = JSON.stringify(one.said) === JSON.stringify(two.said);
    const base = { said: same ? JSON.stringify(two.said) : "", broken, shot: two.to };
    known.set(step, base);
    return base;
  };

  /** Each call with its open lists, with no fault awake: which faults it reaches, and what each list holds. */
  const looked: {
    step: Explore.Step;
    reached: Set<number>;
    views: Record<string, string>;
    broken: Set<string>;
  }[] = [];
  for (const step of look?.steps ?? []) {
    const reached = new Set<number>();
    faults.tap(reached);
    const told = await look!.at(step.state.shot, step.act, now);
    faults.tap(undefined);
    now = told.to;
    looked.push({
      step,
      reached,
      views: told.views,
      broken: new Set(told.broken.map(({ rule }) => rule)),
    });
  }

  // Calls that move a list first: they say the most.
  const still = ({ step }: (typeof looked)[number]) =>
    Number(world.exact(step.after) === world.exact(step.state.shot));
  looked.sort((one, two) => still(one) - still(two));

  /** What the reads reach, and what they break with no fault awake. */
  const read = { reached: new Set<number>(), broken: new Set<string>() };
  for (const state of reads?.states ?? []) {
    faults.tap(read.reached);
    const told = await reads!.at(state, others[turn++ % others.length]!, now);
    faults.tap(undefined);
    now = told.now;
    for (const { rule } of told.found) read.broken.add(rule);
  }

  for (const id of ids) {
    const reach = spreadBy(
      steps.filter(({ reached }) => reached.has(id) || id < 0),
      ({ act, said }) => `${act.op} ${String(Object(said).kind)} ${String(Object(said).reason)}`,
      most,
    );
    const result: Weigh.Result = { id, tried: 0, moved: 0, by: {} };
    for (const step of reach) {
      const base = await baseOf(step);
      faults.set(id);
      const told = await run(step);
      const odd = await beside(told);
      faults.set(-1);
      result.tried++;
      const said = JSON.stringify(told.said);
      const rows = world.exact(told.to, noise.columns) !== world.exact(base.shot, noise.columns);
      const moved = rows || (base.said !== "" && said !== base.said);
      if (moved) {
        result.moved++;
        result.case ??= {
          op: step.act.op,
          by: step.act.by,
          input: step.act.input,
          said: said.slice(0, 200),
          was: base.said.slice(0, 200),
          rows,
        };
      }
      for (const { rule, what } of [...rules(told), ...odd]) {
        if (!base.broken.has(rule)) result.by[layer(rule)] ??= `${rule}: ${what}`.slice(0, 200);
      }
    }
    for (const state of (read.reached.has(id) || id < 0) && reads ? reads.states : []) {
      faults.set(id);
      const got = await reads!.at(state, others[turn++ % others.length]!, now);
      faults.set(-1);
      result.tried++;
      now = got.now;
      for (const { rule, what } of got.found) {
        if (!read.broken.has(rule)) result.by.twin ??= `${rule}: ${what}`.slice(0, 200);
      }
    }
    const all = looked.filter(({ reached }) => reached.has(id) || id < 0);
    // A fault in code that every call passes needs each operation once.
    const ops = new Set(all.map(({ step }) => step.act.op)).size;
    const near = spreadBy(all, ({ step }) => step.act.op, look ? Math.max(look.most, ops) : 0);
    for (const { step, views, broken } of near) {
      faults.set(id);
      const late = Symbol("late");
      const got = await Promise.race([
        look!.at(step.state.shot, step.act, now).catch((error: unknown) => String(error)),
        new Promise<symbol>((done) => setTimeout(done, 15_000, late)),
      ]);
      faults.set(-1);
      result.tried++;
      if (typeof got !== "object") {
        if (got === late) await free();
        now = await world.read();
        result.moved++;
        result.by.threw ??= `a list cannot be read: ${String(got)}`.slice(0, 200);
        // A list that stays silent does so for every call, and each wait is long.
        if (got === late) break;
        continue;
      }
      now = got.to;
      const other = Object.keys(views).find(
        (name) => timeless(views[name]!) !== timeless(got.views[name]!),
      );
      if (other) {
        result.moved++;
        result.case ??= {
          op: step.act.op,
          by: step.act.by,
          input: step.act.input,
          said: `${other}: ${got.views[other]!.slice(0, 200)}`,
          was: views[other]!.slice(0, 200),
          rows: false,
        };
      }
      for (const { rule, what } of got.broken) {
        if (!broken.has(rule)) result.by[layer(rule)] ??= `${rule}: ${what}`.slice(0, 200);
      }
    }
    told(result);
  }
}

/** A list with its times and its random names hidden. */
const timeless = (text: string) =>
  text
    .replaceAll(/\d{4}-\d\d-\d\d[T ]\d\d:\d\d:\d\d(\.\d+)?(Z|\+[\d:]+)?/g, "time")
    .replaceAll(/\d{13}\.[0-9a-f]{8}/g, "name");

/** The fewest items, near enough, that have every mark between them: the one with the most new marks first. */
export function coverBy<Item>(items: Item[], marks: (item: Item) => string[]) {
  const left = new Set(items.flatMap(marks));
  const taken: Item[] = [];
  const news = (item: Item) => new Set(marks(item).filter((mark) => left.has(mark))).size;
  while (left.size) {
    const best = items.reduce((one, two) => (news(two) > news(one) ? two : one));
    taken.push(best);
    for (const mark of marks(best)) left.delete(mark);
  }
  return taken;
}
