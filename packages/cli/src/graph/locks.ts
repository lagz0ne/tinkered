import { shared } from "./words";

export declare namespace Locks {
  /**
   * The row locks of a run at one place. `orders` has the tables of each way that comes here, in
   * the order it locks them; with no order, no way comes here. `held` are the tables that are
   * locked on each way.
   */
  type At = { orders: string[][]; held: string[] };
}

export const noLock: Locks.At = { orders: [[]], held: [] };

export const nowhere: Locks.At = { orders: [], held: [] };

const distinct = (orders: string[][]) => [
  ...new Map(orders.map((order) => [order.join(">"), order])).values(),
];

/** Where two ways come together. */
export function eitherAt(one: Locks.At, other: Locks.At): Locks.At {
  if (!one.orders.length) return other;
  if (!other.orders.length) return one;
  return {
    orders: distinct([...one.orders, ...other.orders]),
    held: shared(one.held, other.held),
  };
}

/** One piece of code after another. A table that is locked again counts where it was first. */
export const nextAt = (before: Locks.At, next: Locks.At): Locks.At => ({
  orders: distinct(
    before.orders.flatMap((first) =>
      next.orders.map((then) => [...first, ...then.filter((table) => !first.includes(table))]),
    ),
  ),
  held: [...new Set([...before.held, ...next.held])],
});

/** Whether one order holds the tables of the other, in the same order. */
function isWithin(one: string[], other: string[]) {
  let at = 0;
  for (const table of other) if (table === one[at]) at += 1;
  return at === one.length;
}

/** The orders of two tables or more, without those that a longer one says too. */
export const longest = (orders: string[][]) =>
  distinct(orders).filter(
    (order) =>
      order.length > 1 &&
      !orders.some((other) => other.length > order.length && isWithin(order, other)),
  );
