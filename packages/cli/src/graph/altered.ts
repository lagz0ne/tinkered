import type {
  CallExpression,
  Expression,
  Identifier,
  NewExpression,
  Node,
  ParameterDeclaration,
  PropertyAccessExpression,
  SourceFile,
} from "typescript-api/ast";
import {
  isArrayLiteralExpression,
  isAwaitExpression,
  isBinaryExpression,
  isBindingElement,
  isCallExpression,
  isConditionalExpression,
  isForOfStatement,
  isIdentifier,
  isNewExpression,
  isObjectLiteralExpression,
  isParameterDeclaration,
  isPropertyAccessExpression,
  isTypeNode,
} from "typescript-api/ast/is";
import { SymbolFlags } from "typescript-api/sync";
import type { Symbol as TsSymbol, Type } from "typescript-api/sync";

import { once } from "@/typed";
import type { Typed } from "@/typed";

import { changesAt } from "./altering";
import type { Change } from "./altering";
import {
  answersOf,
  besides,
  fnOf,
  holderOf,
  isClassOf,
  isFn,
  isGiven,
  isThis,
  isWrapped,
  nameOfFn,
  otherName,
  sentAt,
  useOf,
} from "./functions";
import type { Functions } from "./functions";
import { symbolOf } from "./names";
import type { Remains } from "./remains";
import { isCallback } from "./syntax";

/** The functions that give a new value: nothing of what they are given is in it. */
const copying = new Set(["structuredClone", "JSON.parse", "JSON.stringify", "String", "Number"]);

/** The methods that give a new list, with items of the one they are called on. */
const listing = new Set(
  "map filter slice concat flat flatMap toSorted toReversed toSpliced entries values".split(" "),
);

/** A name that a value may come from. `isDeep`: the value may also be a part of what it holds. */
type Origin = { name: TsSymbol; isDeep: boolean };

/** Code that puts a value in a name. `isPart`: the name holds a list or an object that gets it. */
type Given = { node: Node; isPart: boolean; isInside: boolean };

/**
 * What the code of an app changes after it made it: `words.push("a")`, or `patch.status = "b"`.
 * A change through one name counts for each name the value came from, as in `const same = patch`,
 * or in a function that is given `patch`, however it is called. Only the field that changes is
 * lost. A `let` that only gets whole values, as in `next = "b"`, holds one of them.
 */
export class Altered {
  private checker: Typed.Checker;
  /** What the calls of an operation send to its `run`; `undefined` for any other function. */
  private sent: (fn: Node) => readonly Node[] | undefined;
  /** The names that get a value the graph cannot read. */
  private lost = new Set<TsSymbol>();
  private later = new Map<TsSymbol, Expression[]>();
  private losses: Omit<Remains.Loss, "isDeep">[] = [];
  /** The losses of what a name holds, and of any part of it: one bit for each. */
  private lostOwn = new Map<TsSymbol, bigint>();
  private lostDeep = new Map<TsSymbol, bigint>();
  private given = new Map<TsSymbol, Given[]>();
  /** Each place of a name in the code, by its text. */
  private uses = new Map<string, Identifier[]>();
  private usesOfFn = new Map<Node, readonly Node[]>();

  constructor(
    checker: Typed.Checker,
    files: readonly SourceFile[],
    sent: (fn: Node) => readonly Node[] | undefined,
  ) {
    this.checker = checker;
    this.sent = sent;

    const found = files.flatMap((file) => this.changesIn(file));
    for (const change of found) this.note(change);
    this.follow(found);
  }

  /** Whether a name gets a new value after its first one. */
  has(name: TsSymbol) {
    return this.lost.has(name) || this.later.has(name);
  }

  /** The values a name gets after its first one; `undefined` when what it holds is lost. */
  laterOf(name: TsSymbol): readonly Expression[] | undefined {
    return this.lost.has(name) ? undefined : (this.later.get(name) ?? []);
  }

  /** The changes that may be of what a name holds. */
  lossesOf = once((name: TsSymbol): Remains.Loss[] => {
    const [own, deep] = [this.lostOwn.get(name) ?? 0n, this.lostDeep.get(name) ?? 0n];
    if (!own && !deep) return [];
    return this.losses.flatMap((loss, index) => {
      const isDeep = ((deep >> BigInt(index)) & 1n) === 1n;
      const isLost = isDeep || ((own >> BigInt(index)) & 1n) === 1n;
      return isLost ? { ...loss, isDeep } : [];
    });
  });

  private changesIn(node: Node): Change[] {
    if (isTypeNode(node)) return [];
    if (isIdentifier(node)) put(this.uses, node.text, node);
    const found = changesAt(node);
    node.forEachChild((child) => {
      found.push(...this.changesIn(child));
    });
    return found;
  }

  private note({ target, fields, given, whole, own }: Change) {
    const isPart = fields.length > 0;
    const holders = isPart ? this.originsIn(target, false) : [];
    for (const { name } of holders) this.gets(name, given, { isPart, isInside: true });

    for (const name of this.symbolAt(isPart ? own : target)) {
      this.gets(name, given, { isPart: false, isInside: true });
      if (whole) this.getsWhole(name, whole);
      else if (!isPart) this.lost.add(name);
    }
  }

  private getsWhole(name: TsSymbol, whole: Expression) {
    put(this.later, name, whole);
    this.gets(name, [whole], { isPart: false, isInside: false });
  }

  private gets(name: TsSymbol, nodes: readonly Node[], how: Omit<Given, "node">) {
    for (const node of nodes) put(this.given, name, { node, ...how });
  }

  /** Takes each change to the names that the value may come from, step by step. */
  private follow(changes: readonly Change[]) {
    const all = changes.flatMap(({ target, fields }) => {
      const type = fields.length ? this.checker.getTypeAtLocation(target) : undefined;
      const lost = type ? fields.map((field) => this.bitOf(field, type)) : [];
      const bits = lost.reduce((one, other) => one | other, 0n);
      return this.originsIn(target, false).map((origin) => ({ ...origin, bits }));
    });

    for (const { name, isDeep, bits } of all) {
      const known = isDeep ? this.lostDeep : this.lostOwn;
      const before = known.get(name) ?? 0n;
      const added = bits & ~before;
      if (!added) continue;

      known.set(name, before | added);
      for (const origin of this.originsOf(name, isDeep)) all.push({ ...origin, bits: added });
    }
  }

  /** The bit of a changed field in an object of a type. */
  private bitOf(field: string, type: Type) {
    const known = this.losses.findIndex((each) => each.field === field && each.type === type);
    return 1n << BigInt(known < 0 ? this.losses.push({ field, type }) - 1 : known);
  }

  private symbolAt(node: Node | undefined): TsSymbol[] {
    const symbol = node && isIdentifier(node) ? symbolOf(this.checker, node) : undefined;
    return symbol ? [symbol] : [];
  }

  /** The names that the value of an expression may come from. */
  private originsIn(node: Node, isDeep: boolean): Origin[] {
    if (isPropertyAccessExpression(node)) return this.originsOfMember(node, isDeep);
    if (isCallExpression(node) || isNewExpression(node)) return this.originsOfCall(node, isDeep);
    const [name] = this.symbolAt(isThis(node) ? holderOf(node) : node);
    if (name) return [{ name, isDeep }];
    return isOnlyNew(node, isDeep) ? [] : this.originsInParts(node, isDeep || !isSame(node));
  }

  private originsInParts(node: Node, isDeep: boolean) {
    const found: Origin[] = [];
    node.forEachChild((child) => {
      found.push(...this.originsIn(child, isDeep));
    });
    return found;
  }

  /** The object of a member, or the member of a module. A member of `this` is of both. */
  private originsOfMember({ expression, name }: PropertyAccessExpression, isDeep: boolean) {
    const own = this.symbolAt(name).map((each) => ({ name: each, isDeep }));
    const on = this.originsIn(expression, true);
    if (isThis(expression)) return [...own, ...on];
    return on.some((each) => each.name.flags & SymbolFlags.Module) ? own : on;
  }

  /** What a function of the app answers. Any other one may give back what it is given. */
  private originsOfCall(node: CallExpression | NewExpression, isDeep: boolean): Origin[] {
    const { expression, arguments: args = [] } = node;
    const { on, name } = calledOn(expression);
    const [callee] = this.symbolAt(name);
    if (callee && this.fnAt(callee)) return [{ name: callee, isDeep }];
    const isList = on.length > 0 && listing.has(name.getText());
    if (copying.has(expression.getText()) || (isList && !isDeep)) return [];

    const answered = args.filter(isCallback).flatMap(answersOf);
    return [...on, ...args, ...answered].flatMap((each) => this.originsIn(each, true));
  }

  private declaredBy({ valueDeclaration: handle }: TsSymbol) {
    return handle && !handle.path.includes("/node_modules/") ? handle.resolve() : undefined;
  }

  private fnAt(name: TsSymbol) {
    const declared = this.declaredBy(name);
    return declared && fnOf(declared);
  }

  /** The names that what a name holds comes from: at its declaration, or later. */
  private originsOf(name: TsSymbol, isDeep: boolean): Origin[] {
    const declared = this.declaredBy(name);
    const given = (this.given.get(name) ?? []).filter(({ isPart }) => isDeep || !isPart);
    return [...(declared ? this.sourcesOf(declared) : []), ...given].flatMap((source) =>
      this.originsIn(source.node, isDeep || source.isInside),
    );
  }

  /** The code that a declaration has its value from. */
  private sourcesOf(declared: Node): Functions.Source[] {
    if (isBindingElement(declared)) {
      const own = declared.initializer ? [declared.initializer] : [];
      const all = [...own.map((node) => ({ node })), ...this.sourcesOf(declared.parent.parent)];
      return all.map(({ node }) => ({ node, isInside: true }));
    }
    if (isParameterDeclaration(declared)) return this.sentTo(declared);

    const fn = fnOf(declared);
    if (fn) return answersOf(fn).map((node) => ({ node, isInside: false }));

    if (!isGiven(declared)) return [];
    const { initializer, parent } = declared;
    if (initializer) return [{ node: initializer, isInside: false }];
    const loop = parent.parent;
    return isForOfStatement(loop) ? [{ node: loop.expression, isInside: true }] : [];
  }

  /** What the code gives a parameter: the list of `rows.map((row) => …)`, or a call's argument. */
  private sentTo(param: ParameterDeclaration): Functions.Source[] {
    const { parent: fn } = param;
    if (!isFn(fn)) return [];
    if (isCallExpression(fn.parent) || isNewExpression(fn.parent)) return besides(fn.parent, fn);

    const at = fn.parameters.indexOf(param);
    const sent = this.sent(fn);
    if (sent) return at === 0 ? [] : sent.map((node) => ({ node, isInside: true }));
    return this.usesOf(fn).flatMap((use) => sentAt(use, at, param.dotDotDotToken !== undefined));
  }

  /** The places that use a function, by its name or by another name that the code gives it. */
  private usesOf(fn: Functions.Fn): readonly Node[] {
    const known = this.usesOfFn.get(fn);
    if (known) return known;

    const found: Node[] = [];
    const name = nameOfFn(fn);
    const names = new Map(name ? [[name.text, name]] : []);
    for (const [text, own] of names) {
      const places = (this.uses.get(text) ?? []).filter((each) => each !== own);
      for (const use of places.filter((each) => this.mayBe(each, fn)).map(useOf)) {
        const other = otherName(use);
        if (!other) found.push(use);
        else if (!names.has(other.text)) names.set(other.text, other);
      }
    }

    this.usesOfFn.set(fn, found);
    return found;
  }

  /** Whether a name may be of this function: it is not when it is of some other one. */
  private mayBe(use: Identifier, fn: Functions.Fn) {
    const [symbol] = this.symbolAt(use);
    if (!symbol?.valueDeclaration) return true;

    const declared = this.declaredBy(symbol);
    if (!declared) return false;
    const own = fnOf(declared);
    return own === undefined || own === fn || isClassOf(declared, fn);
  }
}

function put<Key, Item>(all: Map<Key, Item[]>, key: Key, item: Item) {
  const known = all.get(key);
  if (known) known.push(item);
  else all.set(key, [item]);
}

/** What a call is made on, and the name it calls: `rows` and `map`, or only `open`. */
const calledOn = (called: Expression) =>
  isPropertyAccessExpression(called)
    ? { on: [called.expression], name: called.name }
    : { on: [], name: called };

/** Whether an expression is a new value. What is in a new list or object is not new. */
const isOnlyNew = (node: Node, isDeep: boolean) =>
  isTypeNode(node) ||
  isCallback(node) ||
  (!isDeep && (isObjectLiteralExpression(node) || isArrayLiteralExpression(node)));

/** Whether a node has the value of a part of it, and no part of that. */
const isSame = (node: Node) =>
  isWrapped(node) ||
  isAwaitExpression(node) ||
  isConditionalExpression(node) ||
  isBinaryExpression(node);
