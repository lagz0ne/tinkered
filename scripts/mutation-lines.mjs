// The push gate's mutants: the changed lines only, about one per line
// (ADR 0170 d12). Google's diff mutation: a push mutates the lines it
// changed, at most one mutant per line (Petrovic et al., "Practical
// Mutation Testing at Scale", 2021). The nightly run still tests every
// mutant of the package.
//   node scripts/mutation-lines.mjs <since-sha> <stryker-config> [mutate]
// Run it in the package's folder. It prints Stryker's --mutate value:
// one range per picked mutant, comma-separated; empty when no changed
// line holds a mutant. `mutate` replaces the config's patterns (a shard).
// Per changed line, it picks the smallest one-line mutated node that
// starts there. Stryker runs every mutant inside a range, so the range of
// a many-line node (a block) would bring all the mutants in it: such a
// node is never picked. The picked node's other mutators come with it.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, matchesGlob } from "node:path";
import { pathToFileURL } from "node:url";

/** The lines a hunk header adds: none for a hunk that only deletes. */
function hunkLines(start, count) {
  return Array.from({ length: count }, (_, index) => start + index);
}

/** The new-side lines of a `git diff -U0`, by file. */
export function changedLines(diff) {
  const lines = new Map();
  let file;

  for (const row of diff.split("\n")) {
    const target = /^\+\+\+ (?:b\/(.*)|\/dev\/null)$/.exec(row);
    if (target) file = target[1];
    const hunk = /^@@ -\S+ \+(\d+)(?:,(\d+))? @@/.exec(row);
    if (!hunk || file === undefined) continue;

    const added = hunkLines(Number(hunk[1]), Number(hunk[2] ?? 1));
    if (added.length > 0) lines.set(file, new Set([...(lines.get(file) ?? []), ...added]));
  }
  return lines;
}

/** The files the patterns mutate: the last pattern that matches wins. */
export function mutated(file, patterns) {
  let hit = false;
  for (const pattern of patterns) {
    if (pattern.startsWith("!")) {
      if (matchesGlob(file, pattern.slice(1))) hit = false;
    } else if (matchesGlob(file, pattern)) hit = true;
  }
  return hit;
}

const span = ({ start, end }) => end.column - start.column;

const before = (a, b) => a.line < b.line || (a.line === b.line && a.column <= b.column);

/** The mutants Stryker runs for these ranges: each one inside a range. */
export function inRanges(mutants, ranges) {
  return mutants.filter(({ location }) =>
    ranges.some(({ start, end }) => before(start, location.start) && before(location.end, end)),
  );
}

/**
 * One range per changed line that holds a one-line mutant: the smallest
 * mutated node on it. Lines in `mutants` are 0-based, as Stryker's;
 * changed lines and ranges are 1-based, as Stryker's --mutate.
 */
export function pickRanges(mutants, lines) {
  const best = new Map();
  for (const { location } of mutants) {
    const line = location.start.line + 1;
    if (!lines.has(line) || location.end.line !== location.start.line) continue;
    const held = best.get(line);
    if (
      held === undefined ||
      span(location) < span(held) ||
      (span(location) === span(held) && location.start.column < held.start.column)
    ) {
      best.set(line, location);
    }
  }
  return [...best.values()];
}

export const rangeText = (file, { start, end }) =>
  `${file}:${start.line + 1}:${start.column}-${end.line + 1}:${end.column}`;

async function loadConfig(path) {
  if (path.endsWith(".json")) return JSON.parse(readFileSync(path, "utf8"));
  return (await import(pathToFileURL(join(process.cwd(), path)).href)).default;
}

async function loadInstrumenter() {
  const fromHere = createRequire(join(process.cwd(), "package.json"));
  const fromCore = createRequire(fromHere.resolve("@stryker-mutator/core"));
  const url = pathToFileURL(fromCore.resolve("@stryker-mutator/instrumenter")).href;
  return (await import(url)).Instrumenter;
}

const quiet = {
  isTraceEnabled: () => false,
  isDebugEnabled: () => false,
  isInfoEnabled: () => false,
  isWarnEnabled: () => true,
  isErrorEnabled: () => true,
  isFatalEnabled: () => true,
  trace() {},
  debug() {},
  info() {},
  warn: (...args) => console.error(...args),
  error: (...args) => console.error(...args),
  fatal: (...args) => console.error(...args),
};

function gitDiff(since) {
  return execFileSync(
    "git",
    ["diff", "-U0", "--no-color", "--relative", since, "HEAD", "--", "."],
    {
      encoding: "utf8",
      maxBuffer: 1 << 28,
    },
  );
}

async function liveMutants(changed, config) {
  const Instrumenter = await loadInstrumenter();
  const { mutants } = await new Instrumenter(quiet).instrument(
    changed.map(([name]) => ({ name, content: readFileSync(name, "utf8"), mutate: true })),
    {
      plugins: config.mutator?.plugins ?? null,
      excludedMutations: config.mutator?.excludedMutations ?? [],
      ignorers: [],
    },
  );
  return mutants.filter((mutant) => mutant.status !== "Ignored");
}

/** Per file: its picked ranges, and counts for the log. */
function pickAll(changed, live) {
  const counts = { lineCount: 0, onLines: 0, toRun: 0 };
  const ranges = [];

  for (const [file, lines] of changed) {
    const inFile = live.filter((mutant) => mutant.fileName === file);
    const picked = pickRanges(inFile, lines);

    counts.lineCount += lines.size;
    counts.onLines += inFile.filter(({ location }) => lines.has(location.start.line + 1)).length;
    counts.toRun += inRanges(inFile, picked).length;
    ranges.push(...picked.map((range) => rangeText(file, range)));
  }
  return { counts, ranges };
}

async function main([since, configPath, mutate]) {
  if (!since || !configPath) {
    console.error("usage: node scripts/mutation-lines.mjs <since-sha> <config> [mutate]");
    process.exit(2);
  }

  const config = await loadConfig(configPath);
  const patterns = mutate ? mutate.split(",") : config.mutate;
  const changed = [...changedLines(gitDiff(since))].filter(([file]) => mutated(file, patterns));
  const { counts, ranges } = pickAll(changed, await liveMutants(changed, config));

  console.error(
    `${changed.length} file(s), ${counts.lineCount} changed line(s) since ${since}:` +
      ` ${counts.onLines} mutant(s) start on them;` +
      ` ${ranges.length} line(s) picked, ${counts.toRun} mutant(s) to run.`,
  );
  console.log(ranges.join(","));
}

if (import.meta.main ?? process.argv[1] === import.meta.filename) await main(process.argv.slice(2));
