import { SyntaxKind } from "typescript-api/ast";
import type { Expression, Identifier, Node, SourceFile, TypeNode } from "typescript-api/ast";
import {
  isArrayLiteralExpression,
  isArrowFunction,
  isAsExpression,
  isBinaryExpression,
  isCallExpression,
  isDeleteExpression,
  isElementAccessExpression,
  isFunctionExpression,
  isIdentifier,
  isImportDeclaration,
  isImportSpecifier,
  isNamespaceImport,
  isNewExpression,
  isNonNullExpression,
  isObjectLiteralExpression,
  isParenthesizedExpression,
  isPostfixUnaryExpression,
  isPrefixUnaryExpression,
  isPropertyAccessExpression,
  isRegularExpressionLiteral,
  isSatisfiesExpression,
  isVariableDeclaration,
} from "typescript-api/ast/is";

/** The methods that change the list, the map or the set they are called on. */
const changers = new Set(
  "set add delete clear push pop shift unshift splice sort reverse fill copyWithin append".split(
    " ",
  ),
);

/** `Object`'s own calls that change their first argument. */
const patches = new Set(["assign", "defineProperty", "defineProperties", "setPrototypeOf"]);

/** The holders the language has: one made with no argument is made to be filled. */
const holders = new Set(["Map", "Set", "WeakMap", "WeakSet", "Array"]);

/** A value without the words around it: `(x as T)!` is `x`. */
function bare(node: Expression): Expression {
  const isWrapped =
    isParenthesizedExpression(node) ||
    isAsExpression(node) ||
    isSatisfiesExpression(node) ||
    isNonNullExpression(node);
  return isWrapped ? bare(node.expression) : node;
}

/** `=`, `+=`, `??=` and the rest. */
const isAssignment = (kind: SyntaxKind) =>
  kind >= SyntaxKind.FirstAssignment && kind <= SyntaxKind.LastAssignment;

/** The names of `buckets.get(key).rows`, from its root: a call gives a part of what it is on. */
function chainOf(node: Expression): string[] {
  const value = bare(node);
  if (isIdentifier(value)) return [value.text];
  if (isPropertyAccessExpression(value)) return [...chainOf(value.expression), value.name.text];
  const isPart = isElementAccessExpression(value) || isCallExpression(value);
  return isPart ? chainOf(value.expression) : [];
}

/** `++` and `--`. */
const steps = new Set([SyntaxKind.PlusPlusToken, SyntaxKind.MinusMinusToken]);

/** The value a call changes in place: `rows.push(x)`, `Object.assign(hits, more)`. */
function changedByCall(node: Node) {
  if (!isCallExpression(node) || !isPropertyAccessExpression(node.expression)) return undefined;

  const { expression, name } = node.expression;
  if (expression.getText() === "Object" && patches.has(name.text)) return node.arguments[0];
  return changers.has(name.text) ? expression : undefined;
}

/** The value a node changes in place: `hits.n += 1`, `delete hits.n`, `rows.push(x)`. */
function changedBy(node: Node): Expression | undefined {
  if (isBinaryExpression(node) && isAssignment(node.operatorToken.kind)) return node.left;
  if (isPrefixUnaryExpression(node) || isPostfixUnaryExpression(node)) {
    return steps.has(node.operator) ? node.operand : undefined;
  }
  return isDeleteExpression(node) ? node.expression : changedByCall(node);
}

/** The names a change in place counts for: `hits`, and `all.hits` when `all` may be a module. */
function namesOf(value: Expression | undefined) {
  const [root, member] = value ? chainOf(value) : [];
  if (root === undefined) return [];
  return member === undefined ? [root] : [root, `${root}.${member}`];
}

/** Another name for a value, or for a part of it: `const all = hits`. */
function aliasAt(node: Node) {
  if (!isVariableDeclaration(node) || !node.initializer || !isIdentifier(node.name)) {
    return undefined;
  }
  const [source] = chainOf(node.initializer);
  return source === undefined ? undefined : { name: node.name.text, source };
}

/**
 * The outer `const` values the app's code changes in place, by name: in the file that declares
 * one, or in a file that imports it, under another name too. By name, not by symbol: a second
 * value with the same name in one file counts as well, so an answer is never called steady
 * by mistake.
 */
export class HeldState {
  private readonly inFile = new Map<string, Set<string>>();
  private readonly imported = new Set<string>();

  constructor(files: readonly SourceFile[]) {
    for (const file of files) this.read(file);
  }

  isChanged(name: string, file: string) {
    return this.imported.has(name) || this.inFile.get(file)?.has(name) === true;
  }

  /** A set gives what is added while it is read: `const b = a; const c = b` is followed back. */
  private read(file: SourceFile) {
    const changed = new Set<string>();
    const sources = new Map<string, string>();
    const visit = (node: Node) => {
      for (const name of namesOf(changedBy(node))) changed.add(name);
      const alias = aliasAt(node);
      if (alias) sources.set(alias.name, alias.source);
      node.forEachChild(visit);
    };
    visit(file);

    for (const name of changed) {
      const source = sources.get(name);
      if (source !== undefined) changed.add(source);
    }

    this.inFile.set(file.fileName, changed);
    for (const statement of file.statements) {
      if (isImportDeclaration(statement)) this.share(statement, changed);
    }
  }

  /** The names other files export that this one changes: `import { hits as h }`, `all.hits`. */
  private share(node: Node, changed: ReadonlySet<string>) {
    if (isImportSpecifier(node) && changed.has(node.name.text)) {
      this.imported.add((node.propertyName ?? node.name).text);
    }
    if (isNamespaceImport(node)) {
      const space = `${node.name.text}.`;
      const members = [...changed].filter((name) => name.startsWith(space));
      for (const name of members) this.imported.add(name.slice(space.length));
    }
    node.forEachChild((child) => this.share(child, changed));
  }
}

/** A value made with nothing in it, to be filled: `new Map()`, `[]`, `{}`. */
function isEmptyHolder(value: Expression) {
  if (isArrayLiteralExpression(value)) return value.elements.length === 0;
  if (isObjectLiteralExpression(value)) return value.properties.length === 0;
  if (!isNewExpression(value) || !isIdentifier(value.expression)) return false;
  return holders.has(value.expression.text) && !value.arguments?.length;
}

/** `readonly string[]`, `ReadonlyMap<…>`: nothing fills a value of this type. */
const isReadOnlyType = (type: TypeNode | undefined) =>
  type !== undefined && /^readonly\b/i.test(type.getText());

/** The members of a `/…/g` that go on from where the last call ended. */
const stepping = new Set(["test", "exec", "lastIndex"]);

function isStepped(name: Identifier, value: Expression) {
  const { parent } = name;
  return (
    isRegularExpressionLiteral(value) &&
    /\/\w*[gy]\w*$/.test(value.text) &&
    isPropertyAccessExpression(parent) &&
    stepping.has(parent.name.text)
  );
}

/** Whether an expression makes a value that code can change in place. */
const isMade = (value: Expression) =>
  isObjectLiteralExpression(value) || isArrayLiteralExpression(value) || isNewExpression(value);

/** Whether a name is a `const` that holds state: made empty to be filled, or changed in place. */
export function isHolder(name: Identifier, node: Node, held: HeldState) {
  if (!isVariableDeclaration(node) || !isIdentifier(node.name) || !node.initializer) return false;

  const value = bare(node.initializer);
  if (isEmptyHolder(value)) return !isReadOnlyType(node.type);
  if (!isMade(value)) return isStepped(name, value);
  return held.isChanged(node.name.text, node.getSourceFile().fileName);
}

/** A callee the reader can follow: a member, or a function written in place. */
export function isFollowed(callee: Expression) {
  const value = bare(callee);
  return (
    isPropertyAccessExpression(value) ||
    isArrowFunction(value) ||
    isFunctionExpression(value) ||
    value.kind === SyntaxKind.SuperKeyword
  );
}
