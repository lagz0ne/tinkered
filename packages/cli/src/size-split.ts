import { relative } from "node:path";

import type {
  CallExpression,
  Identifier,
  ImportDeclaration,
  NamedImports,
  Node,
  ObjectLiteralElementLike,
  ObjectLiteralExpression,
  PropertyAssignment,
  ShorthandPropertyAssignment,
  SourceFile,
  Statement,
} from "typescript-api/ast";
import { SyntaxKind } from "typescript-api/ast";
import {
  isCallExpression,
  isIdentifier,
  isImportDeclaration,
  isNamedImports,
  isObjectLiteralExpression,
  isPropertyAccessExpression,
  isPropertyAssignment,
  isShorthandPropertyAssignment,
  isSpreadAssignment,
  isStringLiteral,
} from "typescript-api/ast/is";
import { SymbolFlags, TypeFlags } from "typescript-api/sync";
import type { Type } from "typescript-api/sync";

import type { Codemod } from "./codemods";
import { isCorePackageSymbol, ownSymbol } from "./core-code";
import { checkerOf, memberName, Trace } from "./typed";
import type { Typed } from "./typed";

const codeFile = /\.(?:ts|tsx|mts|cts)$/;

/** Whether a Core call's first argument is `Scope.Options`, with its `observe`. */
const isScopeCall = (callee: string) =>
  callee === "createScope" || callee === "createSession" || callee === "session";

/** One change to a file's text: the span it replaces, and the new text. */
type Edit = { start: number; end: number; text: string };

/** The name a file gives one Core export the rewrite writes, and whether an import has it. */
type Named = { local: string; imported: boolean };

/** A place left to the writer, and what to do there. */
type Left = { node: Node; why: string };

/** What the writer does at each kind of place the rewrite leaves (`docs/upgrade.md`). */
const whyOf = {
  data: 'call keyedData if mode is "keyed", and drop mode',
  resource: 'call keyedResource if it has config or mode "keyed", and drop mode',
  observe: "wrap observe in withTrace(...)",
  serve: "set serve: withRemoteDataServer() where serve is true",
  run: "declare the run with operation({ label, ... })",
};

/** One file's walk: what it changes, the names it writes, and the places left to the writer. */
type Scan = {
  checker: Typed.Checker;
  source: SourceFile;
  /** Each name the file's code has, with every place it is written. */
  idents: ReadonlyMap<string, readonly Identifier[]>;
  edits: Edit[];
  names: Map<string, Named>;
  byHand: Left[];
};

/** Leaves a place to the writer, with what to do there. */
const leave = (scan: Scan, node: Node, why: string) => scan.byHand.push({ node, why });

/** An insert: an edit that replaces nothing. */
const at = (position: number, text: string): Edit => ({ start: position, end: position, text });

/** Every identifier of a file, by its text. */
function identsOf(source: SourceFile) {
  const idents = new Map<string, Identifier[]>();
  const visit = (node: Node): void => {
    if (isIdentifier(node)) idents.set(node.text, [...(idents.get(node.text) ?? []), node]);
    node.forEachChild(visit);
  };
  visit(source);
  return idents;
}

/** Core's own name for what a name stands for, through an import or an alias; none for others. */
function coreNameOf(checker: Typed.Checker, node: Identifier) {
  const symbol = ownSymbol(checker, node);
  // Stryker disable next-line OptionalChaining: a symbol of Core's package is there
  return isCorePackageSymbol(symbol) ? symbol?.name : undefined;
}

/**
 * Whether what `owner` holds has Core's `name` as a member, through a re-export:
 * `core.keyedData`.
 */
function isCoreMember(checker: Typed.Checker, owner: Node, name: string) {
  const member = checker.getTypeAtLocation(owner).getProperty(name);
  const own =
    member && member.flags & SymbolFlags.Alias ? checker.getAliasedSymbol(member) : member;
  return own?.name === name && isCorePackageSymbol(own);
}

/** Core's own name for what a call calls: `data`, `core.data`, `scope.run`; none for others. */
function calleeOf(checker: Typed.Checker, call: CallExpression) {
  const callee = call.expression;
  const name = isPropertyAccessExpression(callee) ? callee.name : callee;
  return isIdentifier(name) ? coreNameOf(checker, name) : undefined;
}

/** A value import from Core's main entry: no `import type`, no subpath. */
function isCoreValueImport(statement: Statement): statement is ImportDeclaration {
  return (
    isImportDeclaration(statement) &&
    isStringLiteral(statement.moduleSpecifier) &&
    statement.moduleSpecifier.text === "@tinkered/core" &&
    statement.importClause?.phaseModifier !== SyntaxKind.TypeKeyword
  );
}

/** The lists of names the file's value imports from Core take. */
function coreLists(source: SourceFile): NamedImports[] {
  return source.statements.filter(isCoreValueImport).flatMap(({ importClause }) => {
    const names = importClause?.namedBindings;
    return names && isNamedImports(names) && names.elements.length ? [names] : [];
  });
}

/**
 * The name an import already gives Core's `name`, when every place the file writes that name
 * stands for it: a local that shadows it, anywhere in the file, rules it out.
 */
function importedAs(scan: Scan, name: string) {
  const element = coreLists(scan.source)
    .flatMap(({ elements }) => elements)
    .find((each) => !each.isTypeOnly && (each.propertyName ?? each.name).text === name);
  const local = element?.name.text;
  const places = local === undefined ? [] : (scan.idents.get(local) ?? []);
  return places.every((place) => coreNameOf(scan.checker, place) === name) ? local : undefined;
}

/** `name`, or `name2`, `name3`...: the first that the file does not write anywhere. */
function freeName(scan: Scan, name: string) {
  let local = name;
  for (let n = 2; scan.idents.has(local); n++) local = `${name}${n}`;
  return local;
}

/** The name the file uses for Core's `name`: its import's, or a free one the rewrite imports. */
function nameFor(scan: Scan, name: string) {
  const known = scan.names.get(name);
  // Stryker disable next-line ConditionalExpression: without the kept name, the same one is made
  if (known) return known.local;

  const own = importedAs(scan, name);
  const named =
    own === undefined
      ? { local: freeName(scan, name), imported: false }
      : { local: own, imported: true };
  scan.names.set(name, named);
  return named.local;
}

/** A member of an object literal written as `name: x` or `{ name }`. */
type Member = PropertyAssignment | ShorthandPropertyAssignment;

const isMember = (member: ObjectLiteralElementLike): member is Member =>
  isPropertyAssignment(member) || isShorthandPropertyAssignment(member);

/** The member `name` of an object literal, written as `name: x` or `{ name }`. */
function memberOf(object: ObjectLiteralExpression, name: string): Member | undefined {
  return object.properties
    .filter(isMember)
    .find((member) => isIdentifier(member.name) && member.name.text === name);
}

/** The span a removed member takes, with the comma and spaces after it. */
function removalOf(scan: Scan, object: ObjectLiteralExpression, member: Node): Edit {
  const { text } = scan.source;
  let end = member.end;

  while (end < object.end && /\s/.test(text[end]!)) end++;
  if (text[end] === ",") end++;
  while (end < object.end && /[ \t]/.test(text[end]!)) end++;
  return { start: member.pos, end, text: text[member.pos] === " " ? " " : "" };
}

/** A type the checker cannot vouch for: `any` or `unknown`. */
const isUnsure = (type: Type) => (type.flags & (TypeFlags.Any | TypeFlags.Unknown)) !== 0;

/** Whether a value is what `withTrace` gives: its `config` is Core's. */
const isTraced = (checker: Typed.Checker, type: Type) =>
  isCorePackageSymbol(checker.getNonNullableType(type).getProperty("config"));

/** Whether a call's own value is Core's `name`: `withTrace({ ... })`, `withRemoteDataServer()`. */
const isCalled = (checker: Typed.Checker, value: Node, name: string) =>
  isCallExpression(value) && calleeOf(checker, value) === name;

/** Core's keyed twin of a call that takes `mode: "keyed"`; none for another call. */
function keyedNameOf(callee: string) {
  if (callee === "data") return "keyedData";
  return callee === "resource" ? "keyedResource" : undefined;
}

/** A `mode` the rewrite cannot read: its value is not a string literal. */
const isOpenMode = (mode: Member | undefined): mode is Member =>
  mode !== undefined && !(isPropertyAssignment(mode) && isStringLiteral(mode.initializer));

const isKeyedMode = (mode: Member | undefined): mode is PropertyAssignment =>
  mode !== undefined &&
  isPropertyAssignment(mode) &&
  isStringLiteral(mode.initializer) &&
  mode.initializer.text === "keyed";

/** Whether a call's options make it keyed: `mode: "keyed"`, or a resource's `config`. */
const isKeyedOptions = (options: ObjectLiteralExpression, next: string) =>
  isKeyedMode(memberOf(options, "mode")) ||
  (next === "keyedResource" && memberOf(options, "config") !== undefined);

/**
 * Renames what a call calls. `core.data` keeps its namespace when it has Core's `next`; a barrel
 * of only some of Core's names, or a bare name, takes the file's own import of `next`.
 */
function renameCall(scan: Scan, call: CallExpression, next: string): void {
  const target = call.expression;
  if (isPropertyAccessExpression(target) && isCoreMember(scan.checker, target.expression, next)) {
    scan.edits.push({ start: target.name.getStart(), end: target.name.end, text: next });
    return;
  }

  scan.edits.push({ start: target.getStart(), end: target.end, text: nameFor(scan, next) });
}

/** A `mode` each of whose values is a string other than `"keyed"`. */
function isOtherMode(type: Type) {
  const words = type.isUnionType() ? type.getTypes() : [type];
  return words.every((word) => word.isStringLiteralType() && word.value !== "keyed");
}

/** Whether options the rewrite cannot read may make a call keyed, by their type. */
function mayBeKeyed(scan: Scan, options: Node, next: string) {
  const { checker } = scan;
  const type = checker.getTypeAtLocation(options);
  if (isUnsure(type)) return true;

  const mode = type.getProperty("mode");
  if (mode && !isOtherMode(checker.getNonNullableType(checker.getTypeOfSymbol(mode)))) return true;
  return next === "keyedResource" && type.getProperty("config") !== undefined;
}

/** Options a rewrite reads member by member: an object literal with no spread. */
const isPlainLiteral = (node: Node): node is ObjectLiteralExpression =>
  isObjectLiteralExpression(node) && !node.properties.some(isSpreadAssignment);

/** `data({ mode: "keyed" })` becomes `keyedData({ ... })`, and a keyed or configured resource. */
function keyedCall(scan: Scan, call: CallExpression, callee: string): void {
  const next = keyedNameOf(callee);
  const [options] = call.arguments;
  if (!next || !options) return;

  const why = next === "keyedData" ? whyOf.data : whyOf.resource;
  if (!isPlainLiteral(options)) {
    if (mayBeKeyed(scan, options, next)) leave(scan, options, why);
    return;
  }
  keyedLiteral(scan, call, options, next, why);
}

/** Literal options: a `mode` the rewrite cannot read is left; keyed ones are renamed. */
function keyedLiteral(
  scan: Scan,
  call: CallExpression,
  options: ObjectLiteralExpression,
  next: string,
  why: string,
): void {
  const mode = memberOf(options, "mode");
  if (isOpenMode(mode)) {
    leave(scan, mode, why);
    return;
  }
  if (!isKeyedOptions(options, next)) return;

  renameCall(scan, call, next);
  if (isKeyedMode(mode)) scan.edits.push(removalOf(scan, options, mode));
}

/** Whether a value of this type holds an `observe` that `withTrace` did not give. */
function hasPlainObserve(scan: Scan, node: Node) {
  const { checker } = scan;
  const member = checker.getTypeAtLocation(node).getProperty("observe");
  return member !== undefined && !isTraced(checker, checker.getTypeOfSymbol(member));
}

/** `{ observe }` becomes `{ observe: withTrace(observe) }`, unless it is wrapped. */
function observeShorthand(scan: Scan, member: ShorthandPropertyAssignment): void {
  const { checker } = scan;
  const type = checker.getTypeAtLocation(member.name);
  if (isUnsure(type)) {
    leave(scan, member, whyOf.observe);
    return;
  }
  if (isTraced(checker, type)) return;

  const name = member.name.getText();
  const text = `${name}: ${nameFor(scan, "withTrace")}(${name})`;
  scan.edits.push({ start: member.name.getStart(), end: member.name.end, text });
}

/** `observe: x` becomes `observe: withTrace(x)`, unless wrapped; a value of no known type is left. */
function observeMember(scan: Scan, member: Member): void {
  const { checker } = scan;
  if (isShorthandPropertyAssignment(member)) {
    observeShorthand(scan, member);
    return;
  }

  const value = member.initializer;
  // Stryker disable next-line StringLiteral: a wrapped value is traced by its type too, below
  if (isCalled(checker, value, "withTrace")) return;
  // Stryker disable next-line ConditionalExpression: a literal is not unsure and not traced
  if (!isObjectLiteralExpression(value)) {
    const type = checker.getTypeAtLocation(value);
    if (isUnsure(type)) leave(scan, member, whyOf.observe);
    if (isUnsure(type) || isTraced(checker, type)) return;
  }
  scan.edits.push(at(value.getStart(), `${nameFor(scan, "withTrace")}(`), at(value.end, ")"));
}

/** The `observe` of a scope's options; a spread or a variable that may hold a plain one is left. */
function scopeOptions(scan: Scan, call: CallExpression, callee: string): void {
  const [options] = call.arguments;
  if (!isScopeCall(callee) || !options) return;
  if (isObjectLiteralExpression(options)) {
    scopeMembers(scan, options);
    return;
  }
  if (hasPlainObserve(scan, options)) leave(scan, options, whyOf.observe);
}

/** The `observe` of a scope's literal options, and each spread that may hold a plain one. */
function scopeMembers(scan: Scan, options: ObjectLiteralExpression): void {
  const observe = memberOf(options, "observe");
  for (const member of options.properties) {
    if (isSpreadAssignment(member)) {
      if (hasPlainObserve(scan, member.expression)) leave(scan, member, whyOf.observe);
    } else if (observe && member === observe) {
      observeMember(scan, observe);
    }
  }
}

/** Whether a call installs a remoteData board: its callee has Core's `status` and `part`. */
function isBoard(checker: Typed.Checker, call: CallExpression) {
  const type = checker.getTypeAtLocation(call.expression);
  return (
    isCorePackageSymbol(type.getProperty("status")) && isCorePackageSymbol(type.getProperty("part"))
  );
}

/** A flag the rewrite cannot vouch for: of no known type, or a boolean. */
const isFlag = (type: Type) => isUnsure(type) || (type.flags & TypeFlags.BooleanLike) !== 0;

/** Board options the rewrite cannot read, whose `serve` may be a flag: left to the writer. */
function servedOptions(scan: Scan, call: CallExpression, options: Node): void {
  const { checker } = scan;
  const type = checker.getTypeAtLocation(options);
  const serve = type.getProperty("serve");
  const mayServe =
    isUnsure(type) || (serve !== undefined && isFlag(checker.getTypeOfSymbol(serve)));
  if (mayServe && isBoard(checker, call)) leave(scan, options, whyOf.serve);
}

/** A board's `serve: true` becomes `serve: withRemoteDataServer()`; a flag of another value is left. */
function serveOption(scan: Scan, call: CallExpression): void {
  const [options] = call.arguments;
  if (!options) return;
  if (isPlainLiteral(options)) {
    literalServe(scan, call, options);
  } else {
    servedOptions(scan, call, options);
  }
}

/** The `serve` of a board call's literal options: `true` is rewritten, a flag is left. */
function literalServe(scan: Scan, call: CallExpression, options: ObjectLiteralExpression): void {
  const member = memberOf(options, "serve");
  if (!member || !isBoard(scan.checker, call)) return;

  const value = isPropertyAssignment(member) ? member.initializer : member.name;
  if (isPropertyAssignment(member) && value.getText() === "true") {
    const text = `${nameFor(scan, "withRemoteDataServer")}()`;
    scan.edits.push({ start: value.getStart(), end: value.end, text });
    return;
  }
  // Stryker disable next-line StringLiteral: the plugin is no flag, so the next line leaves it too
  if (isCalled(scan.checker, value, "withRemoteDataServer")) return;

  if (isFlag(scan.checker.getTypeAtLocation(value))) leave(scan, member, whyOf.serve);
}

/** Whether a literal has a member named `run`: `run: x`, `{ run }` or `run() {}`. */
const hasRun = (object: ObjectLiteralExpression) =>
  object.properties.some((member) => {
    const name = memberName(member);
    return name !== undefined && isIdentifier(name) && name.text === "run";
  });

/**
 * An inline `scope.run({ depends, run })` on a Core scope has no rewrite: the writer declares one.
 * Options in a variable are inline when their `run` is not Core's own.
 */
function inlineRun(scan: Scan, call: CallExpression, callee: string | undefined): void {
  const [first] = call.arguments;
  if ((callee !== "run" && callee !== "settle") || !first) return;
  if (isInline(scan, first)) leave(scan, call, whyOf.run);
}

/** A run's options of its own: a literal with a `run`, or a value whose `run` is not Core's. */
function isInline(scan: Scan, first: Node) {
  // Stryker disable next-line ConditionalExpression: a literal's type gives the same answer
  if (isObjectLiteralExpression(first)) return hasRun(first);

  const type = scan.checker.getTypeAtLocation(first);
  const run = type.getProperty("run");
  return isUnsure(type) || (run !== undefined && !isCorePackageSymbol(run));
}

/** Options of each call that a rewrite reads by type, with what the call calls: one batch. */
function askIndirect(checker: Typed.Checker, source: SourceFile): void {
  // Stryker disable all: the batch only asks early; each type asked alone is the same
  const nodes: Node[] = [];
  const visit = (node: Node): void => {
    const [first] = isCallExpression(node) ? node.arguments : [];
    if (isCallExpression(node) && first && !isPlainLiteral(first)) {
      nodes.push(node.expression, first);
    }
    node.forEachChild(visit);
  };
  visit(source);
  checker.askTypesOf(nodes);
  // Stryker restore all
}

/** Adds each name the rewrite wrote and no import has: to the first Core list, or one new line. */
function importEdit(scan: Scan): Edit | undefined {
  const added = [...scan.names]
    .filter(([, { imported }]) => !imported)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, { local }]) => (local === name ? name : `${name} as ${local}`));
  if (!added.length) return undefined;

  const [list] = coreLists(scan.source);
  if (list) return at(list.elements.at(-1)!.end, added.map((name) => `, ${name}`).join(""));
  const line = `import { ${added.join(", ")} } from "@tinkered/core";`;
  const last = scan.source.statements.filter(isImportDeclaration).at(-1);
  return last ? at(last.end, `\n${line}`) : at(0, `${line}\n`);
}

/** The text with each edit made, from the end, so no edit moves the span of another. */
function applied(text: string, edits: readonly Edit[]) {
  return [...edits]
    .sort((a, b) => b.start - a.start || b.end - a.end)
    .reduce((out, { start, end, text: put }) => out.slice(0, start) + put + out.slice(end), text);
}

/** The edits one file needs, and the lines of each place it leaves to the writer. */
function editsIn(checker: Typed.Checker, source: SourceFile) {
  const scan: Scan = {
    checker,
    source,
    idents: identsOf(source),
    edits: [],
    names: new Map(),
    byHand: [],
  };
  // Stryker disable next-line CallExpression: the batch only asks early
  askIndirect(checker, source);
  const visit = (node: Node): void => {
    if (isCallExpression(node)) {
      const callee = calleeOf(checker, node);
      // Stryker disable ConditionalExpression: with no Core name, neither call does a thing
      if (callee) keyedCall(scan, node, callee);
      if (callee) scopeOptions(scan, node, callee);
      // Stryker restore ConditionalExpression
      inlineRun(scan, node, callee);
      serveOption(scan, node);
    }
    node.forEachChild(visit);
  };
  visit(source);

  const added = importEdit(scan);
  const edits = added ? [...scan.edits, added] : scan.edits;
  const byHand = scan.byHand.map(({ node, why }) => ({
    line: source.getLineAndCharacterOfPosition(node.getStart()).line + 1,
    why,
  }));
  return { text: edits.length ? applied(source.text, edits) : undefined, byHand };
}

/**
 * The `0.64.0 size-split` codemod. Only where the checker says the API is the `@tinkered/core`
 * package's, by the package of its declaration, not by its path:
 * - `observe: x` of a scope's options becomes `observe: withTrace(x)`, unless `x` is wrapped;
 * - `data` or `resource` with `mode: "keyed"`, or a `resource` with `config`, becomes
 *   `keyedData` or `keyedResource`;
 * - a remoteData board's `serve: true` becomes `serve: withRemoteDataServer()`.
 * A name it writes is the one the file imports, or a free one it imports; a namespace keeps its
 * call only when it has Core's new name. An inline run, a value of no known type, options in a
 * spread or a variable that may be keyed or served, and a `mode` or `serve` of another value
 * are left to the writer, each with what to do. A second run changes nothing.
 */
export function sizeSplit(app: Typed.App): Codemod.Result {
  const { root, project, held } = app;
  if (!project) return { texts: new Map(), byHand: [] };
  const files = [...held].flatMap((name) => {
    const path = relative(root, name).replaceAll("\\", "/");
    const outside = path.startsWith("../") || path.includes("node_modules/");
    const source =
      outside || !codeFile.test(path) ? undefined : project.program.getSourceFile(name);
    return source && !source.isDeclarationFile ? [{ path, source }] : [];
  });
  const checker = checkerOf(
    app,
    project,
    new Trace(app),
    files.map(({ source }) => source),
  );

  const texts = new Map<string, string>();
  const byHand: Codemod.ByHand[] = [];
  for (const { path, source } of files) {
    const found = editsIn(checker, source);
    if (found.text !== undefined && found.text !== source.text) texts.set(path, found.text);
    byHand.push(...found.byHand.map((place) => ({ path, ...place })));
  }
  return { texts, byHand };
}
