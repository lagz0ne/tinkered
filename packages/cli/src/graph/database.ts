import { SyntaxKind } from "typescript-api/ast";
import type { CallExpression, Expression, Identifier, Node, SourceFile } from "typescript-api/ast";
import {
  isAwaitExpression,
  isBindingElement,
  isCallExpression,
  isElementAccessExpression,
  isIdentifier,
  isImportClause,
  isImportSpecifier,
  isNamespaceImport,
  isPropertyAccessExpression,
  isPropertyAssignment,
  isVariableDeclaration,
} from "typescript-api/ast/is";
import type { Type } from "typescript-api/sync";

import { ownSymbol } from "@/core-code";
import { packageOf } from "@/place";
import { codeIn, once } from "@/typed";
import type { Typed } from "@/typed";

import { isFunction, isHostFile } from "./change";

/** The maker of a database value: Bun's SQLite, Bun's SQL client, or drizzle. */
type Maker = "sqlite" | "sql" | "drizzle";

/**
 * Whose code declares a file's names, when it makes databases. The reader asks it of each member
 * in the code, and those come from few files.
 */
export const makerAt = once((path: string): Maker | undefined => {
  if (/[/\\]bun-types[/\\]sqlite\.d\.ts$/.test(path)) return "sqlite";
  if (/[/\\]bun-types[/\\]sql\.d\.ts$/.test(path)) return "sql";
  return packageOf(path) === "drizzle-orm" ? "drizzle" : undefined;
});

/** The types that are a database, or a transaction of one. */
const databases: Record<Maker, RegExp> = {
  sqlite: /^Database$/,
  sql: /^(?:Reserved|Transaction|Savepoint)?SQL$/,
  drizzle: /(?:Database|Transaction)$/,
};

/** The types that hold a statement made before, to run it later. */
const statements: Record<Maker, RegExp> = {
  sqlite: /^Statement$/,
  sql: /^Query$/,
  drizzle: /(?:Prepared(?:Query|Statement)|SelectBase|InsertBase|UpdateBase|DeleteBase)$/,
};

/** The maker of a type whose name is one of these. */
function makerOfType(type: Type, names: Record<Maker, RegExp>): Maker | undefined {
  if (type.isIntersectionType()) {
    return type
      .getTypes()
      .map((each) => makerOfType(each, names))
      .find((maker) => maker !== undefined);
  }
  const symbol = type.getSymbol();
  const makers = (symbol?.declarations ?? []).map(({ path }) => makerAt(path));
  return makers.find((maker) => maker && names[maker].test(symbol?.name ?? ""));
}

/** An expression, or the wait for the promise that it gives. */
const waited = (node: Node) => (isAwaitExpression(node.parent) ? node.parent : node);

/** The maker of the database an expression gives, at once or by a promise the code waits for. */
export const databaseAt = (checker: Typed.Checker, node: Node) =>
  makerOfType(checker.getTypeAtLocation(waited(node)), databases);

/** Whether an expression gives a database. */
export const isDatabase = (checker: Typed.Checker, node: Node) =>
  databaseAt(checker, node) !== undefined;

/** What a method of a database does: runs its SQL text, or nothing to a table by itself. */
type Does = "text" | "sent" | "chain" | "none";

const methodsOf = (does: Does, names: string) =>
  names.split(" ").map((name) => [name, does] as const);

/**
 * The methods of a database the reader knows. `text` takes SQL text. `sent` takes text or a
 * statement. `chain` starts a drizzle query: its own calls name the tables. A method that is not
 * here may do anything.
 */
const known: Record<Maker, ReadonlyMap<string, Does>> = {
  sqlite: new Map([
    ...methodsOf("text", "query run exec prepare"),
    ...methodsOf(
      "none",
      "transaction close clearQueryCache loadExtension function aggregate fileControl",
    ),
  ]),
  sql: new Map([
    ...methodsOf("text", "unsafe"),
    ...methodsOf(
      "none",
      "begin transaction beginDistributed distributed commitDistributed rollbackDistributed savepoint reserve release connect close end flush array json listen notify",
    ),
  ]),
  drizzle: new Map([
    ...methodsOf("sent", "execute run all get values"),
    ...methodsOf(
      "chain",
      "select selectDistinct selectDistinctOn insert update delete with $with $count transaction batch",
    ),
  ]),
};

/** Whether a member is declared by a maker of databases. A name has its symbol before its type. */
const isMakers = (checker: Typed.Checker, name: Node) =>
  ownSymbol(checker, name)?.declarations.some(({ path }) => makerAt(path)) === true;

/**
 * What a call of a database's method does; `unknown` for one the reader has no rule for, and none
 * for a call that is not on a database.
 */
export function doesAt(checker: Typed.Checker, call: CallExpression) {
  const method = methodOf(checker, call);
  const maker = method && databaseAt(checker, method.expression);
  return maker && (known[maker].get(method.name.text) ?? "unknown");
}

/** The member a call is of, when a maker of databases declares it. */
const methodOf = (checker: Typed.Checker, { expression: callee }: CallExpression) =>
  isPropertyAccessExpression(callee) && isMakers(checker, callee.name) ? callee : undefined;

const isCallee = (node: Expression) =>
  isCallExpression(node.parent) && node.parent.expression === node;

/** The declaration of a name or a member, in the app. */
function declaredAt(checker: Typed.Checker, name: Node) {
  const handle = ownSymbol(checker, name)?.valueDeclaration;
  return handle && !packageOf(handle.path) ? checker.nodeOf(handle) : undefined;
}

/** A method the code takes off its database: `db.query.bind(db)`, `const { query } = db`. */
const isTakenMethod = (type: Type) =>
  (type.getSymbol()?.declarations ?? []).some(
    ({ kind, path }) =>
      (kind === SyntaxKind.MethodDeclaration || kind === SyntaxKind.MethodSignature) &&
      makerAt(path) !== undefined,
  );

/** The names that a file takes out of an object, and those that it imports. */
const takenIn = once(
  (file: SourceFile) => new Set(codeIn(file).flatMap(namesTaken)),
  new WeakMap<SourceFile, { answer: ReadonlySet<string> }>(),
);

function namesTaken(node: Node) {
  const isTaking = isBindingElement(node) || isImportSpecifier(node) || isImportClause(node);
  const name = isTaking || isNamespaceImport(node) ? node.name : undefined;
  return name && isIdentifier(name) ? [name.text] : [];
}

/** Whether a name can be one that a binding makes, by its text: here, or in a file it is from. */
function mayBeBound(name: Identifier) {
  const { parent } = name;
  const isMember = isPropertyAccessExpression(parent) && parent.name === name;
  const first = isMember ? parent.expression : name;
  return isIdentifier(first) && takenIn(name.getSourceFile()).has(first.text);
}

/** A name a binding of the app makes, where the code uses it. */
function isBound(checker: Typed.Checker, name: Identifier) {
  if (!mayBeBound(name)) return false;
  const handle = ownSymbol(checker, name)?.valueDeclaration;
  return handle?.kind === SyntaxKind.BindingElement && !packageOf(handle.path);
}

/**
 * Whether a node reaches a database in a way that hides the statement: a member picked by a key, a
 * method taken off its database, or a statement kept in a value whose code does not say it.
 */
export function hidesStatement(checker: Typed.Checker, node: Node) {
  if (isElementAccessExpression(node)) return isDatabase(checker, node.expression);
  return mayHide(checker, node) && isTaken(checker, node);
}

/** A name or a member whose type says whether it hides one: most names need no type. */
function mayHide(checker: Typed.Checker, node: Node): node is Expression {
  if (isIdentifier(node)) return isBound(checker, node);
  return isPropertyAccessExpression(node) && !isCallee(node) && mayHold(checker, node.name);
}

/**
 * The expressions whose type says what a node does with a database: `hidesStatement` and `doesAt`
 * read those types. A reader of much code asks them all at once first.
 */
export function typesFor(checker: Typed.Checker, node: Node): Node[] {
  if (isElementAccessExpression(node)) return [waited(node.expression)];
  if (mayHide(checker, node)) return [node];
  const method = isCallExpression(node) ? methodOf(checker, node) : undefined;
  return method ? [waited(method.expression)] : [];
}

/** The members of the app that name a value and do not say it. */
const fields = new Set([
  SyntaxKind.PropertySignature,
  SyntaxKind.PropertyDeclaration,
  SyntaxKind.ShorthandPropertyAssignment,
]);

/** Whether a member may be a statement: a database's own, or one of the app with no value seen. */
function mayHold(checker: Typed.Checker, name: Node) {
  if (isMakers(checker, name)) return true;
  const handle = ownSymbol(checker, name)?.valueDeclaration;
  return handle !== undefined && fields.has(handle.kind) && !isHostFile(handle.path);
}

function isTaken(checker: Typed.Checker, node: Expression) {
  const type = checker.getTypeAtLocation(node);
  return isTakenMethod(type) || makerOfType(type, statements) !== undefined;
}

/** The value a `const` or a property of the app is made with, when it is no function. */
export function madeAt(checker: Typed.Checker, name: Node) {
  const declared = declaredAt(checker, name);
  const isMade = declared && (isVariableDeclaration(declared) || isPropertyAssignment(declared));
  const made = isMade ? declared.initializer : undefined;
  return made && !isFunction(made) ? made : undefined;
}

/** The code that may make a statement: a call, a tagged text, or a name of one. */
const makers = new Set([
  SyntaxKind.AwaitExpression,
  SyntaxKind.CallExpression,
  SyntaxKind.Identifier,
  SyntaxKind.PropertyAccessExpression,
  SyntaxKind.TaggedTemplateExpression,
]);

/** Whether a value holds a statement or a part of one: its own code names the tables. */
export function isPartOfStatement(checker: Typed.Checker, value: Node) {
  if (!makers.has(value.kind)) return false;
  const declarations = checker.getTypeAtLocation(value).getSymbol()?.declarations ?? [];
  return declarations.some(({ path }) => makerAt(path) !== undefined);
}
