import type { Gate } from "./gate";
import { type Place, placesOf } from "./places";
import { type Shape, answerText, learn, shapeOf } from "./shape";
import { type Act, type Stage, actText, saysNo } from "./stage";
import { type Touches, matters, meet, touchesOf } from "./touches";
import { opens } from "./wire";

export declare namespace Orders {
  /**
   * `mixed`: an end that no order gives. `threw`: a call failed that fails in no order. `stuck`:
   * the calls did not end. `log` and `refused` are honest: the end differs only in a history, or
   * one call said no and wrote nothing.
   */
  type Kind = "mixed" | "threw" | "stuck" | "log" | "refused";
  type Bad = {
    pair: string;
    kind: Kind;
    place: Place;
    cut: Gate.Cut;
    /** What differs from the nearest order, by table. */
    differs: string[];
  };
  /** A call, such as `mixed: pr.approve`, and the pairs that go wrong with it. */
  type Cause = { cause: string; pairs: Bad[] };
  type Options = {
    /** The places each pair is tried at. */
    places: number;
    /** Tables that only keep a history. */
    logs: string[];
  };
}

type Run = Shape.End & { steps: Gate.Step[] };
type Look = { size: number; said: string[]; rows: Record<string, string[]>; text: string };

/** Sees each run as its answers and rows with no noise, kept until more noise is known. */
function createLooks({ world }: Stage) {
  const noise: Shape.Noise = { columns: new Set(), fields: new Set() };
  const seen = new WeakMap<Run, Look>();

  return {
    learn: (one: Run, two: Run) => learn(world, noise, one, two),
    of: (run: Run) => {
      const size = noise.columns.size + noise.fields.size;
      const known = seen.get(run);
      if (known?.size === size) return known;

      const said = run.ops.map((op, call) => answerText(op, run.said[call], noise));
      const rows = shapeOf(world, run.shot, noise);
      const look = { size, said, rows, text: JSON.stringify([said, rows]) };
      seen.set(run, look);
      return look;
    },
  };
}

/** What two ends do not have alike: an answer, or the rows of a table. */
function apart(one: Look, two: Look) {
  const said = one.said.flatMap((each, call) =>
    each === two.said[call] ? [] : [`answer ${call + 1}: ${each}, not ${two.said[call]}`],
  );
  const rows = Object.entries(one.rows).flatMap(([table, has]) => {
    const wants = two.rows[table];
    if (has.join() === wants.join()) return [];
    const more = has.filter((row) => !wants.includes(row)).join(" ") || `${has.length} rows`;
    const less = wants.filter((row) => !has.includes(row)).join(" ") || `${wants.length} rows`;
    return [`${table}: ${more}, not ${less}`];
  });
  return [...said, ...rows];
}

/**
 * Two calls at once must end as one after the other. It takes a state where both do something,
 * cuts the first call at each of its statements, and runs the second one there. The end is right
 * when it is the end of "A then B" or of "B then A", so nobody writes what the right end is.
 */
export function createRaces(stage: Stage, gate: Gate.Handle, { places, logs }: Orders.Options) {
  const { world } = stage;
  const looks = createLooks(stage);
  const inOrder = async ({ state }: Place, acts: Act.Call[], order: number[]): Promise<Run> => ({
    ...(await stage.inOrder(gate, state.shot, acts, order)),
    ops: acts.map(({ op }) => op),
  });
  const bothOrders = async (place: Place) => [
    await inOrder(place, place.acts, [0, 1]),
    await inOrder(place, place.acts, [1, 0]),
  ];

  const kindOf = async (place: Place, run: Run, differs: string[]) => {
    if (run.said.some((each) => Object(each).kind === "threw")) return "threw";
    if (differs.every((each) => logs.some((table) => each.startsWith(`${table}:`)))) return "log";
    const no = run.said.findIndex(saysNo);
    if (no < 0) return "mixed";

    const alone = await inOrder(place, [place.acts[1 - no]], [0]);
    const same = JSON.stringify(looks.of(alone).rows) === JSON.stringify(looks.of(run).rows);
    return same ? "refused" : "mixed";
  };

  return async (pair: string, all: Place[]) => {
    const bad: Orders.Bad[] = [];

    /** Tries one place; it says whether the two calls meet there at all. */
    const tryPlace = async (place: Place) => {
      let orders = await bothOrders(place);
      const steps = orders.flatMap((order) => order.steps);
      const touches = place.acts.map((_, call): Touches => {
        const mine = steps.filter((step) => step.call === call);
        return touchesOf(
          mine.map(({ sql }) => sql),
          world.tables,
        );
      });
      if (!meet(touches[0], touches[1], world.unique)) return false;

      const again = async () => {
        const next = await bothOrders(place);
        for (const [at, order] of orders.entries()) looks.learn(order, next[at]);
        orders = next;
      };
      const isGood = (run: Run) =>
        orders.some((order) => looks.of(order).text === looks.of(run).text);
      const judge = async (cut: Gate.Cut, run: Run) => {
        /** The clock moved since the two orders ran: they run again before this counts. */
        if (!isGood(run)) await again();
        if (isGood(run)) return;

        const [differs] = orders
          .map((order) => apart(looks.of(run), looks.of(order)))
          .toSorted((one, two) => one.length - two.length);
        bad.push({ pair, kind: await kindOf(place, run, differs), place, cut, differs });
      };

      await again();
      for (const first of [0, 1]) {
        const mine = orders[first].steps.filter(({ call, sql }) => call === first && !opens(sql));
        /** A cut after a statement that the other call does not meet ends as the cut before it. */
        const same = (after: number) =>
          after <= mine.length && !matters(mine[after - 1].sql, touches[1 - first], world.tables);
        for (let after = 1, more = true; more; after++) {
          if (same(after)) continue;
          const cut = { first, after };
          const ran = await stage.race(gate, place.state.shot, place.acts, cut);
          if (ran.stuck) bad.push({ pair, kind: "stuck", place, cut, differs: [] });
          else await judge(cut, { ...ran, ops: place.acts.map(({ op }) => op) });
          more = ran.cut && !ran.stuck;
        }
      }
      return true;
    };

    let met = 0;
    for (const place of placesOf(all, 4 * places)) {
      if (met < places && (await tryPlace(place))) met++;
    }
    return shortest(bad);
  };
}

/** One bad end of each kind: the one with the shortest way to it. */
function shortest(bad: Orders.Bad[]) {
  const far = ({ place }: Orders.Bad) => place.state.path.length;
  const sorted = bad.toSorted((one, two) => far(one) - far(two));
  return sorted.filter(({ kind }, at) => sorted.findIndex((each) => each.kind === kind) === at);
}

/** The bad ends put together by the call they share, the call in most pairs first. */
export function causesOf(bad: Orders.Bad[]): Orders.Cause[] {
  const by = new Map<string, Orders.Bad[]>();
  for (const each of bad) {
    for (const op of new Set(each.place.acts.map((act) => act.op))) {
      const cause = `${each.kind}: ${op}`;
      by.set(cause, [...(by.get(cause) ?? []), each]);
    }
  }
  const [most] = [...by].toSorted(([, one], [, two]) => two.length - one.length);
  if (!most) return [];

  const [cause, pairs] = most;
  return [{ cause, pairs }, ...causesOf(bad.filter((each) => !pairs.includes(each)))];
}

/** One bad end as lines a person can follow: the two calls, the cut, and the way there. */
export function badText({ place: { state, acts }, cut, differs }: Orders.Bad) {
  return [
    `  ${actText(acts[cut.first])}`,
    `  ${actText(acts[1 - cut.first])}, after ${cut.after} statements of the first`,
    `  from: ${state.path.map(actText).join("; ") || "the start"}`,
    ...differs.slice(0, 2).map((each) => `  ${each.slice(0, 300)}`),
  ].join("\n");
}
