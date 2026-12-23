import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { graphFile, unseen } from "./graph";
import type { Graph } from "./graph";
import type { Schema } from "./graph/schema";
import { isSteady, reachOf } from "./graph/twice";
import type { Tools } from "./tools";

// `tinker.linked.ts` (ADR 0218): the shortcuts a server takes, written from the graph alone. An
// app asks for it by making the file; `tinker check --write` then writes it, and `tinker check`
// compares it, as it does `tinker.graph`. What the graph cannot prove is not in the lists: the
// file says what, and why.

export const linkedFile = "tinker.linked.ts";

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
 * capsule, and every writer of those tables is in the file: a writer that is not exported, or a
 * write outside an operation, keeps each read of its table out.
 */
export function listsOf(graph: Graph.Of): Lists {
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
      (each) =>
        each && isSteady(each) && !each.reads.length && each.uses.every((unit) => stores.has(unit)),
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
      ...hidden.map(({ line, tables }) => `${line.label} writes ${tables.join(", ")}: export it`),
      ...strays.map(({ label, parts }) => `${label} writes ${parts.join(", ")}: no operation`),
      ...reads.filter(({ line }) => !line.name).map(({ line }) => `${line.label}: export it`),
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

/** `tinker.linked.ts`, as the file holds it. */
export function linkedText(graph: Graph.Of) {
  const { routes, reads, writes, left } = listsOf(graph);
  const paths = uniq([...reads, ...writes].map(({ line }) => line.path));
  const entry = ({ line, tables }: Entry) => {
    const words = [
      `${nameOf(line.path)}.${line.name}`,
      ...tables.map((each) => JSON.stringify(each)),
    ];
    return `    [${words.join(", ")}],`;
  };
  return [
    `// Written by \`tinker check --write\` from ${graphFile} (ADR 0218). Do not edit.`,
    `import type { Linked } from "@tinkered/bun";`,
    ``,
    ...paths.map((path) => `import * as ${nameOf(path)} from "./${path.replace(/\.tsx?$/, "")}";`),
    ``,
    `export const linked: Linked = {`,
    `  routes: [`,
    ...routes.map((address) => `    ${JSON.stringify(address)},`),
    `  ],`,
    `  reads: [`,
    ...reads.map(entry),
    `  ],`,
    `  writes: [`,
    ...writes.map(entry),
    `  ],`,
    `};`,
    ...(left.length ? [``, `// Left out:`, ...left.map((each) => `// - ${each}`)] : []),
    ``,
  ].join("\n");
}

/** The findings of an app that has the file: none when it is what the graph gives now. */
export function linkedFindings(root: string, graph: Graph.Of): Tools.Found[] {
  const path = join(root, linkedFile);
  if (!existsSync(path) || readFileSync(path, "utf8") === linkedText(graph)) return [];
  const what = `not what ${graphFile} gives: run \`tinker check --write\`, read the diff, and commit it`;
  return [{ path: linkedFile, line: 1, rule: "tinker/linked", what }];
}
