import { statSync } from "node:fs";
import { totalmem } from "node:os";

import type { Check } from "./check";
import { isOwn } from "./files";
import type { Typed } from "./typed";

export declare namespace Room {
  /**
   * What of a check runs at the same time: the app's types, its lint and the graph `together`, the
   * `graph-beside` the other two, that run one after the other, or each one `alone`.
   */
  type Order = "together" | "graph-beside" | "alone";
}

const gigabyte = 1e9;

/**
 * The most that the graph needs beside the types or the lint, for the bytes of the app's code. Each
 * of them holds the whole program, so all three need half as much again. It is a line over what six
 * apps of 0.5 to 16 MB of code needed (ADR 0233). `tsrs` needs at most half of that.
 */
const needOf = (code: number, tool: Check.Types) =>
  (gigabyte + 1000 * code) / (tool === "tsrs" ? 2 : 1);

/**
 * The memory that this process may still take: the machine's, or that of the container it runs in.
 * macOS counts only pages that hold nothing, so there it is two thirds of all, as Bazel takes.
 */
const freeMemory = () =>
  process.platform === "darwin" ? (totalmem() * 2) / 3 : process.availableMemory();

/** The order with the most at the same time that fits in the memory. */
export function orderOf({ root, held, config }: Typed.App): Room.Order {
  const own = [...held].filter((file) => isOwn(root, file));
  const code = own.reduce((sum, file) => {
    return sum + (statSync(file, { throwIfNoEntry: false })?.size ?? 0);
  }, 0);

  const free = freeMemory();
  const need = needOf(code, config.types ?? "tsc");
  if (free >= 1.5 * need) return "together";
  return free >= need ? "graph-beside" : "alone";
}
