/* oxlint-disable eslint/complexity, tinker/body-steps -- a trial (2026-12-24): split these functions before it lands. */
import type { Explore } from "./explore";
import type { World, Shot, Twin } from "./world";
import { far } from "./world";

export declare namespace Twins {
  /** What no two runs give alike: a clock, a random name. */
  type Noise = { columns: Set<string>; fields: Set<string> };
  type End = { said: unknown; shot: Shot };
  type Told = { from: Shot; act: Explore.Act; said: unknown; to: Shot };
  type Options = Pick<Explore.Options, "world" | "send"> &
    Twin & {
      /** Calls whose answer is about everyone, such as a count of all: only their writes are held. */
      everyone?: (act: Explore.Act) => boolean;
    };
}

/**
 * The law of the twin: other people's data beside mine changes nothing. The same call, made again
 * with the rows of another state beside it, gives the same answer, leaves the same rows, and
 * touches none of the others. It needs no rule of the app's own, and it sees what a small
 * database hides: a lost or wrong `where`, and a read that takes the first row there is.
 */
export function twinsOf({ world, send, everyone, ...apart }: Twins.Options) {
  const compare = (act: Explore.Act, one: Twins.End, two: Twins.End, noise: Twins.Noise) => {
    const [a, b] = [one, two].map(({ said }) =>
      JSON.stringify(steady(world.plain(said), noise.fields)),
    );
    if (a !== b && !everyone?.(act)) {
      return {
        rule: `twin: ${act.op} answers another thing`,
        what: `${a} alone, ${b} beside others`,
      };
    }
    const [mine, theirs] = [
      world.shape(one.shot, noise.columns),
      world.shape(two.shot, noise.columns),
    ];
    const table = world.tables.find((each) => mine[each]!.join() !== theirs[each]!.join());
    if (!table) return undefined;
    const only = (some: string[], other: string[]) =>
      some.find((row) => !other.includes(row))?.slice(0, 240) ?? "no such row";
    const [x, y] = [only(mine[table]!, theirs[table]!), only(theirs[table]!, mine[table]!)];
    return {
      rule: `twin: ${act.op} leaves other rows`,
      what: `${table}: ${x} alone, ${y} beside others`,
    };
  };
  return async (
    { from, act, said, to }: Twins.Told,
    other: Shot,
    now: Shot,
    noise: Twins.Noise,
  ) => {
    const { shot, twins } = world.twin(from, other, apart);
    await world.put(shot, now);
    const again = await send(act);
    let after = await world.read();
    const { own, touched } = world.apart(after, twins);
    if (touched[0]) {
      return {
        found: [{ rule: `twin: ${act.op} changes a row of others`, what: touched[0] }],
        now: after,
      };
    }
    if (!compare(act, { said, shot: to }, { said: again, shot: own }, noise)) {
      return { found: [], now: after };
    }

    // It may be a clock or a random name that no run gives twice: a second run alone tells.
    await world.put(from, after);
    const second = await send(act);
    after = await world.read();
    learn(world, noise, { said, shot: to }, { said: second, shot: after });
    const bad = compare(act, { said, shot: to }, { said: again, shot: own }, noise);
    return { found: bad ? [bad] : [], now: after };
  };
}

/** Adds what two runs of one call from one place give in two ways. */
export function learn(world: World, noise: Twins.Noise, one: Twins.End, two: Twins.End) {
  for (const column of world.noiseOf(one.shot, two.shot)) noise.columns.add(column);
  for (const field of new Set([one.said, two.said].flatMap((each) => Object.keys(Object(each))))) {
    if (JSON.stringify(Object(one.said)[field]) !== JSON.stringify(Object(two.said)[field])) {
      noise.fields.add(field);
    }
  }
}

/** An answer with its fields that no two runs give alike left out. */
function steady(said: unknown, fields: ReadonlySet<string>) {
  if (typeof said !== "object" || said === null) return said;
  return Object.fromEntries(Object.entries(said).filter(([field]) => !fields.has(field)));
}

export declare namespace TwinReads {
  /** A read of the app: a list, or one row. `own` says it shows only what is the reader's. */
  type Read = {
    name: string;
    read: () => Promise<unknown>;
    own?: boolean;
    /** Fields that count everyone's lines, such as a total. */ counts?: string[];
  };
}

const isTwin = (each: unknown): boolean =>
  (typeof each === "number" && each > far) ||
  (typeof each === "string" && /(^|[^a-z])twin\./.test(each));

/** The value that says which row a line of a list is: its id, or else its name. */
function keyOf(line: unknown) {
  if (typeof line !== "object" || line === null) return line;
  const all = Object.entries(line);
  return (all.find(([key]) => key === "id") ??
    all.find(([key]) => /(^|_)(id|email|name)$/i.test(key)) ??
    all[0])?.[1];
}

/** A list with the twins' lines taken out, at every depth. */
function without(each: unknown): unknown {
  if (Array.isArray(each)) return each.filter((line) => !isTwin(keyOf(line))).map(without);
  if (typeof each !== "object" || each === null) return each;
  return Object.fromEntries(Object.entries(each).map(([key, inner]) => [key, without(inner)]));
}

/**
 * The law of the twin for a read: beside other people's data it shows the same lines of mine, in
 * the same order, with nothing of others in them. A read that is one person's own shows no line
 * of others at all.
 */
export function twinReadsOf(
  { world, ...apart }: Omit<Twins.Options, "send">,
  reads: TwinReads.Read[],
) {
  const all = () =>
    Promise.all(
      reads.map(({ read }) => read().catch((error: unknown) => `threw ${String(error)}`)),
    );
  return async (from: Shot, other: Shot, now: Shot) => {
    await world.put(from, now);
    const alone = await all();
    const { shot } = world.twin(from, other, apart);
    await world.put(shot, from);
    const beside = await all();
    const found = reads.flatMap(({ name, own, counts = [] }, at) => {
      const plain = (each: unknown) =>
        JSON.stringify(each, (key, inner: unknown) => (counts.includes(key) ? "" : inner));
      const [a, b] = [plain(alone[at]), plain(without(beside[at]))];
      if (a !== b) {
        return [{ rule: `twin: ${name} shows my lines another way`, what: apartAt(a, b) }];
      }
      const leaks = own && a !== plain(beside[at]);
      return leaks
        ? [
            {
              rule: `twin: ${name} shows a line of others`,
              what: JSON.stringify(beside[at]).slice(0, 300),
            },
          ]
        : [];
    });
    return { found, now: shot };
  };
}

/** Two texts from just before the place they part. */
function apartAt(a = "", b = "") {
  let at = 0;
  while (at < a.length && a[at] === b[at]) at++;
  const show = (text: string) => text.slice(Math.max(0, at - 60), at + 120);
  return `${show(a)} alone, ${show(b)} beside others`;
}
