import type { Graph } from "@/graph";

import { graphFile, unseen } from "./file";

/** What one operation reads, needs and does to tables, by its label. */
type Work = Pick<Graph.Line, "calls" | "reads" | "writes" | "needs" | "tables">;

type Works = ReadonlyMap<string, Work>;

/** A need that can change the answer for one input: the time, the host, a value handed in. */
const changing = new Set([
  "Date.now",
  "Math.random",
  "Temporal.Now",
  "bun",
  "clock",
  "defer",
  "given",
  "node",
  "obs",
  "page",
  "random",
  "signal",
  "sql.now",
  "sql.random",
  "state",
  unseen,
]);

/** A need that costs little by itself. */
const cheap = new Set(["await", "log", "raise"]);

const isRead = (fact: string) => fact.startsWith("read:");

/** The operations `start` reaches through its calls, and `start`. */
export function reachOf(works: Works, start: string) {
  const reached = new Set([start]);
  for (const label of reached) for (const call of works.get(label)?.calls ?? []) reached.add(call);
  return reached;
}

/**
 * An operation the graph has whole, that writes nothing the graph sees, and that reads no cell and
 * needs nothing that changes: a cell may change between two calls. A package it runs may still write: `needs{}` names it.
 */
export function isSteady(work: Work | undefined) {
  if (!work || work.reads.length || work.writes.length || !work.tables.every(isRead)) return false;
  return !work.needs.some((need) => changing.has(need) || need.startsWith("tag:"));
}

/** A read of a table, or the work of a package: worth doing once. */
const isHeavy = ({ needs, tables }: Work) =>
  tables.length > 0 || needs.some((need) => !cheap.has(need));

/**
 * What one served call may do twice: an operation that two or more operations below the address
 * call, whose answer is the same for the same input until a table it reads is written, and that
 * reads a table or runs a package. The line is a fact, not a finding: the graph does not say if
 * the inputs are the same. The set is who calls it.
 */
export function twiceOf(works: Works, serves: readonly { address: string; op: string }[]) {
  return serves.flatMap(({ address, op }) => {
    const callers = new Map<string, string[]>();
    for (const label of reachOf(works, op)) {
      for (const call of works.get(label)?.calls ?? []) {
        callers.set(call, [...(callers.get(call) ?? []), label]);
      }
    }

    return [...callers].flatMap(([label, by]): Graph.Row[] => {
      if (by.length < 2) return [];
      const below = [...reachOf(works, label)].map((each) => works.get(each));
      if (!below.every(isSteady) || !below.some((work) => work && isHeavy(work))) return [];
      const name = `twice ${address} ${label} by{${by.sort().join(",")}}`;
      return [{ path: graphFile, line: 1, label: name, parts: [] }];
    });
  });
}
