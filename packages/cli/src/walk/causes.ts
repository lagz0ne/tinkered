import type { Orders } from "./orders";

/** The bad ends put together by the call they share, the call in most pairs first. */
export function causesOf(bad: Orders.Told[]): string[] {
  const by = new Map<string, Orders.Told[]>();
  for (const each of bad) {
    for (const op of new Set(each.ops)) {
      const cause = `${each.kind}: ${op}`;
      by.set(cause, [...(by.get(cause) ?? []), each]);
    }
  }
  const [most] = [...by].toSorted(([, one], [, two]) => two.length - one.length);
  if (!most) return [];

  const [cause, all] = most;
  const text = `${cause}, in ${all.map(({ pair }) => pair).join(", ")}\n${all[0].text}`;
  return [text, ...causesOf(bad.filter((each) => !all.includes(each)))];
}
