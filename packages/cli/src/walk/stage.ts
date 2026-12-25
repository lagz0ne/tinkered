import type { Gate } from "./gate";
import { type Shot, type World, isPlain } from "./world";

export declare namespace Act {
  /** One call: the operation, its input, and the person who makes it. */
  type Call = { by: string; op: string; input: unknown };
  /** Makes a call on the real app. It never throws: a call that failed says `threw` or `refused`. */
  type Send = (act: Call) => Promise<unknown>;
  type Done = { from: Shot; act: Call; said: unknown; to: Shot };
  /** A rule that broke, what was wrong, and the calls that lead there from the start. */
  type Broken = { rule: string; what: string; path: Call[] };
}

/** Puts the app in a place, makes calls there, and reads what they left. */
export type Stage = ReturnType<typeof createStage>;

/** `now` is what the database holds: nothing else may write to it while the walk runs. */
export function createStage(world: World.Handle, send: Act.Send, now: Shot) {
  const settle = async () => (now = await world.read());

  return {
    world,
    put: async (to: Shot) => {
      await world.put(to, now);
      now = to;
    },
    async play(from: Shot, act: Act.Call): Promise<Act.Done> {
      await this.put(from);
      const said = await send(act);
      return { from, act, said, to: await settle() };
    },
    /** Two calls at once, under one cut. */
    async race(gate: Gate.Handle, from: Shot, acts: Act.Call[], cut: Gate.Cut, limit: number) {
      await this.put(from);
      const works = acts.map((act) => () => send(act));
      const ran = await gate.run(works, cut, limit);
      return { ...ran, shot: await settle() };
    },
    /** The same calls one after the other, each to its end. */
    async inOrder(gate: Gate.Handle, from: Shot, acts: Act.Call[], order: number[], limit: number) {
      await this.put(from);
      const said: unknown[] = [];
      const steps: Gate.Step[] = [];
      for (const call of order) {
        const cut = { first: 0, after: Infinity };
        const ran = await gate.run([() => send(acts[call])], cut, limit);
        said[call] = ran.said[0];
        steps.push(...ran.steps.map(({ sql }) => ({ call, sql })));
      }
      return { said, steps, shot: await settle() };
    },
  };
}

/** Bytes and files say nothing as JSON: they show as what they are. */
function show(this: unknown, _key: string, value: unknown) {
  if (value instanceof File) return `file ${value.name}, ${value.size} bytes`;
  if (value instanceof Blob) return `${value.size} bytes`;
  if (typeof value === "bigint") return `${value}n`;
  return ArrayBuffer.isView(value) ? `${value.byteLength} bytes` : value;
}

/** Whether JSON has no text for a value, or takes it for `null`. */
const isLostInJson = (value: unknown) =>
  value === undefined ||
  typeof value === "bigint" ||
  (typeof value === "number" && !Number.isFinite(value));

const hasOwnClass = (value: unknown): value is object =>
  typeof value === "object" && value !== null && !Array.isArray(value) && !isPlain(value);

/**
 * Names calls, so that two have one name only when they are the same call. JSON alone takes some
 * values for others: a file, a list of bytes and a `Map` are all `{}` to it, so an object with a
 * class of its own gets a number.
 */
export function createCallNames() {
  const numbers = new Map<object, number>();
  const nameOf = (_key: string, value: unknown) => {
    if (isLostInJson(value)) return { [typeof value]: String(value) };
    if (!hasOwnClass(value)) return value;

    const number = numbers.get(value) ?? numbers.size;
    numbers.set(value, number);
    return { object: number };
  };
  return (act: Act.Call) => JSON.stringify(act, nameOf);
}

export const actText = ({ by, op, input }: Act.Call) =>
  `${by}: ${op} ${JSON.stringify(input, show) ?? ""}`.trimEnd();

/** Each value in a call, with the field it stands in. */
export function namesIn(value: unknown, field = ""): { field: string; text: string }[] {
  if (Array.isArray(value)) return value.flatMap((each) => namesIn(each, field));
  if (typeof value === "object" && value !== null) {
    return Object.entries(value).flatMap(([key, each]) => namesIn(each, key));
  }

  const names = typeof value === "number" || (typeof value === "string" && value !== "");
  return names ? [{ field, text: String(value) }] : [];
}

/**
 * An answer that says that nothing was done: a refusal, or a list with one line for each thing
 * asked for, where every line says no.
 */
export function saysNo(said: unknown): boolean {
  if (typeof said !== "object" || said === null) return false;
  if ("kind" in said) return ["failed", "refused", "threw"].includes(String(said.kind));

  const lines = Object.values(said).find((each) => Array.isArray(each) && each.length > 0);
  return (
    Array.isArray(lines) && lines.every((line) => Object(line).success === false || saysNo(line))
  );
}
