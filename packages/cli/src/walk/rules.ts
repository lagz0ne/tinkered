import { mistaken, strangers } from "./marks";
import { type Act, saysNo } from "./stage";
import { type Rows, type Shot, type World, changedIn, rowsOf } from "./world";

export declare namespace Rules {
  /** Rules that must hold after every call. Each gives what is wrong, or nothing. */
  type Always = Record<string, (rows: Rows) => string | undefined>;
  /** A model of the app: what is wrong with this answer and these rows, or nothing. */
  type Judge = (step: {
    before: Rows;
    act: Act.Call;
    said: unknown;
    after: Rows;
  }) => string | undefined;
  type Own = { always?: Always; judge?: Judge };
  type Found = { rule: string; what: string };
}

/** A rule that cannot read the rows has found some that do not hold together. */
function wrongBy(rule: () => string | undefined) {
  try {
    return rule();
  } catch (error) {
    return `the rows do not hold together: ${String(error)}`;
  }
}

/** The rules of any app: they need no line from its owner. */
function sharedRules(world: World.Schema, { from, act, said, to }: Act.Done) {
  const changed = changedIn(world, from, to);
  const { kind, reason } = Object(said);
  const found: Rules.Found[] = [];

  if (kind === "threw") {
    found.push({ rule: `threw: ${act.op} ${String(reason).slice(0, 60)}`, what: String(reason) });
  }
  if (saysNo(said) && changed.length) {
    const what = `${JSON.stringify(said)}, and ${changed.join(", ")} changed`;
    found.push({ rule: `says no but writes: ${act.op}`, what });
  }
  if (!changed.length) return found;

  for (const what of strangers(world, from, to, [act.input, said]).slice(0, 1)) {
    found.push({ rule: `touches a row it does not name: ${act.op}`, what });
  }
  for (const what of mistaken(world, from, to, act.input).slice(0, 1)) {
    found.push({ rule: `names one row and changes another: ${act.op}`, what });
  }
  return found;
}

/** What is wrong, by every rule there is: those of any app, then the app's own. */
export function rulesOf(world: World.Schema, { always = {}, judge }: Rules.Own) {
  const told = (wrong: Iterable<[string, string]>) =>
    [...wrong].map(([rule, what]): Rules.Found => ({ rule: `always: ${rule}`, what }));
  const wrongAt = new WeakMap<Shot, Map<string, string>>();
  const wrongIn = (shot: Shot) => {
    const known = wrongAt.get(shot);
    if (known) return known;

    const rows = rowsOf(world, shot);
    const found = new Map<string, string>();
    for (const [rule, holds] of Object.entries(always)) {
      const what = wrongBy(() => holds(rows));
      if (what) found.set(rule, what);
    }
    wrongAt.set(shot, found);
    return found;
  };

  /** What is wrong with one call. */
  const inCall = (done: Act.Done): Rules.Found[] => {
    const { from, act, said, to } = done;
    const model = wrongBy(() =>
      judge?.({ before: rowsOf(world, from), act, said, after: rowsOf(world, to) }),
    );
    const changed = changedIn(world, from, to).length > 0;
    const before = changed ? wrongIn(from) : new Map<string, string>();
    const after = changed ? wrongIn(to) : before;

    return [
      ...sharedRules(world, done),
      ...(model ? [{ rule: `model: ${act.op}`, what: model }] : []),
      ...told([...after].filter(([rule]) => !before.has(rule))),
    ];
  };

  /** What is wrong before any call: no call after it can be told to have broken that rule. */
  return { inCall, inFirst: (first: Shot) => told(wrongIn(first)) };
}
