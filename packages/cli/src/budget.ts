import { existsSync } from "node:fs";
import { join } from "node:path";

import type { Check } from "./check";
import { raise } from "./errors";
import { measure } from "./tools";
import type { Tools } from "./tools";

/** The page entry of a Tinker app, and its limit when `budgets` does not list it (ADR 0183). */
const page = "cmds/index.html";
const pageLimit = { limit: "170 KB", reason: "the default for a page" };

/** The packages a finding names: the biggest, so the writer sees what to load later. */
const named = 3;

const kb = (bytes: number) => `${(bytes / 1024).toFixed(1)} KB`;

/** The entries to size: each listed one, then the page by default when the app has one. */
function entriesOf(root: string, budgets: Readonly<Record<string, Check.Budget>>) {
  const listed = Object.entries(budgets);
  for (const [entry] of listed) {
    if (existsSync(join(root, entry))) continue;
    raise("BadConfig", {
      path: "tinker.json",
      reason: `budgets names ${entry}, which is not there`,
    });
  }

  const unlisted = !(page in budgets) && existsSync(join(root, page));
  return unlisted ? [...listed, [page, pageLimit] as const] : listed;
}

/** What an entry over its limit says: its size and unit, its limit, and its biggest packages. */
function overWhat(entry: string, { bytes, most }: Tools.Size, limit: string) {
  const unit = entry.endsWith(".html") ? "gzip" : "min";
  const top = most.slice(0, named).map(([name, raw]) => `${name} ${kb(raw)}`);
  return `start ${kb(bytes)} ${unit}, over ${limit}; most (raw): ${top.join(", ")}`;
}

/**
 * The budget stage (ADR 0183): each entry's start size against its limit. `named` holds one
 * `<entry> <size>` per entry sized, for the `ran:` line. An app with no entry to size gives
 * none: the stage did not run.
 *
 * @throws `BadConfig` when `budgets` names a file that is not there.
 */
export function budgetStage(root: string, budgets: Readonly<Record<string, Check.Budget>>) {
  const found: Tools.Found[] = [];
  const sized: string[] = [];

  for (const [entry, { limit }] of entriesOf(root, budgets)) {
    const size = measure(root, entry);
    sized.push(`${entry} ${kb(size.bytes)}`);
    if (size.bytes <= Number.parseFloat(limit) * 1024) continue;
    found.push({ path: entry, line: 1, rule: "tinker/budget", what: overWhat(entry, size, limit) });
  }
  return { found, named: sized.length ? [`budget (${sized.join(", ")})`] : [] };
}
