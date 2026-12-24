import type { Operation } from "@tinkered/core";

import { raise } from "@/errors";

import { besideOthers } from "./beside";
import { explore } from "./explore";
import { type Orders, badText, causesOf, createRaces } from "./orders";
import { pairsOf } from "./places";
import type { Rules } from "./rules";
import { type Act, actText, createStage } from "./stage";
import { type Values, inputsOf } from "./values";
import { type Rows, type World, changedIn } from "./world";

export { pgWorld } from "./pg-world";
export { sqliteWorld } from "./sqlite-world";
export type { PgWorld } from "./pg-world";
export type { SqliteWorld } from "./sqlite-world";
export type { Rows, World } from "./world";

type AnyOperation = Operation.Handle<unknown, unknown>;

/** Who runs an operation for a person: their scope, or their session. */
type Caller = { run: (operation: AnyOperation, call: { input: unknown }) => unknown };

export declare namespace Walk {
  type Call = Act.Call;
  type Fields = Values.Fields;
  type Always = Rules.Always;
  type Judge = Rules.Judge;
  type Options = Rules.Own & {
    /** The app's database, from `pgWorld` or `sqliteWorld`, with the rows the walk starts from. */
    world: World.Handle;
    /** Who makes the calls: what the rows call each person, and that person's scope. */
    people: Record<string, Caller>;
    /** What they call: an `rpc` definition, or any object that holds operations. */
    operations: readonly object[];
    /** The parts that tell one state from another, each a short text: a status, a count. */
    parts: (rows: Rows) => string[];
    /** Values for the fields a schema says too little of. */
    values?: Fields;
    /** Operations left out, each with its reason. */
    leave?: Record<string, string>;
    /** Whether an answer is about everyone, such as a count of all: only its writes are held. */
    everyone?: (act: Call) => boolean;
    /** The most states to search from (60). */
    states?: number;
    /** The most calls to make again beside other people's rows (1500). */
    beside?: number;
    /** Another number walks another way (1). */
    seed?: number;
  };
  type AtOnce = Partial<Orders.Options> & {
    /** One lane of many: `[0, 4]` takes the first quarter of the pairs. */
    lane?: readonly [at: number, of: number];
    /** Which pairs to try, by their name: `"pr.approve | pr.reject"`. */
    only?: (pair: string) => boolean;
  };
  type Found = {
    /** Each broken rule, with the shortest way to it. */
    broken: string[];
    /** Operations that changed nothing in any state: the rules saw no write of theirs. */
    never: string[];
    /** Tables with no row in any state: no rule can speak for them. */
    empty: string[];
    states: number;
    calls: number;
    /** Runs each two calls at once, in every order of their statements around one cut. */
    atOnce: (options?: AtOnce) => Promise<string[]>;
  };
}

const isOperation = (each: unknown): each is AnyOperation =>
  typeof Object(each).run === "function" && typeof Object(each).label === "string";

/** Every operation of an `rpc` definition by its address, or of a plain object by its label. */
function operationsOf(from: object): [string, AnyOperation][] {
  const { contracts } = Object(from);
  return Object.entries(from).flatMap(([name, each]) => {
    if (!isOperation(each) || (contracts && !(name in contracts))) return [];
    return [[contracts ? name : each.label, each]];
  });
}

/** The operations to call, by name; two that share a name would hide one of them. */
function operationsIn({ operations, leave = {} }: Walk.Options) {
  const all: Record<string, AnyOperation> = {};
  for (const [name, each] of operations.flatMap(operationsOf)) {
    if (name in all && all[name] !== each) {
      return raise("SameName", { reason: `two operations have the name "${name}"` });
    }
    if (!(name in leave)) all[name] = each;
  }
  return all;
}

/** A call that failed, as the answer it is: refused by the app, or a raw error. */
function failureOf(error: unknown) {
  let deep = Object(error);
  while (deep.cause) deep = Object(deep.cause);
  const kind = Object(error).fault === "refused" ? "refused" : "threw";
  return { kind, reason: String(deep.message ?? deep) };
}

const withDefaults = ({
  places = 3,
  logs = [],
  limit = 10_000,
  lane = [0, 1],
  only = () => true,
}: Walk.AtOnce): Required<Walk.AtOnce> => ({ places, logs, limit, lane, only });

const brokenText = ({ rule, what, path }: Act.Broken) =>
  [rule, `  ${what}`, ...path.map((act) => `  ${actText(act)}`)].join("\n");

/**
 * Walks the states an app can reach, by real calls of its people on its real database, and holds
 * each call to its rules. The calls come from the operations' own schemas, so a new operation
 * joins with no line of test. A few rules hold for any app; `always` and `judge` add the app's own.
 */
export async function walk(options: Walk.Options): Promise<Walk.Found> {
  const { world, people, values = {} } = options;
  const { states = 60, beside = 1500, seed = 1, everyone = () => false } = options;
  const operations = operationsIn(options);
  const inputs = new Map(
    Object.entries(operations).map(([name, { input }]) => [name, inputsOf(name, input, values)]),
  );
  const send: Act.Send = async ({ by, op, input }) => {
    try {
      return await people[by].run(operations[op], { input });
    } catch (error) {
      return failureOf(error);
    }
  };

  const first = await world.read();
  const stage = createStage(world, send, first);
  const names = Object.keys(people);
  const found = await explore(stage, first, { ...options, inputs, people: names, states, seed });
  const odd = await besideOthers(stage, found, { most: beside, everyone });
  await stage.put(first);

  const changed = new Set(
    found.steps
      .filter(({ from, to }) => changedIn(world, from, to).length)
      .map(({ act }) => act.op),
  );
  const said = (op: string) => found.steps.find(({ act }) => act.op === op)?.said;
  return {
    broken: [...found.broken, ...odd].map(brokenText),
    never: Object.keys(operations)
      .filter((op) => !changed.has(op))
      .map((op) => `${op}: ${JSON.stringify(said(op))?.slice(0, 80) ?? "no answer"}`),
    empty: world.tables.filter((table) =>
      found.states.every(({ shot }) => shot.tables[table] === "[]"),
    ),
    states: found.states.length,
    calls: found.steps.length,
    atOnce: async (how = {}) => {
      const { places, logs, limit, only, lane } = withDefaults(how);
      const [at, of] = lane;
      if (!world.gate) {
        return raise("NoGate", { reason: "two calls at once need `pgWorld` with a `url`" });
      }

      const race = createRaces(stage, world.gate, { places, logs, limit });
      const pairs = [...pairsOf(found.states)].filter(([pair]) => only(pair));
      const bad: Orders.Bad[] = [];
      for (const [pair, all] of pairs.filter((_, nth) => nth % of === at)) {
        bad.push(...(await race(pair, all)));
      }
      await stage.put(first);

      return causesOf(bad).map(({ cause, pairs }) =>
        [`${cause}, in ${pairs.map(({ pair }) => pair).join(", ")}`, badText(pairs[0])].join("\n"),
      );
    },
  };
}
