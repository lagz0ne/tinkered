/** A thing on the way, with those it leads to that are not gone into yet. */
type Step<Of> = { of: Of; at: number; next: Iterator<Of> };

/**
 * The things that some lead to, in rings: those in one ring lead to each other, and a thing that
 * nothing leads back to is a ring by itself. Each ring comes before the rings it leads to, so one
 * pass takes a fact from each thing to all that it leads to (strong components by paths, Gabow).
 */
export function ringsFrom<Of>(starts: Iterable<Of>, nextOf: (of: Of) => Iterable<Of>): Of[][] {
  const rings: Of[][] = [];
  /** The place of each thing in `open`. One whose ring is done leads back to nothing on the way. */
  const found = new Map<Of, number>();
  const open: Of[] = [];
  const firsts: number[] = [];
  const steps: Step<Of>[] = [];
  const enter = (of: Of) => {
    const at = open.push(of) - 1;
    found.set(of, at);
    firsts.push(at);
    steps.push({ of, at, next: nextOf(of)[Symbol.iterator]() });
  };

  const close = ({ at }: Step<Of>) => {
    steps.pop();
    if (firsts.at(-1) !== at) return;

    firsts.pop();
    const ring = open.splice(at);
    for (const each of ring) found.set(each, Infinity);
    rings.push(ring);
  };

  for (const start of starts) {
    if (!found.has(start)) enter(start);
    for (let step = steps.at(-1); step; step = steps.at(-1)) {
      const { value, done } = step.next.next();
      if (done) {
        close(step);
        continue;
      }
      const at = found.get(value);
      if (at === undefined) enter(value);
      else while ((firsts.at(-1) ?? 0) > at) firsts.pop();
    }
  }
  return rings.reverse();
}
