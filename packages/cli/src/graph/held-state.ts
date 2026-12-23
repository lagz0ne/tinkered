import { SyntaxKind } from "typescript-api/ast";
import type {
  BindingName,
  CallExpression,
  ClassLikeDeclaration,
  Expression,
  ForOfStatement,
  MemberName,
  NewExpression,
  Node,
  PropertyDeclaration,
  SourceFile,
} from "typescript-api/ast";
import {
  isArrowFunction,
  isBindingElement,
  isCallExpression,
  isClassDeclaration,
  isClassExpression,
  isConstructorDeclaration,
  isExportSpecifier,
  isExpressionWithTypeArguments,
  isForOfStatement,
  isFunctionDeclaration,
  isGetAccessorDeclaration,
  isIdentifier,
  isImportSpecifier,
  isMethodDeclaration,
  isNewExpression,
  isObjectLiteralExpression,
  isParameterDeclaration,
  isPropertyAccessExpression,
  isPropertyAssignment,
  isPropertyDeclaration,
  isReturnStatement,
  isShorthandPropertyAssignment,
  isTypeNode,
  isVariableDeclaration,
  isVariableDeclarationList,
} from "typescript-api/ast/is";
import { TypeFlags } from "typescript-api/sync";
import type { Type } from "typescript-api/sync";

import { isCoreFile, ownSymbol } from "@/core-code";
import { packageOf } from "@/place";
import type { Typed } from "@/typed";

import {
  holderOf,
  isAssigned,
  isChangedAt,
  isChanger,
  isFunction,
  isGlobal,
  isHostFile,
  isLook,
  isLoose,
  isName,
  namesIn,
  partOf,
  stepping,
  wholeOf,
} from "./change";

/** The calls of `Object` and `Reflect` that change their first argument. */
const patches = new Set(
  "assign defineProperty defineProperties setPrototypeOf set deleteProperty".split(" "),
);

/** The types whose values may have parts. */
const changeable =
  TypeFlags.Any |
  TypeFlags.Unknown |
  TypeFlags.Instantiable |
  TypeFlags.Object |
  TypeFlags.NonPrimitive;

/** Whether a file is of the app: not of Core, the host or a package. */
const isApp = (path: string) => !isCoreFile(path) && !isHostFile(path) && !packageOf(path);

const isStatic = ({ modifiers }: PropertyDeclaration) =>
  modifiers?.some(({ kind }) => kind === SyntaxKind.StaticKeyword) === true;

const isNamed = (node: Node) =>
  isFunctionDeclaration(node) || isMethodDeclaration(node) || isGetAccessorDeclaration(node);

const isClass = (node: Node): node is ClassLikeDeclaration =>
  isClassDeclaration(node) || isClassExpression(node);

/** A use of a member stands for the member: `this.n` for `n`. */
const usedAs = (use: MemberName): Node =>
  isPropertyAccessExpression(use.parent) && use.parent.name === use ? use.parent : use;

/** Whether a name in a value is a member's or a property's, and not a value itself. */
function isLabel(name: Node) {
  const { parent } = name;
  if (isPropertyAccessExpression(parent)) return parent.name === name;
  return isPropertyAssignment(parent) && parent.name === name;
}

/** The function some code is in. */
function functionAround(node: Node): Node {
  let at = node;
  while (at.parent && !isFunction(at) && !isConstructorDeclaration(at)) at = at.parent;
  return at;
}

/** The name a function is called by. */
function nameOfCode(code: Node) {
  const { parent } = code;
  const isValue = isPropertyAssignment(parent) || isVariableDeclaration(parent);
  const name = isValue ? parent.name : isNamed(code) ? code.name : undefined;
  return name && isName(name) ? name : undefined;
}

/** The names code gives a value it takes: `const all = hits`, `for (const row of rows)`. */
function namesAt(node: Node): (BindingName | MemberName)[] | undefined {
  if (isForOfStatement(node)) return loopNames(node);
  if (isPropertyDeclaration(node)) return isName(node.name) ? [node.name] : undefined;
  const isBinding =
    isVariableDeclaration(node) || isParameterDeclaration(node) || isBindingElement(node);
  return isBinding && node.name ? [node.name] : undefined;
}

const loopNames = ({ initializer }: ForOfStatement) =>
  isVariableDeclarationList(initializer)
    ? initializer.declarations.map(({ name }) => name)
    : undefined;

/** The name of what a call calls: `push` for `rows.push(row)`. */
const calleeOf = ({ expression }: CallExpression | NewExpression) =>
  isPropertyAccessExpression(expression) ? expression.name : expression;

/** `this.n = n` in a class's own constructor. */
function isSetUp(use: Node) {
  if (!isPropertyAccessExpression(use) || use.expression.kind !== SyntaxKind.ThisKeyword) {
    return false;
  }
  return isAssigned(use) && isConstructorDeclaration(functionAround(use));
}

/**
 * Whether a value outside a `run` keeps what a call left in it. Every use of its name in the app
 * is followed: into its parts, another name, a function it is given to, a callback. It is state
 * when a use changes it, and when a use goes where the reader has no rule: so a wrong answer is
 * "state", not "none".
 */
export class HeldState {
  private readonly checker: Typed.Checker;
  private readonly uses = new Map<string, MemberName[]>();
  /** The other names a name is imported or exported under. */
  private readonly others = new Map<string, Set<string>>();
  private readonly held = new Map<Node, boolean>();
  private readonly changed = new Map<Node, boolean>();
  /** The classes and object literals with a part that is state. */
  private readonly parts = new Map<Node, boolean>();
  /** What the question now asked has found, to forget each "no" of it. */
  private open: (() => void)[] = [];

  constructor(checker: Typed.Checker, files: readonly SourceFile[]) {
    this.checker = checker;
    for (const file of files) this.index(file);
  }

  /** Whether what a declaration outside a `run` makes is state. */
  isHeld(declared: Node): boolean {
    return this.once(this.held, declared, () => this.holds(declared));
  }

  private index(node: Node) {
    if (isTypeNode(node)) return;
    if (isName(node)) {
      const uses = this.uses.get(node.text);
      if (uses) uses.push(node);
      else this.uses.set(node.text, [node]);
    }
    if (isImportSpecifier(node) || isExportSpecifier(node)) {
      const from = (node.propertyName ?? node.name).text;
      this.others.set(from, (this.others.get(from) ?? new Set()).add(node.name.text));
    }
    node.forEachChild((child) => this.index(child));
  }

  /**
   * A node asked for again while it is followed adds nothing to its own answer. So a "no" found on
   * the way may rest on an answer that is not there yet: it is kept only when the first question
   * ends in "no" too.
   */
  private once(known: Map<Node, boolean>, node: Node, read: () => boolean) {
    const answer = known.get(node);
    if (answer !== undefined) return answer;

    const isFirst = this.open.length === 0;
    this.open.push(() => known.get(node) || known.delete(node));
    known.set(node, false);
    const found = read();
    known.set(node, found);
    if (isFirst) this.settle(found);
    return found;
  }

  private settle(found: boolean) {
    if (found) for (const forget of this.open) forget();
    this.open = [];
  }

  private holds(declared: Node) {
    if (isClassDeclaration(declared)) return this.hasChangedField(declared, isStatic);
    if (isParameterDeclaration(declared)) return this.isAnyChanged(declared.name);
    if (isFunctionDeclaration(declared)) return this.hasChangedMember(declared.name);

    const whole = wholeOf(declared);
    if (!isVariableDeclaration(whole)) return false;
    return isLoose(whole) || this.holdsConst(whole.initializer, declared);
  }

  private holdsConst(made: Expression | undefined, declared: Node) {
    const [name] = namesAt(declared) ?? [];
    if (!made || !name) return false;
    if (isFunction(made)) return this.hasChangedMember(name);
    return !this.isInert(name) && this.isAnyPartHeld(name, made);
  }

  private isAnyPartHeld(name: BindingName | MemberName, made: Expression) {
    return this.isAnyChanged(name) || this.hasChangedPart(made) || !this.isFixed(made);
  }

  /** `count.n += 1` on a function: the only state a function has by its name. */
  private hasChangedMember(name: BindingName | MemberName | undefined) {
    if (!name || !isName(name)) return false;
    return this.usesOf(name).some((use) => {
      const part = partOf(use);
      return part !== undefined && isChangedAt(part);
    });
  }

  /** Whether each value one is made of is fixed too: `const all = { hits }`. */
  private isFixed(value: Node): boolean {
    if (isTypeNode(value) || isFunction(value)) return true;
    if (isIdentifier(value) && !isLabel(value) && this.isNameHeld(value)) return false;

    let isAll = true;
    value.forEachChild((child) => {
      isAll = isAll && this.isFixed(child);
    });
    return isAll;
  }

  /** A `let` is read once, when the module starts. */
  private isNameHeld(name: Node) {
    const declared = this.declaredAt(name);
    return declared !== undefined && !isLoose(wholeOf(declared)) && this.isHeld(declared);
  }

  /** Whether the class or the object literal that makes a value has a part that is state. */
  private hasChangedPart(value: Expression) {
    const declarations = this.checker.getTypeAtLocation(value).getSymbol()?.declarations ?? [];
    return declarations.some((handle) => {
      const made = isApp(handle.path) ? handle.resolve() : undefined;
      return made !== undefined && this.once(this.parts, made, () => this.isPartHeld(made));
    });
  }

  private isPartHeld(made: Node) {
    if (isClass(made)) return this.hasChangedField(made, (field) => !isStatic(field));
    if (!isObjectLiteralExpression(made)) return false;
    return made.properties.some((each) => {
      if (isPropertyAssignment(each)) return isName(each.name) && this.isChanged(each.name);
      return isShorthandPropertyAssignment(each) && this.isNameHeld(each.name);
    });
  }

  private hasChangedField(made: ClassLikeDeclaration, is: (field: PropertyDeclaration) => boolean) {
    for (let at: ClassLikeDeclaration | undefined = made; at; at = this.baseOf(at)) {
      const fields = [...at.members].filter(isPropertyDeclaration).filter(is);
      if (fields.some(({ name }) => isName(name) && this.isChanged(name))) return true;
    }
    return false;
  }

  /** The app's own class a class extends. */
  private baseOf({ heritageClauses }: ClassLikeDeclaration) {
    const base = heritageClauses?.find(({ token }) => token === SyntaxKind.ExtendsKeyword);
    const [from] = base?.types ?? [];
    const made =
      from && isExpressionWithTypeArguments(from) ? this.declaredAt(from.expression) : undefined;
    return made && isClass(made) ? made : undefined;
  }

  private isAnyChanged(name: BindingName | MemberName) {
    return namesIn(name).some((each) => this.isChanged(each));
  }

  /** Whether a use of a declared name changes its value. */
  private isChanged(name: MemberName): boolean {
    return this.once(this.changed, name, () =>
      this.usesOf(name).some((use) => !isSetUp(use) && this.leaks(use)),
    );
  }

  private usesOf(name: MemberName) {
    const texts = [name.text, ...(this.others.get(name.text) ?? [])];
    return texts
      .flatMap((text) => this.uses.get(text) ?? [])
      .filter((use) => use !== name && this.declaredAt(use) === name.parent)
      .map(usedAs);
  }

  /** The app's declaration of a name. */
  private declaredAt(name: Node) {
    const { parent } = name;
    const symbol = isShorthandPropertyAssignment(parent)
      ? this.checker.getShorthandAssignmentValueSymbol(parent)
      : ownSymbol(this.checker, name);
    const handle = symbol?.valueDeclaration;
    return handle && isApp(handle.path) ? handle.resolve() : undefined;
  }

  /** A value nothing changes in place: a text or a number, a unit, or a package's own value. */
  private isInert(node: Node) {
    return this.isInertType(this.checker.getTypeAtLocation(node));
  }

  private isInertType(type: Type): boolean {
    if (type.isUnionType()) return type.getTypes().every((each) => this.isInertType(each));
    if (type.isIntersectionType()) return type.getTypes().some((each) => this.isInertType(each));
    if (!(type.flags & changeable)) return true;

    const [made] = type.getSymbol()?.declarations ?? [];
    return made !== undefined && !isApp(made.path) && !isHostFile(made.path);
  }

  /** Whether one use of a value, or of a part of it, may change it. */
  private leaks(node: Node): boolean {
    if (isChangedAt(node)) return true;
    const part = partOf(node);
    if (part) return this.isPartChanged(part);
    if (this.isInert(node)) return false;

    const holder = holderOf(node);
    return holder ? this.leaks(holder) : this.isPassedOn(node);
  }

  private isPartChanged(part: Expression) {
    if (this.isStepped(part)) return true;
    const call = part.parent;
    if (!isCallExpression(call) || call.expression !== part) return this.leaks(part);
    return this.isChangedByMethod(part) || this.isChangedInCallback(call) || this.leaks(call);
  }

  /** `next.test(text)` on a `/…/g`. */
  private isStepped(part: Expression) {
    if (!isPropertyAccessExpression(part) || !stepping.has(part.name.text)) return false;
    const { expression } = part;
    const from = isPropertyAccessExpression(expression) ? expression.name : expression;
    const value = this.valueAt(from);
    return value !== undefined && isGlobal(value);
  }

  /** A method of the app is read where it is written; one picked at run time is not known. */
  private isChangedByMethod(callee: Expression) {
    if (!isPropertyAccessExpression(callee)) return false;
    const [declared] = ownSymbol(this.checker, callee.name)?.declarations ?? [];
    return isChanger(callee.name.text) && !(declared && isApp(declared.path));
  }

  /** `rows.forEach((row) => { row.n += 1; })`: a callback is given the parts. */
  private isChangedInCallback(call: CallExpression | NewExpression) {
    return (call.arguments ?? []).some((each) => {
      const code = isIdentifier(each) ? this.valueAt(each) : each;
      return code !== undefined && this.paramsOf(code).some(({ name }) => this.isAnyChanged(name));
    });
  }

  /** The value a name's declaration holds, or the function or class it is. */
  private valueAt(name: Node) {
    const declared = this.declaredAt(name);
    const isHolding =
      declared && (isPropertyAssignment(declared) || isVariableDeclaration(declared));
    return isHolding ? declared.initializer : declared;
  }

  private paramsOf(code: Node) {
    if (isClass(code)) return [...code.members].find(isConstructorDeclaration)?.parameters ?? [];
    return isFunction(code) ? code.parameters : [];
  }

  /** Whether a value that goes to another name, into a call, or out of a function changes there. */
  private isPassedOn(node: Node): boolean {
    const { parent } = node;
    if (isAssigned(node)) return true;
    if (isCallExpression(parent) || isNewExpression(parent)) return this.isChangedIn(parent, node);
    if (isReturnStatement(parent) || isArrowFunction(parent)) return this.isChangedAfter(parent);

    const names = namesAt(parent);
    return names ? names.some((name) => this.isAnyChanged(name)) : !isLook(parent);
  }

  private placeIn(call: CallExpression | NewExpression, given: Node) {
    return (call.arguments ?? []).findIndex((each) => each === given);
  }

  /** Whether a call changes an argument: by the app's code, or by one of the language's own. */
  private isChangedIn(call: CallExpression | NewExpression, given: Node): boolean {
    const at = this.placeIn(call, given);
    if (at < 0) return false;

    const name = calleeOf(call);
    const path = ownSymbol(this.checker, name)?.declarations[0]?.path;
    if (path === undefined || isApp(path)) return this.isChangedByCode(name, given, at);
    return isHostFile(path) && this.isChangedByHost(call, at === 0 && patches.has(name.getText()));
  }

  /** `Object.values(rows)` gives the parts; `Array.from(rows, change)` gives them to a callback. */
  private isChangedByHost(call: CallExpression | NewExpression, isPatch: boolean) {
    return isPatch || this.isChangedInCallback(call) || this.leaks(call);
  }

  /** A spread gives each parameter from there on; a rest takes each argument from there on. */
  private isChangedByCode(name: Node, given: Node, at: number) {
    const code = this.valueAt(name);
    if (!code || !(isFunction(code) || isClass(code))) return true;

    const params = this.paramsOf(code);
    const from = Math.min(at, params.length - 1);
    const isSpread = given.kind === SyntaxKind.SpreadElement;
    const taken = params.slice(from, isSpread ? undefined : from + 1);
    return taken.some((param) => this.isAnyChanged(param.name));
  }

  /** Whether a caller changes what a function gives back. */
  private isChangedAfter(from: Node) {
    const code = functionAround(from);
    if (isCallExpression(code.parent)) return this.leaks(code.parent);
    const name = nameOfCode(code);
    return (
      name !== undefined &&
      this.usesOf(name).some(({ parent }) => isCallExpression(parent) && this.leaks(parent))
    );
  }
}
