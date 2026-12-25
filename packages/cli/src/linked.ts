import type { Named } from "@tinkered/core/linked";

import { unseen } from "./graph";
import type { Graph } from "./graph";
import type { Schema } from "./graph/schema";
import { isSteady, reachOf } from "./graph/twice";
import type { Tools } from "./tools";

// The shortcuts a server takes, written from the graph alone (ADR 0218, 0220). `tinker build` puts
// them in the binary, and in `dist/linked.ts` to read. What the graph cannot prove is not in the
// lists: the file says what, and why.

/** A table the graph cannot name: a read of it ends with any write, a write to it ends any read. */
const anyTable = "*";

/** The table of a fact: `set:messages.unread` is `messages`; one with a `?` is any table. */
const tableOf = (fact: string) =>
  fact.includes(unseen) ? anyTable : fact.slice(fact.indexOf(":") + 1).split(".")[0]!;

const isWrite = (fact: string) => !fact.startsWith("read:");

/** What a write touches: a whole table, or one column of it, as `messages.unread`. */
const targetOf = (fact: string) =>
  fact.includes(unseen) ? anyTable : fact.slice(fact.indexOf(":") + 1);

const uniq = (names: readonly string[]) => [...new Set(names)].sort();

/** One operation the file names, with its tables. */
type Entry = { line: Graph.Line; tables: string[] };

type Lists = { routes: string[]; reads: Entry[]; writes: Entry[]; left: string[] };

/** Whether an operation's tree has a transaction: what it calls may be rolled back with it. */
const hasTransaction = ({ parts }: Graph.Line) =>
  parts.some((part) => part.startsWith("tree{") && part.includes(".transaction("));

/**
 * What a write makes the database do by itself: with a trigger it may write any table, and so may
 * a change of rows that others refer to with a cascade.
 */
function ownWritesOf(facts: readonly string[], { triggers, parents }: Schema.Own) {
  const isParent = (fact: string) =>
    /^(?:drop|set):/.test(fact) && (parents.has(anyTable) || parents.has(tableOf(fact)));
  return facts.length && (triggers.length || facts.some(isParent)) ? [anyTable] : [];
}

/** The tables an operation writes, and in a transaction those of what it calls. */
function writesOf(line: Graph.Line, byLabel: ReadonlyMap<string, Graph.Line>, schema: Schema.Own) {
  const reached = hasTransaction(line) ? [...reachOf(byLabel, line.label)] : [line.label];
  const facts = reached.flatMap((label) => {
    const { tables = [], keyed } = byLabel.get(label) ?? {};
    // A drizzle key is not the column's name in SQL text: such a set counts for the whole table.
    return keyed ? tables.map((fact) => fact.replace(/^(set:[^.]+)\..*/, "$1")) : tables;
  });
  const writes = facts.filter(isWrite);
  return uniq([...writes.map(targetOf), ...ownWritesOf(writes, schema)]);
}

/** Whether SQL may read a column: it names it, or takes all columns. No text is a yes. */
const mayRead = (sql: string | undefined, column: string) =>
  sql === undefined ||
  sql.replaceAll(/count\(\s*\*\s*\)/gi, "").includes("*") ||
  /\bnatural\b/i.test(sql) ||
  new RegExp(`\\b${column}\\b`, "i").test(sql);

/** What a kept answer may need: a wait, a way out, a log line, and databases `tables{}` tells of. */
const known = new Set(["await", "bun:sql", "bun:sqlite", "drizzle-orm", "log", "raise"]);

/** The packages an operation reaches that the app has not named as pure: they may write. */
const unnamedIn = (below: readonly (Graph.Line | undefined)[], pure: ReadonlySet<string>) =>
  uniq(below.flatMap((each) => each?.needs ?? [])).filter(
    (need) => !known.has(need) && !pure.has(need),
  );

/** The addresses with nothing around their run. */
const plainRoutes = (serves: readonly Graph.Row[]) =>
  uniq(
    serves
      .filter(({ parts: [, ...around] }) => around.every((part) => part.endsWith("{}")))
      .map(({ label }) => label.slice(label.indexOf("#") + 1)),
  );

/**
 * The lists, from the graph. A read is in when all it reaches is steady, takes its tables from a
 * capsule, and every writer of those tables is in the file: a writer that no top-level `const`
 * holds, or a write outside an operation, keeps each read of its table out.
 */
export function listsOf(graph: Graph.Units): Lists {
  const { ops, capsules, serves, twice, strays, schema, pure } = graph;
  const byLabel = new Map(ops.map((line) => [line.label, line]));
  const stores = new Set(capsules.map(({ label }) => label.slice("capsule ".length)));
  const writers = ops
    .map((line) => ({ line, tables: writesOf(line, byLabel, schema) }))
    .filter(({ tables }) => tables.length);
  const hidden = writers.filter(({ line }) => !line.name);
  const blocked = new Set([
    ...hidden.flatMap(({ tables }) => tables.map((each) => each.split(".")[0]!)),
    ...strays.flatMap(({ parts }) => parts),
  ]);

  const written = uniq(writers.flatMap(({ tables }) => tables)).filter((each) =>
    each.includes("."),
  );
  const again = new Set(twice.map(({ label }) => label.split(" ")[2]));
  const packages = new Map<string, string[]>();
  const reads = ops.flatMap((line): Entry[] => {
    const below = [...reachOf(byLabel, line.label)].map((label) => byLabel.get(label));
    const isKept = below.every(
      (each) => each && isSteady(each) && each.uses.every((unit) => stores.has(unit)),
    );
    const tables = uniq(
      below
        .flatMap((each) => (each?.tables ?? []).map(tableOf))
        .map((table) => (schema.views.has(table) ? anyTable : table)),
    );
    const columns = written.filter((target) => {
      const [table, column = ""] = target.split(".");
      return below.some(
        (each) => each?.tables.some((fact) => tableOf(fact) === table) && mayRead(each.sql, column),
      );
    });
    const isWorth = isKept && (tables.length > 0 || again.has(line.label));
    if (!isWorth) return [];

    const unnamed = unnamedIn(below, pure);
    for (const name of unnamed) packages.set(name, [...(packages.get(name) ?? []), line.label]);
    return unnamed.length ? [] : [{ line, tables: uniq([...tables, ...columns]) }];
  });
  const isFree = ({ tables }: Entry) => {
    if (!tables.length || !blocked.size) return true;
    return (
      !tables.includes(anyTable) && !blocked.has(anyTable) && !tables.some((t) => blocked.has(t))
    );
  };
  const kept = reads.filter((entry) => entry.line.name && isFree(entry));
  const watched = new Set(kept.flatMap(({ tables }) => tables));
  const isWatched = ({ tables }: Entry) =>
    watched.size > 0 &&
    (watched.has(anyTable) || tables.some((each) => each === anyTable || watched.has(each)));

  return {
    routes: plainRoutes(serves),
    reads: kept,
    writes: writers.filter((entry) => entry.line.name && isWatched(entry)),
    left: [
      ...hidden.map(
        ({ line, tables }) =>
          `${line.label} writes ${tables.join(", ")}: give it a \`const\` of its own`,
      ),
      ...strays.map(({ label, parts }) => `${label} writes ${parts.join(", ")}: no operation`),
      ...reads
        .filter(({ line }) => !line.name)
        .map(({ line }) => `${line.label}: give it a \`const\` of its own`),
      ...reads
        .filter((entry) => entry.line.name && !isFree(entry))
        .map(({ line, tables }) => `${line.label}: a writer of ${tables.join(", ")} is above`),
      ...[...packages].map(
        ([name, labels]) =>
          `${labels.join(", ")}: ${name} may write; if not, name it in \`graph.pure\` of tinker.json`,
      ),
    ],
  };
}

/** The import of a file: `./src/mail/store.server` as `mailStoreServer`. */
const nameOf = (path: string) =>
  path
    .replace(/^(src|tinker|cmds)\//, "")
    .replace(/\.tsx?$/, "")
    .replaceAll(/[^A-Za-z0-9]+(\w)?/g, (_, next: string | undefined) => next?.toUpperCase() ?? "");

export declare namespace Linking {
  /**
   * What the bundler does with the graph's word: `text` is the file; `servers` are the files
   * whose `createScope` it stands in for; `opened` are the names a file keeps to itself, which
   * the bundle exports for `text` to import.
   */
  type Of = {
    text: string;
    servers: string[];
    opened: Record<string, string[]>;
    routes: number;
    keeps: number;
    left: string[];
  };
}

/** The names each file keeps to itself among the operations listed. */
function openedIn(entries: readonly Entry[]) {
  const opened: Record<string, string[]> = {};
  for (const { line } of entries) {
    if (line.isExported || !line.name) continue;
    opened[line.path] = uniq([...(opened[line.path] ?? []), line.name]);
  }
  return opened;
}

/** What a build keeps, by label, for the tests to prove (ADR 0220). */
export function namedOf(graph: Graph.Units): Named {
  const { reads, writes } = listsOf(graph);
  const byLabel = (entries: readonly Entry[]) =>
    Object.fromEntries(entries.map(({ line, tables }) => [line.label, tables]));
  return { keeps: byLabel(reads), writes: byLabel(writes) };
}

/**
 * A finding for each kept answer a test saw change with no write the graph knows. `lines` are
 * `label<tab>test line`, as the `exits` capsule wrote them.
 */
export function keptFindings(
  lines: readonly string[],
  ops: readonly Graph.Line[],
  { keeps }: Named,
): Tools.Found[] {
  const tests = new Map<string, string[]>();
  for (const [label = "", at = ""] of lines.map((line) => line.split("\t"))) {
    if (label) tests.set(label, [...(tests.get(label) ?? []), ...(at ? [at] : [])]);
  }

  return ops.flatMap(({ path, line, label }): Tools.Found[] => {
    const at = tests.get(label);
    if (!at) return [];

    const tables = keeps[label] ?? [];
    const until = tables.length ? `until ${tables.join(" or ")} is written` : "for good";

    const seen = `its answer changed, and no operation wrote what it reads`;
    const what = `${label}: ${seen} (${uniq(at)[0] || "no test's call"}). \`tinker build\` keeps it ${until}`;
    return [{ path, line, rule: "tinker/kept", what }];
  });
}

/** What `tinker build` links, from the graph; the file imports the app from `dist/`. */
export function linkingOf(graph: Graph.Units): Linking.Of {
  const { routes, reads, writes, left } = listsOf(graph);
  const listed = [...reads, ...writes];
  const entry = ({ line, tables }: Entry) => {
    const words = [
      `${nameOf(line.path)}.${line.name}`,
      ...tables.map((each) => JSON.stringify(each)),
    ];
    return `    [${words.join(", ")}],`;
  };
  const text = [
    `// Written by \`tinker build\` from the code's graph (ADR 0220). The server has it inside.`,
    `import { createScope as start } from "@tinkered/core";`,
    `import { shortcuts } from "@tinkered/core/linked";`,
    `import type { Linked } from "@tinkered/core/linked";`,
    ``,
    ...uniq(listed.map(({ line }) => line.path)).map(
      (path) => `import * as ${nameOf(path)} from "../${path.replace(/\.tsx?$/, "")}";`,
    ),
    `export * from "@tinkered/core";`,
    ``,
    `/** Made at the call: by then each file above has run. */`,
    `const linked = (): Linked => ({`,
    `  routes: [`,
    ...routes.map((address) => `    ${JSON.stringify(address)},`),
    `  ],`,
    `  keeps: [`,
    ...reads.map(entry),
    `  ],`,
    `  writes: [`,
    ...writes.map(entry),
    `  ],`,
    `});`,
    ``,
    `/** Core's own, with the shortcuts first. A scope with no capsule serves no call: it gets none. */`,
    `export const createScope = ((options) =>`,
    `  options?.capsules`,
    `    ? start({ ...options, capsules: [shortcuts(linked()), options.capsules] })`,
    `    : start(options)) as typeof start;`,
    ...(left.length ? [``, `// In full on each call:`, ...left.map((each) => `// - ${each}`)] : []),
    ``,
  ].join("\n");
  return {
    text,
    servers: uniq(graph.serves.map(({ path }) => path)),
    opened: openedIn(listed),
    routes: routes.length,
    keeps: reads.length,
    left,
  };
}
