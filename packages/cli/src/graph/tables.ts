import type {
  CallExpression,
  Expression,
  Node,
  ObjectLiteralElementLike,
  TaggedTemplateExpression,
  TemplateExpression,
} from "typescript-api/ast";
import {
  isCallExpression,
  isExpressionStatement,
  isIdentifier,
  isObjectLiteralExpression,
  isPropertyAccessExpression,
  isPropertyAssignment,
  isTaggedTemplateExpression,
  isTemplateExpression,
  isTypeNode,
  isVariableDeclaration,
} from "typescript-api/ast/is";
import { TypeFlags } from "typescript-api/sync";
import type { NodeHandle, Type } from "typescript-api/sync";

import { ownSymbol, valueOf } from "@/core-code";
import type { Exits } from "@/exits";
import { packageOf } from "@/place";
import { isStringLiteralLike, memberName, once } from "@/typed";
import type { Typed } from "@/typed";

import { doesAt, hidesStatement, isDatabase, isPartOfStatement, madeAt, makerAt } from "./database";
import { unseen } from "./file";
import { functionOf } from "./reader";
import { changesIn, nameOf, touchesOf } from "./sql";
import type { Sql } from "./sql";
import { keyText } from "./units";

export declare namespace Tables {
  /**
   * One thing a statement does to a table, in source order: `read`, `put` (an insert, or an
   * upsert), `set` (an update, by its columns) or `drop` (a delete). `?` for a table the code
   * does not say. `at` is the call that gives the statement: its guard, its lock and its
   * transaction are read from there.
   */
  type Step = Sql.Touch & { at: Node };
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

/** Text in a statement that the code does not say: it may name any table. */
const gap = "\u0000";

/**
 * The SQL a call is given, with each hole a `const` string fills, and a gap for any other hole.
 * None when no part of it is written.
 */
function sqlText(checker: Typed.Checker, node: Expression | undefined): string | undefined {
  if (!node) return undefined;
  const value = valueOf(checker, node);
  if (isStringLiteralLike(value)) return value.text;
  if (!isTemplateExpression(value)) return wordAt(checker, value);

  return withHoles(value, (hole) => sqlText(checker, hole) ?? gap);
}

/** A template's text, with what `fill` gives for each hole. */
const withHoles = (template: TemplateExpression, fill: (hole: Expression) => string) =>
  template.head.text +
  template.templateSpans.map((span) => fill(span.expression) + span.literal.text).join("");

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

/** The statement a text with a gap is, as far as its written words say: a `select`, or unknown. */
const isSelect = (sql: string) =>
  /^\s*(?:select|with)\b/i.test(sql) && !/\b(?:insert|update|delete|replace)\b/i.test(sql);

/**
 * What one SQL text does. Text that is no query, such as a `pragma`, does nothing to a table. A
 * gap in a `select` may name one more table to read; any other text with a gap may do anything.
 */
function stepsIn(sql: string, at: Node): Tables.Step[] {
  if (sql.includes(gap)) {
    const rest = stepsIn(sql.replaceAll(gap, " "), at);
    return [...rest, ...(isSelect(sql) ? [anyRead(at)] : unread(at))];
  }
  return touchesOf(sql).map((touch) => ({ ...touch, at }));
}

/** The values a call is given: its arguments, and those in an object it is given. */
const givenTo = (call: CallExpression) =>
  call.arguments.flatMap((each): Node[] =>
    isObjectLiteralExpression(each) ? each.properties.map(valueOfProperty) : [each],
  );

const valueOfProperty = (property: ObjectLiteralElementLike): Node =>
  isPropertyAssignment(property) ? property.initializer : (memberName(property) ?? property);

/** Packages that write only as the code says: the statement that does is read where it is. */
const isKnownPackage = (name: string) =>
  name === "drizzle-orm" || name === "bun-types" || /^@(?:tinkered|typescript)\//.test(name);

/** The package that declares what a call calls. */
function calledPackage(checker: Typed.Checker, { expression }: CallExpression) {
  const callee = isPropertyAccessExpression(expression) ? expression.name : expression;
  const [declared] = ownSymbol(checker, callee)?.declarations ?? [];
  return declared && packageOf(declared.path);
}

/**
 * The package a call hands a database to, that may write with it at a time of its own: a sign-in
 * package. One whose answer the code drops only loads something, as an extension of SQLite does.
 * What the package itself gives is no database: `z.string()` in `z.object({ … })`.
 */
export function handedTo(checker: Typed.Checker, node: Node) {
  const { name, given } = handing(checker, node);
  return given.some((each) => isDatabase(checker, each)) ? name : undefined;
}

/** What a call gives a package that may be a database: its type says if it is one. */
export function handing(checker: Typed.Checker, node: Node): { name?: string; given: Node[] } {
  if (!isCallExpression(node) || isExpressionStatement(node.parent)) return { given: [] };

  const name = calledPackage(checker, node);
  if (!name || isKnownPackage(name)) return { given: [] };
  const isOwn = (each: Node) => isCallExpression(each) && calledPackage(checker, each) === name;
  return { name, given: givenTo(node).filter((each) => !isOwn(each)) };
}

const anyRead = (at: Node): Tables.Step => ({ verb: "read", table: unseen, columns: [], at });

/** A statement the graph cannot read: it may read any table, and write any. */
const unread = (at: Node): Tables.Step[] => [
  anyRead(at),
  { verb: "put", table: unseen, columns: [], at },
];

/** The drizzle methods that take a table to read: `from`, `$count`, and each kind of join. */
const isTableRead = (method: string) => /^(?:from|\$count|\w+Join(?:Lateral)?)$/.test(method);

/** Drizzle's relational queries: the tables come from its relations, which the graph has not. */
const relational = new Set(["findMany", "findFirst"]);

const drizzleWrites = new Map<string, Sql.Verb>([
  ["insert", "put"],
  ["update", "set"],
  ["delete", "drop"],
]);

/** The value a name's own `const` is made with, across files. */
function madeWith(checker: Typed.Checker, node: Node) {
  if (!isIdentifier(node)) return undefined;
  const made = checker.nodeOf(ownSymbol(checker, node)?.valueDeclaration);
  return made && isVariableDeclaration(made) ? made.initializer : undefined;
}

/** The call that makes the drizzle value a node names, or is. */
function makerOf(checker: Typed.Checker, node: Node) {
  if (isCallExpression(node)) return node;
  const made = madeWith(checker, isPropertyAccessExpression(node) ? node.name : node);
  return made && isCallExpression(made) ? made : undefined;
}

/** The name of what a call calls: `as` for `db.select().from(task).as("recent")`. */
const calleeName = ({ expression }: CallExpression) =>
  (isPropertyAccessExpression(expression) ? expression.name : expression).getText();

/** A query with a name of its own, `.as("recent")`: its tables are read where it is written. */
function isNamedQuery(checker: Typed.Checker, node: Node | undefined) {
  const made = node && makerOf(checker, node);
  return made !== undefined && calleeName(made) === "as";
}

const typedNames = new WeakMap<Type, { answer: string }>();

/** The name in a drizzle table's own type, for a table with no `const` of its own to read. */
function typedName(checker: Typed.Checker, node: Expression) {
  const nameIn = once((table: Type) => {
    const own = table.getProperty("_");
    const name = own && checker.getTypeOfSymbol(own)?.getProperty("name");
    const type = name && checker.getTypeOfSymbol(name);
    return type?.isStringLiteralType() ? nameOf(type.value) : unseen;
  }, typedNames);
  return nameIn(checker.getTypeAtLocation(node));
}

/**
 * The name a drizzle table is made with: `sqliteTable("task", …)`. An alias is its table. A table
 * taken out of a module (`const { task } = schema`) says it in its type.
 */
export function tableAt(checker: Typed.Checker, node: Expression | undefined): string {
  if (!node) return unseen;
  const made = makerOf(checker, node);
  if (!made) return typedName(checker, node);
  if (calleeName(made) === "as") return unseen;

  const [name] = made.arguments;
  if (calleeName(made) === "alias") return tableAt(checker, name);
  return name && isStringLiteralLike(name) ? nameOf(name.text) : typedName(checker, node);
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
  if (relational.has(method)) return [anyRead(call)];
  if (isTableRead(method)) {
    if (isNamedQuery(checker, first)) return [];
    return [{ verb: "read", table: tableAt(checker, first), columns: [], at: call }];
  }

  const verb = drizzleWrites.get(method);
  if (!verb) return [];
  const columns = verb === "set" ? setColumns(call) : [];
  return [{ verb, table: tableAt(checker, first), columns, at: call }];
}

/** What the SQL text a call gives does to tables. */
function textSteps(checker: Typed.Checker, call: CallExpression): Tables.Step[] {
  const texts = sqlTexts(checker, call.arguments[0]);
  return texts?.flatMap((sql) => stepsIn(sql, call)) ?? unread(call);
}

/** The names a tag of SQL has: drizzle's `sql`, and Bun's own client. */
const isSqlTag = (declared: NodeHandle | undefined) =>
  declared !== undefined && /^(?:drizzle|sql)$/.test(makerAt(declared.path) ?? "");

/** What the type of a tag is declared in: `sql` may be a const, a parameter or a field. */
const tagOf = (checker: Typed.Checker, tag: Expression) =>
  ownSymbol(checker, tag)?.declarations.find(isSqlTag) ??
  checker.getTypeAtLocation(tag).getSymbol()?.declarations.find(isSqlTag);

/**
 * What a tagged SQL text does: drizzle's own, given to `execute` or as a part of a query, and
 * Bun's. A hole that is a drizzle table is that table; any other hole is a value.
 */
function taggedSteps(
  checker: Typed.Checker,
  { tag, template }: TaggedTemplateExpression,
  at: Node,
) {
  if (!tagOf(checker, tag)) return [];
  if (!isTemplateExpression(template)) return stepsIn(template.text, at);
  const sql = withHoles(template, (hole) => {
    const table = tableAt(checker, hole);
    return table === unseen ? ` ${unseen} ` : table;
  });
  return stepsIn(sql, at);
}

/** What one node of the code does to tables: a call, a tagged SQL text, or a hidden statement. */
export function stepsAt(checker: Typed.Checker, node: Node): Tables.Step[] {
  if (hidesStatement(checker, node)) return unread(node);
  if (isTaggedTemplateExpression(node)) return taggedSteps(checker, node, node);
  return isCallExpression(node) ? callSteps(checker, node) : [];
}

/** What one call does to tables: a database's own method, or a step of a drizzle query. */
function callSteps(checker: Typed.Checker, call: CallExpression): Tables.Step[] {
  switch (doesAt(checker, call)) {
    case "unknown":
      return unread(call);
    case "text":
      return textSteps(checker, call);
    case "sent":
      return sentSteps(checker, call);
    case "none":
      return [];
    case "chain":
    case undefined:
      return chainSteps(checker, call);
  }
}

function chainSteps(checker: Typed.Checker, call: CallExpression): Tables.Step[] {
  if (!isPropertyAccessExpression(call.expression)) return [];

  const { name } = call.expression;
  const [declared] = ownSymbol(checker, name)?.declarations ?? [];
  if (!declared || makerAt(declared.path) !== "drizzle") return [];
  return name.text === "raw" ? textSteps(checker, call) : drizzleStep(checker, call, name.text);
}

/** The SQL that a node says: a text for a database, or a part of a query, as in `sql\`now()\``. */
function textsAt(checker: Typed.Checker, node: Node) {
  if (isTaggedTemplateExpression(node)) return tagOf(checker, node.tag) ? [textOf(node)] : [];
  if (!isCallExpression(node)) return [];

  const does = doesAt(checker, node);
  const isText = does === "text" || does === "sent" || isRaw(checker, node);
  return (isText && sqlTexts(checker, node.arguments[0])) || [];
}

const textOf = ({ template }: TaggedTemplateExpression) =>
  isTemplateExpression(template) ? withHoles(template, () => ` ${unseen} `) : template.text;

/** `sql.raw("now()")` of drizzle. */
const isRaw = (checker: Typed.Checker, { expression }: CallExpression) =>
  isPropertyAccessExpression(expression) &&
  expression.name.text === "raw" &&
  isSqlTag(ownSymbol(checker, expression.name)?.declarations[0]);

/**
 * What `db.execute(…)` of drizzle does: its text, or a statement that is read where it is made.
 * One handed in is not known here.
 */
function sentSteps(checker: Typed.Checker, call: CallExpression) {
  const [sent] = call.arguments;
  if (!sent) return [];
  if (checker.getTypeAtLocation(sent).flags & TypeFlags.StringLike) return textSteps(checker, call);
  const isMade = !isIdentifier(sent) || madeAt(checker, sent) !== undefined;
  return isMade ? [] : unread(call);
}

/** A statement a name holds, made outside the code that uses it: `stmts.byId`, `wipe`. */
function keptBy(checker: Typed.Checker, node: Node) {
  const made = isIdentifier(node) ? madeAt(checker, node) : undefined;
  if (!made || made.parent === node.parent || isTableMaker(checker, made)) return undefined;
  return isPartOfStatement(checker, made) ? made : undefined;
}

/** `sqliteTable("task", …)`: what its columns say is no statement. */
const isTableMaker = (checker: Typed.Checker, node: Node) => {
  const made = makerOf(checker, node);
  return made !== undefined && calleeName(made).endsWith("Table");
};

/**
 * What an operation's `run` does to tables, in source order, a callback's code too. Then what the
 * app's plain functions it calls do: `helpers` are their bodies (`needsOf`). A statement made
 * outside the `run` counts where the `run` names it. `needs` is what the SQL reads beside tables:
 * `sql.now` for the clock, and `sql.random`.
 */
export function tablesOf(
  checker: Typed.Checker,
  { run }: Exits.Operation,
  helpers: Iterable<Node>,
): { steps: Tables.Step[]; needs: string[] } {
  const body = functionOf(run)?.body;
  if (!body) return { steps: unread(run), needs: [] };

  const seen = new Set<Node>();
  const steps: Tables.Step[] = [];
  const needs = new Set<string>();
  const visit = (node: Node) => {
    if (seen.has(node) || isTypeNode(node)) return;

    seen.add(node);
    node.forEachChild(visit);
    steps.push(...stepsAt(checker, node));
    for (const need of textsAt(checker, node).flatMap(changesIn)) needs.add(need);
    const kept = keptBy(checker, node);
    if (kept) visit(kept);
  };

  for (const code of [body, ...helpers]) visit(code);
  return { steps, needs: [...needs] };
}

/**
 * The SQL an operation reads with, as one text; none when a read is not whole in the code, or
 * names no columns, as a drizzle query. A column no text names cannot change what it reads.
 */
export function readText(checker: Typed.Checker, steps: readonly Tables.Step[]) {
  const texts = steps
    .filter(({ verb }) => verb === "read")
    .map(({ at }) => {
      const isText = isCallExpression(at) && stepsAt(checker, at).length > 0;
      return isText ? sqlTexts(checker, at.arguments[0])?.join("\n") : undefined;
    });
  const text = texts.join("\n");
  return texts.includes(undefined) || text.includes(gap) ? undefined : text;
}

/**
 * Whether a set names its columns by the keys of a drizzle table: SQL text may spell such a
 * column another way (`usedAt` and `used_at`).
 */
export const hasKeys = (steps: readonly Tables.Step[]) =>
  steps.some(
    ({ at, columns }) =>
      columns.length > 0 &&
      isCallExpression(at) &&
      isPropertyAccessExpression(at.expression) &&
      at.expression.name.text === "update",
  );

/** The facts of `tables{}`: `read:messages`, `set:messages.unread`, one per column a set writes. */
export const tableFacts = (steps: readonly Tables.Step[]) =>
  new Set(
    steps.flatMap(({ verb, table, columns }) =>
      columns.length ? columns.map((column) => `${verb}:${table}.${column}`) : [`${verb}:${table}`],
    ),
  );
