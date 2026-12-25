import { existsSync } from "node:fs";
import { join } from "node:path";

import type { Check } from "./check";
import { raise } from "./errors";
import type { File } from "./plain";
import { measure } from "./tools";
import type { Tools } from "./tools";
import { byOf, readUses } from "./where";
import type { Where } from "./where";

export declare namespace Budget {
  /**
   * A package in an entry's start code: its raw bytes, where the app uses it, and the word
   * (ADR 0199 decisions 3 to 5). `(app)`, the app's own code, has neither.
   */
  type Start = { name: string; bytes: number; where?: string; word?: "stays" | "can be lazy" };
  /**
   * A package in a chunk that only an `import()` reaches: its raw bytes there, who loads it,
   * whether it is under the floor, and whether the start code has it too (decision 7).
   */
  type Lazy = { name: string; bytes: number; by: string[]; small: boolean; atStart: boolean };
  /**
   * The facts of one entry the budget stage sized. They are no finding, so they change no exit
   * status (decision 1). `start` holds every package, the small ones too: the text sums those.
   */
  type Facts = {
    entry: string;
    bytes: number;
    unit: "gzip" | "min";
    limit: string;
    start: Start[];
    lazy: Lazy[];
  };
}

/** The page entry of a Tinker app, and its limit when `budgets` does not list it (ADR 0183). */
const page = "cmds/index.html";
const pageLimit = { limit: "170 KB", reason: "the default for a page" };

/** The packages a finding names: the biggest, so the writer sees what to load later. */
const named = 3;

/** Under 4 KB raw, a split gains about 1 KB gzip or less (ADR 0199 decision 6). */
const floor = 4096;

/** The labels or loaders a line names before `<n> more`. */
const shownNames = 3;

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

/** Whether the budget stage has an entry to size: a listed one, or the page. */
export const hasBudget = (root: string, budgets: Readonly<Record<string, Check.Budget>>) =>
  Object.keys(budgets).length > 0 || existsSync(join(root, page));

const sizeUnit = (entry: string) => (entry.endsWith(".html") ? "gzip" : "min");

/** What an entry over its limit says: its size and unit, its limit, and its biggest packages. */
function overWhat(entry: string, { bytes, most }: Tools.Size, limit: string) {
  const top = most.slice(0, named).map(([name, raw]) => `${name} ${kb(raw)}`);
  return `start ${kb(bytes)} ${sizeUnit(entry)}, over ${limit}; most (raw): ${top.join(", ")}`;
}

/** Up to 3 names, then how many more: `a, b, c, 2 more`. */
function namesText(names: readonly string[]) {
  const more = names.length - shownNames;
  return [...names.slice(0, shownNames), ...(more > 0 ? [`${more} more`] : [])].join(", ");
}

function whereText(use: Where.Use) {
  switch (use.kind) {
    case "top level":
      return use.files > 1 ? `top level in ${use.files} files` : "top level";
    case "in components":
    case "with another package":
      return use.kind;
    case "in units":
      return `in ${namesText(use.labels)}`;
  }
}

/**
 * A start package's where and word (ADR 0199 decisions 4 and 5). Used only in unit bodies, it
 * can be lazy, unless another package in the start code imports it too: then moving the app's
 * import would move no bytes, so it stays.
 */
function judged(use: Where.Use, brought: boolean): Pick<Budget.Start, "where" | "word"> {
  const where = whereText(use);
  if (use.kind !== "in units") return { where, word: "stays" };
  if (brought) return { where: `${where}, with another package`, word: "stays" };
  return { where, word: "can be lazy" };
}

/** One entry's facts, from its sized build and the app's files (ADR 0199). */
function factsOf(
  root: string,
  files: readonly File[],
  entry: string,
  limit: string,
  size: Tools.Size,
): Budget.Facts {
  const uses = readUses(root, files, new Set(size.own));
  const read = new Set(files.map(({ path }) => path));
  const start = size.most.map(([name, bytes]): Budget.Start => {
    if (name === "(app)") return { name, bytes };
    const use = uses.get(name) ?? { kind: "with another package" };
    const brought = (size.importers[name] ?? []).some((path) => !read.has(path));
    return { name, bytes, ...judged(use, brought) };
  });

  const atStart = new Set(size.most.map(([name]) => name));
  const lazy = size.lazy.map(({ name, bytes, by }) => ({
    name,
    bytes,
    by: name === "(app)" ? [] : [...new Set(by.map((edge) => byOf(root, files, edge)))].sort(),
    small: bytes < floor,
    atStart: atStart.has(name),
  }));
  return { entry, bytes: size.bytes, unit: sizeUnit(entry), limit, start, lazy };
}

function startLine({ name, bytes, where, word }: Budget.Start) {
  return `  ${name} ${kb(bytes)}${where ? `, ${where}: ${word}` : ""}`;
}

function lazyLine({ name, bytes, by, small, atStart }: Budget.Lazy) {
  if (name === "(app)") return `  ${name} ${kb(bytes)}`;
  const words = [...(small ? ["small"] : []), ...(atStart ? ["also at start"] : [])];
  return `  ${name} ${kb(bytes)}, by ${namesText(by)}${words.length ? `: ${words.join(", ")}` : ""}`;
}

/**
 * The block of one entry (ADR 0199 decision 2): its start line and a line per package, biggest
 * first; a package under the floor only in the one sum line. Then the lazy part, when the
 * build has a lazy chunk. `(app)` always has its own line.
 */
export function factsText({ entry, bytes, unit, limit, start, lazy }: Budget.Facts) {
  const small = start.filter(({ name, bytes }) => name !== "(app)" && bytes < floor);
  const lines = start.filter((line) => !small.includes(line)).map(startLine);
  const sum = small.reduce((total, line) => total + line.bytes, 0);
  if (small.length) lines.push(`  ${small.length} more under 4 KB: ${kb(sum)}`);

  const tail = lazy.length ? [`lazy ${entry}`, ...lazy.map(lazyLine)] : [];
  return [`start ${entry} ${kb(bytes)} ${unit} of ${limit}`, ...lines, ...tail];
}

/**
 * The budget stage (ADR 0183): each entry's start size against its limit. `sized` holds one
 * `<entry> <size>` per entry sized, for the `ran:` line. An app with no entry to size gives
 * none: the stage did not run. `facts` are each sized entry's (ADR 0199): `files` are the
 * app's files, parsed, and the facts read those in the start code.
 *
 * @throws `BadConfig` when `budgets` names a file that is not there.
 */
export function budgetStage(
  root: string,
  budgets: Readonly<Record<string, Check.Budget>>,
  files: readonly File[],
) {
  const found: Tools.Found[] = [];
  const sized: string[] = [];
  const facts: Budget.Facts[] = [];

  for (const [entry, { limit }] of entriesOf(root, budgets)) {
    const size = measure(root, entry);
    sized.push(`${entry} ${kb(size.bytes)}`);
    facts.push(factsOf(root, files, entry, limit, size));
    if (size.bytes <= Number.parseFloat(limit) * 1024) continue;
    found.push({ path: entry, line: 1, rule: "tinker/budget", what: overWhat(entry, size, limit) });
  }
  return { found, sized, facts };
}
