import type { CallExpression, Expression, Node } from "typescript-api/ast";
import {
  isCallExpression,
  isClassDeclaration,
  isObjectLiteralExpression,
  isPropertyAccessExpression,
  isTemplateExpression,
  isVariableDeclaration,
} from "typescript-api/ast/is";
import type { NodeHandle } from "typescript-api/sync";

import { ownSymbol, valueOf } from "@/core-code";
import type { Exits } from "@/exits";
import { packageOf } from "@/place";
import { isStringLiteralLike, memberName } from "@/typed";
import type { Typed } from "@/typed";

import { unseen } from "./file";
import { functionOf } from "./reader";
import { keyText } from "./units";

export declare namespace Tables {
  /**
   * One thing a statement does to a table, in source order: `read`, `put` (an insert, or an
   * upsert), `set` (an update, by its columns) or `drop` (a delete). `?` for a table the code
   * does not say. `at` is the call that gives the statement: its guard, its lock and its
   * transaction are read from there.
   */
  type Step = {
    verb: "read" | "put" | "set" | "drop";
    table: string;
    columns: string[];
    at: Node;
  };
}

/**
 * A value typed as one of a few words, such as a column's name: it is a `?` in the text. A word
 * holds no statement, so the tables around it stay known.
 */
function wordAt(checker: Typed.Checker, node: Expression) {
  const type = checker.getTypeAtLocation(node);
  const words = type.isUnionType() ? type.getTypes() : [type];
  const plain = words.every((each) => each.isStringLiteralType() && /^\w+$/.test(each.value));
  return plain ? unseen : undefined;
}

/** The SQL a call is given, with each hole a `const` string fills; none for any other hole. */
function sqlText(checker: Typed.Checker, node: Expression | undefined): string | undefined {
  if (!node) return undefined;
  const value = valueOf(checker, node);
  if (isStringLiteralLike(value)) return value.text;
  if (!isTemplateExpression(value)) return wordAt(checker, value);

  const spans = value.templateSpans.map(({ expression, literal }) => {
    const hole = sqlText(checker, expression);
    return hole === undefined ? undefined : hole + literal.text;
  });
  return spans.includes(undefined) ? undefined : value.head.text + spans.join("");
}

/** Each SQL text a call may be given: a choice between two texts is both. */
function sqlTexts(checker: Typed.Checker, node: Expression | undefined) {
  const text = sqlText(checker, node);
  if (text !== undefined && text !== unseen) return [text];
  const type = node && checker.getTypeAtLocation(node);
  const texts = type?.isUnionType()
    ? type.getTypes().map((each) => (each.isStringLiteralType() ? each.value : undefined))
    : [undefined];
  return texts.every((each) => each !== undefined) ? texts : undefined;
}

const nameOf = (word = "") => word.replaceAll(/["'`[\]]/g, "").toLowerCase();

/** Each table a pattern names in the text, but for one a `with` names. */
function named(sql: string, pattern: RegExp, but: ReadonlySet<string>) {
  const names = [...sql.matchAll(pattern)].map(([, name]) => nameOf(name));
  return [...new Set(names)].filter((name) => name && !but.has(name));
}

/** The columns an `update … set` writes: the names left of each `=` before its `where`. */
function columnsOf(sql: string) {
  const [, list = ""] = /\bset\s+([\s\S]*?)(?:\swhere\s|\sreturning\s|$)/i.exec(sql) ?? [];
  return [...list.matchAll(/(?:^|,)\s*(["'`\w?]+)\s*=/g)].map(([, name]) => nameOf(name));
}

/** What one SQL text does. Text that is no query, such as a `pragma`, does nothing to a table. */
function stepsIn(sql: string, at: Node): Tables.Step[] {
  const within = new Set(
    [...sql.matchAll(/(?:\bwith|,)\s+(?:recursive\s+)?(\w+)\s+as\s*\(/gi)].map(([, n]) =>
      nameOf(n),
    ),
  );
  const step = (verb: Tables.Step["verb"], table: string, columns: string[] = []) => ({
    verb,
    table,
    columns,
    at,
  });
  const from = sql.replaceAll(/\bdelete\s+from\s+["'`\w?]+/gi, "");

  return [
    ...named(from, /\b(?:from|join)\s+(["'`\w?]+)/gi, within).map((table) => step("read", table)),
    ...named(sql, /\b(?:insert(?:\s+or\s+\w+)?|replace)\s+into\s+(["'`\w?]+)/gi, within).map(
      (table) => step("put", table),
    ),
    ...named(sql, /^\s*update\s+(?:or\s+\w+\s+)?(["'`\w?]+)/gi, within).map((table) =>
      step("set", table, columnsOf(sql)),
    ),
    ...named(sql, /\bdelete\s+from\s+(["'`\w?]+)/gi, within).map((table) => step("drop", table)),
  ];
}

/** A statement the graph cannot read: it may touch any table. */
const unread = (at: Node): Tables.Step => ({ verb: "read", table: unseen, columns: [], at });

/** The methods of Bun's `Database` that take SQL text. */
const textMethods = new Set(["query", "run", "exec", "prepare"]);

const drizzleReads = new Set(["from", "innerJoin", "leftJoin", "rightJoin", "fullJoin"]);

const drizzleWrites = new Map<string, Tables.Step["verb"]>([
  ["insert", "put"],
  ["update", "set"],
  ["delete", "drop"],
]);

/** The value a name's own `const` is made with, across files. */
function madeWith(checker: Typed.Checker, node: Node) {
  const made = ownSymbol(checker, node)?.valueDeclaration?.resolve();
  return made && isVariableDeclaration(made) ? made.initializer : undefined;
}

/** The name in a drizzle table's own type, for a table with no `const` of its own to read. */
function typedName(checker: Typed.Checker, node: Expression) {
  const own = checker.getTypeAtLocation(node).getProperty("_");
  const name = own && checker.getTypeOfSymbol(own)?.getProperty("name");
  const type = name && checker.getTypeOfSymbol(name);
  return type?.isStringLiteralType() ? type.value : unseen;
}

/**
 * The name a drizzle table is made with: `sqliteTable("task", …)`. A table taken out of a module
 * (`const { task } = schema`) says it in its type.
 */
export function tableAt(checker: Typed.Checker, node: Expression | undefined) {
  if (!node) return unseen;
  const value = madeWith(checker, isPropertyAccessExpression(node) ? node.name : node);
  const [name] = value && isCallExpression(value) ? value.arguments : [];
  return name && isStringLiteralLike(name) ? name.text : typedName(checker, node);
}

/** The columns a drizzle `update(t).set({ … })` writes; a set the code does not write is `?`. */
function setColumns(call: CallExpression) {
  const chain = call.parent;
  const next =
    isPropertyAccessExpression(chain) && chain.name.text === "set" ? chain.parent : chain;
  const [set] = next && isCallExpression(next) ? next.arguments : [];
  if (!set || !isObjectLiteralExpression(set)) return [unseen];
  return set.properties.map((property) => keyText(memberName(property)) ?? unseen);
}

function drizzleStep(checker: Typed.Checker, call: CallExpression, method: string): Tables.Step[] {
  const [first] = call.arguments;
  if (drizzleReads.has(method)) {
    return [{ verb: "read", table: tableAt(checker, first), columns: [], at: call }];
  }

  const verb = drizzleWrites.get(method);
  if (!verb) return [];
  const columns = verb === "set" ? setColumns(call) : [];
  return [{ verb, table: tableAt(checker, first), columns, at: call }];
}

/** A call of Bun's own `Database` that takes SQL text: a `Statement` of it takes values. */
function takesSql(declared: NodeHandle, method: string) {
  if (!textMethods.has(method) || !/[/\\]bun-types[/\\]sqlite\.d\.ts$/.test(declared.path)) {
    return false;
  }
  const owner = declared.resolve()?.parent;
  return owner !== undefined && isClassDeclaration(owner) && owner.name?.text === "Database";
}

/** What Bun's `Database` does to tables with the SQL text a call gives it. */
function textSteps(checker: Typed.Checker, call: CallExpression): Tables.Step[] {
  const texts = sqlTexts(checker, call.arguments[0]);
  return texts?.flatMap((sql) => stepsIn(sql, call)) ?? [unread(call)];
}

/** What one call does to tables, by the package that declares its method. */
function stepsAt(checker: Typed.Checker, call: CallExpression): Tables.Step[] {
  if (!isPropertyAccessExpression(call.expression)) return [];
  const { name } = call.expression;
  const [declared] = ownSymbol(checker, name)?.declarations ?? [];
  if (!declared) return [];

  if (takesSql(declared, name.text)) return textSteps(checker, call);
  const drizzle = packageOf(declared.path) === "drizzle-orm";
  return drizzle ? drizzleStep(checker, call, name.text) : [];
}

/** What an operation's own `run` does to tables, in source order, a callback's code too. */
export function tablesOf(checker: Typed.Checker, { run }: Exits.Operation): Tables.Step[] {
  const body = functionOf(run)?.body;
  if (!body) return [unread(run)];

  const steps: Tables.Step[] = [];
  const visit = (node: Node) => {
    node.forEachChild(visit);
    if (isCallExpression(node)) steps.push(...stepsAt(checker, node));
  };
  visit(body);
  return steps;
}

/** The facts of `tables{}`: `read:messages`, `set:messages.unread`, one per column a set writes. */
export const tableFacts = (steps: readonly Tables.Step[]) =>
  new Set(
    steps.flatMap(({ verb, table, columns }) =>
      columns.length ? columns.map((column) => `${verb}:${table}.${column}`) : [`${verb}:${table}`],
    ),
  );
