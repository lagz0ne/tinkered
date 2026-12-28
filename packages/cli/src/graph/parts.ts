import { dirname, join } from "node:path/posix";

import { SyntaxKind } from "typescript-api/ast";
import type {
  ClassDeclaration,
  ExportDeclaration,
  Expression,
  FunctionDeclaration,
  Identifier,
  ImportDeclaration,
  NewExpression,
  Node,
  SourceFile,
  Statement,
  VariableDeclaration,
} from "typescript-api/ast";
import {
  isAsExpression,
  isBindingElement,
  isCallExpression,
  isClassDeclaration,
  isClassExpression,
  isElementAccessExpression,
  isExportAssignment,
  isExportDeclaration,
  isFunctionDeclaration,
  isIdentifier,
  isImportDeclaration,
  isInterfaceDeclaration,
  isMetaProperty,
  isNamedImports,
  isNewExpression,
  isNonNullExpression,
  isObjectBindingPattern,
  isObjectLiteralExpression,
  isParenthesizedExpression,
  isPropertyAccessExpression,
  isPropertyAssignment,
  isSatisfiesExpression,
  isShorthandPropertyAssignment,
  isStringLiteral,
  isTypeAliasDeclaration,
  isVariableDeclaration,
  isVariableStatement,
} from "typescript-api/ast/is";
import { SymbolFlags } from "typescript-api/sync";
import type { NodeHandle, Symbol as TsSymbol } from "typescript-api/sync";

import type { Exits } from "@/exits";
import { codeIn, isSeldomAsked, isStringLiteralLike, isType, memberName } from "@/typed";
import type { Typed } from "@/typed";

import { isFunction, namesIn, wholeOf } from "./change";
import type { Code } from "./code";
import { coreName, keyText, labelIn, memberOf, propertyAt } from "./units";

/**
 * The top-level parts of a file and what each one uses: the facts behind `tinker/unused`
 * (ADR 0237). A part is a `const`, a function or a class of the file, or one export of a capsule.
 */
export declare namespace Parts {
  /** A unit that a part makes, by the Core function that makes it. */
  type Unit = { made: string; label: string; line: number };

  /**
   * What other code names, as a text: the file, a tab, then `open` for a part, `mail.send` for a
   * member of one, `mail()` for a capsule that is only installed, and `*` for each part.
   */
  type Use = string;

  type Part = {
    /** What other code calls it: none for a statement that only runs. */
    names: string[];
    /** Whether it runs when its file is loaded: it is used as soon as the file is. */
    isRun: boolean;
    units: Unit[];
    uses: Use[];
    /** What each operation of the part uses. `uses` has only what the code beside them does. */
    ops: { label: string; uses: Use[] }[];
    /** Whether it is a capsule with hooks: they see each write to a cell that it exports. */
    hasHooks?: true;
  };

  /** `loads` are the files of the app that are loaded with this one. */
  type Own = { loads: string[]; parts: Part[] };

  /** The file that an import of a file names, when it is one of the app. */
  type Resolve = (name: string) => string | undefined;

  /** What reads the parts of one file. */
  type Reader = { checker: Typed.Checker; code: Code; resolve: Resolve };
}

/** The text of a use, from the file and the name of what it uses. */
export const useOfPart = (path: string, name: string): Parts.Use => `${path}\t${name}`;

/** The functions of Core that make a unit with a name in the graph: a call only makes a value. */
const isUnit = (made: string) => ["capsule", "data", "operation", "resource", "tag"].includes(made);

/** Whether a value does something when it is made: a call may put what it is given anywhere. */
function doesWork(node: Node): boolean {
  if (isFunction(node) || isClassExpression(node)) return false;
  const made = isCallExpression(node) ? coreName(node) : undefined;
  if (made !== undefined && isUnit(made)) return false;
  return isRunning(node) || node.forEachChild((child) => doesWork(child) || undefined) === true;
}

const isRunning = ({ kind }: Node) =>
  kind === SyntaxKind.CallExpression ||
  kind === SyntaxKind.NewExpression ||
  kind === SyntaxKind.TaggedTemplateExpression;

/** Whether a declaration is of a kind that a file can have at its top, and another file can name. */
const isDeclared = (kind: SyntaxKind) =>
  kind === SyntaxKind.VariableDeclaration ||
  kind === SyntaxKind.BindingElement ||
  kind === SyntaxKind.FunctionDeclaration ||
  kind === SyntaxKind.ClassDeclaration ||
  kind === SyntaxKind.ExportAssignment;

/** Whether a declaration is at the top of its file, and not a name inside a function. */
function isTop(node: Node) {
  const whole = wholeOf(node);
  const { parent } = isVariableDeclaration(whole) ? whole.parent.parent : whole;
  return parent.kind === SyntaxKind.SourceFile;
}

/** The keys that `const { send, all: list } = mail` takes, when each is written and no rest is. */
function keysTaken({ parent }: Node) {
  const name = isVariableDeclaration(parent) ? parent.name : undefined;
  if (!name || !isObjectBindingPattern(name)) return undefined;
  const keys = name.elements.map((each) =>
    isBindingElement(each) && !each.dotDotDotToken
      ? keyText(each.propertyName ?? each.name)
      : undefined,
  );
  return keys.includes(undefined) ? undefined : keys;
}

/** Whether an expression only gives a value on: a list, `...(on ? [mail] : [])`, `on && mail`. */
const isPassed = ({ kind }: Node) =>
  kind === SyntaxKind.ArrayLiteralExpression ||
  kind === SyntaxKind.SpreadElement ||
  kind === SyntaxKind.ParenthesizedExpression ||
  kind === SyntaxKind.ConditionalExpression ||
  kind === SyntaxKind.BinaryExpression;

/** Whether a use only puts a capsule in a list of `capsules`: `capsules: [mail({ dir })]`. */
function isInstalled(use: Node): boolean {
  const { parent } = use;
  if (isPropertyAssignment(parent)) return keyText(parent.name) === "capsules";
  return isPassed(parent) && isInstalled(parent);
}

/** Whether a node has the value of its `expression`. */
const isWrapped = (node: Node) =>
  isParenthesizedExpression(node) ||
  isAsExpression(node) ||
  isSatisfiesExpression(node) ||
  isNonNullExpression(node);

/** A use of a name: `open`, or `tools.open`, with what is only written around it. */
function useOf(name: Identifier): Node {
  const { parent } = name;
  let use: Node = isPropertyAccessExpression(parent) && parent.name === name ? parent : name;
  while (isWrapped(use.parent)) use = use.parent;
  return use;
}

/** The member that is read of a name: `send` for `mail.send` and for `mail["send"]`. */
function memberRead(name: Identifier, use: Node) {
  const [read] = [name.parent, use.parent].flatMap((each) => {
    const isRead = isPropertyAccessExpression(each) || isElementAccessExpression(each);
    const found = isRead ? memberOf(each) : undefined;
    return found && (found.on === name || found.on === use) ? [found.key] : [];
  });
  return read;
}

/** The parts of what a name stands for that this use asks for: none for all of it. */
function askedOf(name: Identifier): string[] {
  const use = useOf(name);
  const read = memberRead(name, use);
  const keys = read === undefined ? keysTaken(use) : [read];
  if (keys) return keys.map((key) => `.${key}`);

  const { parent } = use;
  const filled = isCallExpression(parent) && parent.expression === use ? parent : use;
  return isInstalled(filled) ? ["()"] : [];
}

function usesAsked(name: Identifier, part: Parts.Use) {
  const asked = askedOf(name);
  return asked.length ? asked.map((each) => `${part}${each}`) : [part];
}

/** The names that a file has at its top: those it imports, and those it makes. */
const topNames = ({ statements }: SourceFile, pieces: readonly Piece[]) =>
  new Set([
    ...pieces.flatMap(({ names }) => names),
    ...statements.flatMap((statement) => {
      const clause = isImportDeclaration(statement) ? statement.importClause : undefined;
      const named = clause?.namedBindings;
      const each = named && isNamedImports(named) ? named.elements : [named];
      return [clause, ...each].flatMap((one) => one?.name?.text ?? []);
    }),
  ]);

/** The name that a chain of members starts with: `ops` of `ops.mail.send`. */
function rootOf(name: Identifier) {
  let from: Node = name;
  while (isPropertyAccessExpression(from.parent) && from.parent.name === from) {
    from = from.parent.expression;
    while (isPropertyAccessExpression(from)) from = from.expression;
  }
  return isIdentifier(from) ? from.text : undefined;
}

/** Whether a name may stand for a part: no other name of the file can, so no other is asked. */
function isAsked(name: Identifier, top: ReadonlySet<string>) {
  const root = rootOf(name);
  return root !== undefined && top.has(root) && !isSeldomAsked(name);
}

/** The names of a file to ask the types about before its parts are read. */
export function askedIn(source: SourceFile) {
  const top = topNames(source, source.statements.flatMap(piecesIn));
  return codeIn(source)
    .filter(isIdentifier)
    .filter((name) => isAsked(name, top));
}

/** What the names of one file stand for, among the parts of all files. */
class Names {
  private checker: Typed.Checker;
  private code: Code;
  private path: string;
  private resolve: Parts.Resolve;
  private top: ReadonlySet<string>;

  constructor({ checker, code, resolve }: Parts.Reader, path: string, top: ReadonlySet<string>) {
    this.checker = checker;
    this.code = code;
    this.path = path;
    this.resolve = resolve;
    this.top = top;
  }

  /** What a name or a file's name in the code uses: none when it is no code of the app. */
  usesAt(node: Node): Parts.Use[] | undefined {
    if (isIdentifier(node)) return this.named(node);
    const asked = fileAsked(node);
    if (asked === undefined) return undefined;
    const path = isCallExpression(node) ? this.resolve(asked) : join(dirname(this.path), asked);
    return path ? [useOfPart(path, "*")] : undefined;
  }

  private named(name: Identifier): Parts.Use[] | undefined {
    const symbol = this.symbolOf(name);
    const handle = symbol?.valueDeclaration;
    if (!symbol || !handle || handle.path.includes("/node_modules/")) return undefined;

    const path = this.code.trace.pathOf(handle.path);
    if (handle.kind === SyntaxKind.SourceFile) {
      return isPart(name) ? undefined : [useOfPart(path, "*")];
    }
    return this.isPartOf(path, handle) ? usesAsked(name, useOfPart(path, symbol.name)) : undefined;
  }

  /** Whether a declaration makes a part of a file: another file can name no other. */
  private isPartOf(path: string, handle: NodeHandle) {
    if (!isDeclared(handle.kind)) return false;
    if (path !== this.path) return true;
    const node = this.checker.nodeOf(handle);
    return node !== undefined && isTop(node);
  }

  private symbolOf(name: Identifier): TsSymbol | undefined {
    if (!isAsked(name, this.top)) return undefined;
    const { parent } = name;
    const symbol = isShorthandPropertyAssignment(parent)
      ? this.checker.getShorthandAssignmentValueSymbol(parent)
      : this.checker.getSymbolAtLocation(name);
    return symbol && symbol.flags & SymbolFlags.Alias
      ? this.checker.getAliasedSymbol(symbol)
      : symbol;
  }
}

/** Whether only a member of a namespace is read: that member is a name of its own. */
function isPart(name: Identifier) {
  const use = useOf(name);
  return isPropertyAccessExpression(use.parent) && use.parent.expression === use;
}

const isUrl = ({ expression, arguments: given }: NewExpression) =>
  isIdentifier(expression) &&
  expression.text === "URL" &&
  given?.[1] !== undefined &&
  isPropertyAccessExpression(given[1]) &&
  isMetaProperty(given[1].expression);

/** The file that `import("./page")` or `new URL("./worker.ts", import.meta.url)` names. */
function fileAsked(node: Node) {
  const isImport = isCallExpression(node) && node.expression.kind === SyntaxKind.ImportKeyword;
  if (!isImport && !(isNewExpression(node) && isUrl(node))) return undefined;
  const [name] = node.arguments ?? [];
  return name && isStringLiteralLike(name) ? name.text : undefined;
}

/** Whether an import or an export of another file is gone when the types are. */
const isOfTypes = (statement: ImportDeclaration | ExportDeclaration) =>
  isExportDeclaration(statement)
    ? statement.isTypeOnly
    : statement.importClause?.phaseModifier === SyntaxKind.TypeKeyword;

/** The files that are loaded with this one. */
function loadsOf({ statements }: SourceFile, resolve: Parts.Resolve) {
  return statements.flatMap((statement) => {
    const isImport = isImportDeclaration(statement) || isExportDeclaration(statement);
    const from = isImport && !isOfTypes(statement) ? statement.moduleSpecifier : undefined;
    return (from && isStringLiteral(from) && resolve(from.text)) || [];
  });
}

/** Some code of a file as a part, before it is read. */
type Piece = { names: string[]; code: Node; isRun?: boolean; without?: Node; hasHooks?: true };

/** The exports of a capsule that are written in place. */
function exportsIn(value: Expression | undefined) {
  if (!value || !isCallExpression(value) || coreName(value) !== "capsule") return undefined;
  const [options] = value.arguments;
  const exported = propertyAt(options, "exports");

  const record = exported && isPropertyAssignment(exported) ? exported.initializer : undefined;
  if (!record || !isObjectLiteralExpression(record)) return undefined;
  return { record, hasHooks: propertyAt(options, "hooks") !== undefined };
}

/** A `const` is one part, but for a capsule: each of its exports is a part of its own. */
function piecesOf(made: VariableDeclaration): Piece[] {
  const names = namesIn(made.name).map(({ text }) => text);
  const exported = exportsIn(made.initializer);
  if (!exported) return [{ names, code: made, isRun: doesWork(made) }];

  const { record, hasHooks } = exported;
  const members = record.properties.map((property) => ({
    names: names.map((name) => `${name}.${keyText(memberName(property)) ?? "*"}`),
    code: property,
  }));
  return [{ names, code: made, without: record, ...(hasHooks && { hasHooks }) }, ...members];
}

/** What other files call a function or a class of a file. */
const namesMade = ({ name, modifiers }: FunctionDeclaration | ClassDeclaration) => [
  ...(name ? [name.text] : []),
  ...(modifiers?.some(({ kind }) => kind === SyntaxKind.DefaultKeyword) ? ["default"] : []),
];

/** An import, an export list or a type: the first two are in what a name stands for. */
const doesNothing = (statement: Statement) =>
  isImportDeclaration(statement) ||
  isExportDeclaration(statement) ||
  isInterfaceDeclaration(statement) ||
  isTypeAliasDeclaration(statement);

function piecesIn(statement: Statement): Piece[] {
  if (isVariableStatement(statement)) {
    return statement.declarationList.declarations.flatMap(piecesOf);
  }
  if (isFunctionDeclaration(statement) || isClassDeclaration(statement)) {
    return [{ names: namesMade(statement), code: statement }];
  }
  if (isExportAssignment(statement)) {
    const { expression } = statement;
    return [{ names: ["default"], code: expression, isRun: doesWork(expression) }];
  }
  return doesNothing(statement) ? [] : [{ names: [], code: statement, isRun: true }];
}

/** The unit that a call of Core makes, when its label is written. */
function unitAt(node: Node, source: SourceFile): Parts.Unit | undefined {
  const made = isCallExpression(node) ? coreName(node) : undefined;
  const label = isCallExpression(node) ? labelIn(node.arguments[0]) : undefined;
  if (!made || !label || !isUnit(made)) return undefined;
  return { made, label, line: source.getLineAndCharacterOfPosition(node.getStart()).line + 1 };
}

function partOf(names: Names, path: string, source: SourceFile, piece: Piece): Parts.Part {
  const units: Parts.Unit[] = [];
  const ops: { label: string; uses: Set<Parts.Use> }[] = [];
  const own = new Set(piece.names.map((name) => useOfPart(path, name)));
  /** The uses that the code of a node adds to: an operation has its own. */
  const usesIn = (node: Node, uses: Set<Parts.Use>) => {
    const unit = unitAt(node, source);
    if (unit) units.push(unit);
    if (unit?.made !== "operation") return uses;

    const inside = new Set<Parts.Use>();
    ops.push({ label: unit.label, uses: inside });
    return inside;
  };

  const visit = (node: Node, uses: Set<Parts.Use>): void => {
    if (isType(node) || node === piece.without) return;
    const inside = usesIn(node, uses);

    for (const use of names.usesAt(node) ?? []) if (!own.has(use)) inside.add(use);
    node.forEachChild((child) => visit(child, inside));
  };

  const uses = new Set<Parts.Use>();
  visit(piece.code, uses);
  return {
    names: piece.names,
    isRun: piece.isRun ?? false,
    units,
    uses: [...uses],
    ops: ops.map((op) => ({ label: op.label, uses: [...op.uses] })),
    ...(piece.hasHooks && { hasHooks: true }),
  };
}

/** The parts of one file, by its code and by what its names stand for. */
export function partsIn(reader: Parts.Reader, { path, source }: Exits.File): Parts.Own {
  const pieces = source.statements.flatMap(piecesIn);
  const names = new Names(reader, path, topNames(source, pieces));
  return {
    loads: [...new Set(loadsOf(source, reader.resolve))],
    parts: pieces.map((piece) => partOf(names, path, source, piece)),
  };
}
