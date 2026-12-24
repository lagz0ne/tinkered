/** Some of a list, in turn from each group, so that rare groups are there. */
export function spreadBy<T>(all: T[], groupOf: (each: T) => string, most: number) {
  const by = new Map<string, T[]>();
  for (const each of all) by.set(groupOf(each), [...(by.get(groupOf(each)) ?? []), each]);
  const groups = [...by.values()];
  const out: T[] = [];

  for (let at = 0; out.length < Math.min(most, all.length); at++) {
    for (const group of groups) {
      const each = group[at];
      if (each !== undefined && out.length < most) out.push(each);
    }
  }
  return out;
}
