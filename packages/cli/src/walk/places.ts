import type { Explore } from "./explore";
import { coverBy, groupBy, spreadBy } from "./spread";
import { type Act, namesIn } from "./stage";

/** A state, and two calls that both change something there. */
export type Place = { state: Explore.State; acts: [Act.Call, Act.Call] };

const pairName = ({ acts }: Place) => acts.map(({ op }) => op).join(" | ");

/** Every place of each two operations, by `"one | other"`. */
export const pairsOf = (states: Explore.State[]) =>
  groupBy(
    states.flatMap((state) => {
      const can = [...state.can.keys()];
      return can.flatMap((a, at) =>
        can.slice(at).map((b): Place => ({ state, acts: a.op <= b.op ? [a, b] : [b, a] })),
      );
    }),
    pairName,
  );

type Name = { field: string; text: string };

/** Whether two lists name the same two things in opposite order. */
function crossed(one: Name[], two: Name[]) {
  const places = one.map(({ field, text }) =>
    two.findIndex((other) => other.field === field && other.text === text),
  );
  const found = places.filter((place) => place >= 0);
  return found.some((place, at) => at > 0 && place < found[at - 1]);
}

/**
 * The ways in which two calls of a place meet: a row that both write, two such rows that they
 * take in opposite order (each may then wait for the other), a field of one that names what the
 * other writes over, or a field with the same value in both. A call hangs on the rights of the
 * person who makes it, as much as on what it names, so that person counts as a field.
 */
function waysOf({ state, acts }: Place) {
  const [one, two] = acts.map((act) => ({
    names: [...namesIn(act.input), { field: "by", text: act.by }],
    marks: state.can.get(act) ?? new Set<string>(),
  }));
  const named = ({ names }: typeof one, { marks }: typeof one, call: string) =>
    names.filter(({ text }) => marks.has(text)).map(({ field }) => `${call}.${field}`);
  const rows = [...one.marks].filter((mark) => mark.includes("#") && two.marks.has(mark));
  const same = one.names.filter(({ field, text }) =>
    two.names.some((other) => field !== "by" && other.field === field && other.text === text),
  );
  const tables = rows.map((mark) => mark.slice(0, mark.indexOf("#")));
  const twice = tables.filter((table, at) => tables.indexOf(table) !== at);

  const ways = new Set([
    ...tables,
    ...(crossed(one.names, two.names) ? twice.map((table) => `${table} crossed`) : []),
    ...named(one, two, "1"),
    ...named(two, one, "2"),
    ...same.map(({ field }) => `= ${field}`),
  ]);
  return [...ways].toSorted();
}

/**
 * The places of a pair in the order to try. First the fewest that show each way to meet at least
 * once; then one for each mix of ways, in turn. Two calls that meet in no way they show may still
 * meet through what the app counts, such as the last owner, so one of them goes second.
 */
export function placesOf(all: Place[], most: number) {
  const ranked = all
    .map((place) => ({ place, ways: waysOf(place) }))
    .toSorted((one, two) => two.ways.length - one.ways.length);
  const [first, ...cover] = coverBy(ranked, ({ ways }) => ways);
  const none = ranked.filter(({ ways }) => !ways.length).slice(0, 1);
  const mixes = spreadBy(ranked, ({ ways }) => ways.join(), most);

  const order = new Set([...(first ? [first] : []), ...none, ...cover, ...mixes]);
  return [...order].slice(0, most).map(({ place }) => place);
}
