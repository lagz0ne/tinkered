export function groupBy<T>(all: T[], groupOf: (each: T) => string) {
  const by = new Map<string, T[]>();
  for (const each of all) {
    const group = by.get(groupOf(each)) ?? [];
    by.set(groupOf(each), group);
    group.push(each);
  }
  return by;
}

/** Some of a list, in turn from each group, so that rare groups are there. */
export function spreadBy<T>(all: T[], groupOf: (each: T) => string, most: number) {
  const groups = [...groupBy(all, groupOf).values()];
  const longest = Math.max(0, ...groups.map(({ length }) => length));
  const turns = Array.from({ length: longest }, (_, at) =>
    groups.flatMap((each) => each.slice(at, at + 1)),
  );
  return turns.flat().slice(0, most);
}

/** The fewest items, near enough, that have every mark between them. */
export function coverBy<T>(items: T[], marksOf: (item: T) => string[]) {
  const left = new Set(items.flatMap(marksOf));
  const newIn = (item: T) => new Set(marksOf(item).filter((mark) => left.has(mark))).size;
  const taken: T[] = [];

  while (left.size) {
    const best = items.reduce((one, two) => (newIn(two) > newIn(one) ? two : one));
    taken.push(best);
    for (const mark of marksOf(best)) left.delete(mark);
  }
  return taken;
}
