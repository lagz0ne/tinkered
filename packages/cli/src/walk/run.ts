import type { Operation } from "@tinkered/core";
import type * as fc from "fast-check";

import { raise } from "@/errors";

import { besideOthers } from "./beside";
import { type Crew, agree, alone, shareOut } from "./crew";
import { explore } from "./explore";
import { type Orders, createRaces } from "./orders";
import { pairsOf } from "./places";
import { type Rules, rulesOf } from "./rules";
import { shorten } from "./shorten";
import { type Act, actText, createStage } from "./stage";
import { type Values, inputsOf } from "./values";
import { type Rows, type Shot, type World, mapLeaves, rowsOf, timeKey } from "./world";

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
  /** What the file of `tinker walk` gets: which lane it is, from 0. Each lane has its own rows. */
  type Lane = { lane: number };
  /** What that file gives back: the walk, how two calls run at once, and how the app stops. */
  type App = Options & {
    atOnce?: Partial<Orders.Options> & Pick<AtOnce, "only">;
    close?: () => unknown;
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

const brokenText = ({ rule, what, path }: Act.Broken) =>
  [rule, `  ${what}`, ...path.map((act) => `  ${actText(act)}`)].join("\n");

/** The rows of a database as texts, with no time in them: each lane made its own a moment apart. */
const rowTexts = (world: World.Schema, shot: Shot) =>
  Object.entries(rowsOf(world, shot)).flatMap(([table, rows]) =>
    rows.map((row) => {
      const isTime = (key: string) => timeKey.test(key) || world.facts[table][key]?.time;
      const still = mapLeaves(row, (each, key) => (isTime(key) ? "a time" : each));
      return `${table} ${JSON.stringify(still)}`;
    }),
  );

/** Makes the walk: what it found, and what tries two calls at once in the states it met. */
export async function runWalk(options: Walk.Options, crew: Crew.Handle = alone) {
  const { world, people, values = {} } = options;
  const { states = 60, beside = 1500, seed = 1, everyone = () => false } = options;
  const operations = operationsIn(options);
  const inputs = new Map<string, fc.Arbitrary<unknown>>();
  for (const [name, { input }] of Object.entries(operations)) {
    inputs.set(name, await inputsOf(name, input, values));
  }
  const send: Act.Send = async ({ by, op, input }) => {
    try {
      return await people[by].run(operations[op], { input });
    } catch (error) {
      return failureOf(error);
    }
  };

  const own = await world.read();
  const stage = createStage(world, send, own);
  const names = Object.keys(people);
  await agree(crew, "have other people or operations", () => [...names, ...inputs.keys()]);
  await agree(crew, "start from other rows", () => rowTexts(world, own));
  const [first] = await crew.trade(own);

  const rules = rulesOf(world, options);
  const how = { ...options, inputs, people: names, states, seed };
  const walked = await explore(stage, rules, first, crew, how);
  const odd = await besideOthers(stage, walked, crew, { most: beside, everyone });
  const short = await shareOut(crew, walked.broken, async (each) =>
    brokenText(await shorten(stage, rules, first, each)),
  );
  await stage.put(own);

  const changed = new Set(walked.steps.filter((step) => step.changed).map(({ act }) => act.op));
  const said = (op: string) => walked.steps.find(({ act }) => act.op === op)?.said;
  const found = {
    broken: [...short, ...odd.map(brokenText)],
    never: Object.keys(operations)
      .filter((op) => !changed.has(op))
      .map((op) => `${op}: ${said(op) ?? "no answer"}`),
    empty: world.tables.filter((table) =>
      walked.states.every(({ shot }) => shot.tables[table] === "[]"),
    ),
    states: walked.states.length,
    calls: walked.steps.length,
  };

  const places = pairsOf(walked.states);
  return {
    found,
    /** Each two calls that did something in one state, by their names. */
    pairs: [...places.keys()],
    /** What tries one pair, by its name. */
    racesOf: ({ places: most = 3, logs = [], limit = 10_000 }: Partial<Orders.Options>) => {
      if (!world.gate) {
        return raise("NoGate", { reason: "two calls at once need `pgWorld` with a `url`" });
      }
      const race = createRaces(stage, world.gate, { places: most, logs, limit });
      return (pair: string) => race(pair, places.get(pair) ?? []);
    },
    /** Puts the first rows back. */
    putBack: () => stage.put(own),
  };
}
