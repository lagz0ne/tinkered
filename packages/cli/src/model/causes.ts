import type { Orders } from "./explore";

export declare namespace Causes {
  type Cause = {
    kind: Orders.Bad["kind"];
    /** The call that stands in each pair. */ op: string;
    pairs: Orders.Bad[];
  };
}

/**
 * The pairs of a race put together by the call they share: a person deleted in the middle of
 * twenty other calls is one thing to fix, not twenty. The call in most pairs goes first.
 */
export function causesOf(bad: Orders.Bad[]): Causes.Cause[] {
  const out: Causes.Cause[] = [];
  let left = bad;
  while (left.length) {
    const by = new Map<string, Orders.Bad[]>();
    for (const each of left) {
      for (const op of new Set(each.acts.map(({ op }) => op))) {
        const key = `${each.kind} ${op}`;
        by.set(key, [...(by.get(key) ?? []), each]);
      }
    }
    const [most] = [...by].toSorted(([, one], [, two]) => two.length - one.length);
    const [key, pairs] = most!;

    out.push({ kind: pairs[0]!.kind, op: key.slice(key.indexOf(" ") + 1), pairs });
    left = left.filter((each) => !pairs.includes(each));
  }
  return out;
}
