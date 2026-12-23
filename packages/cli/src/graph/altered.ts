import type {
  CallExpression,
  Expression,
  Identifier,
  MemberName,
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
  isPrivateIdentifier,
  isPropertyAccessExpression,
  isTypeNode,
} from "typescript-api/ast/is";
import { SymbolFlags } from "typescript-api/sync";
import type { Symbol as TsSymbol, Type } from "typescript-api/sync";

import { codeIn, once } from "@/typed";
import type { Typed } from "@/typed";

import { changesAt } from "./altering";
import type { Change } from "./altering";
import {
  answersOf,
  besides,
  fnOf,
  holderOf,
  isFixedName,
  isFn,
  isGiven,
  isThis,
  isWrapped,
  makerOf,
  nameOfFn,
  otherName,
  paramOf,
  sentAt,
  useOf,
} from "./functions";
import type { Functions } from "./functions";
import { bare, symbolOf } from "./names";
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

/**
 * The changes of what a name holds, or of any part of it: one bit for each. `taken` are those that
 * the names its value comes from have too.
 */
type Held = Origin & { lost: bigint; taken: bigint };

type Call = CallExpression | NewExpression;

/** Code that puts a value in a name. `isPart`: the name holds a list or an object that gets it. */
type Given = { node: Node; isPart: boolean; isInside: boolean };

/**
 * What the code of an app changes after it made it: `words.push("a")`, or `patch.status = "b"`.
 * A change through one name counts for each name the value came from, as in `const same = patch`,
 * or in a function that is given `patch`, however it is called. A call of a function that the
 * graph cannot tell, as in `rules[0](patch)`, may make each change that some function of the app
 * makes of what it is given. Only the field that changes is lost. A `let` that only gets whole
 * values, as in `next = "b"`, holds one of them.
 */
export class Altered {
  private checker: Typed.Checker;
  /** What the calls of an operation send to its `run`; `undefined` for any other function. */
  private sent: (fn: Node) => readonly Node[] | undefined;
  /** The names that get a value the graph cannot read. */
  private lost = new Set<TsSymbol>();
  private later = new Map<TsSymbol, Expression[]>();
  private losses: Omit<Remains.Loss, "isDeep">[] = [];
  private own = once((name: TsSymbol): Held => ({ name, isDeep: false, lost: 0n, taken: 0n }));
  private deep = once((name: TsSymbol): Held => ({ name, isDeep: true, lost: 0n, taken: 0n }));
  private given = new Map<TsSymbol, Given[]>();
  private fields = new Map<string, TsSymbol>();
  /** Each place of a name in the code, by its text. */
  private places = new Map<string, Identifier[]>();
  /** The calls of each function of the app, and those of a function the graph cannot tell. */
  private callsOf = new Map<Node, Node[]>();
  private untold: Call[] = [];
  /** The changes that such a function may make of what it is given. */
  private byUntold = 0n;
  /** Many changes reach one name, and where its value comes from is the same for each. */
  private from = once(({ name, isDeep }: Held) => this.originsOf(name, isDeep));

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
    const [own, deep] = [this.own(name).lost, this.deep(name).lost];
    if (!own && !deep) return [];
    return this.losses.flatMap((loss, index) => {
      const isDeep = ((deep >> BigInt(index)) & 1n) === 1n;
      const isLost = isDeep || ((own >> BigInt(index)) & 1n) === 1n;
      return isLost ? { ...loss, isDeep } : [];
    });
  });

  private changesIn(file: SourceFile): Change[] {
    return codeIn(file).flatMap((node) => {
      if (isIdentifier(node)) put(this.places, node.text, node);
      if (isCallExpression(node) || isNewExpression(node)) this.noteCall(node);
      return changesAt(node);
    });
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

  private noteCall(call: Call) {
    const fn = this.ranBy(call.expression);
    if (fn) put(this.callsOf, fn, call.expression);
    else if (fn === undefined && call.arguments?.length) this.untold.push(call);
  }

  /**
   * The function of the app that a call runs: `false` for one of a package, and `undefined` for
   * one the graph cannot tell: an item of a list, a parameter, or what a call gives.
   */
  private ranBy(called: Expression): Functions.Fn | false | undefined {
    const callee = bare(called);
    if (isCallback(callee)) return callee;

    const [symbol] = this.symbolAt(calledOn(callee).name);
    const handle = symbol && (symbol.valueDeclaration ?? symbol.declarations[0]);
    return handle && (isOfPackage(handle.path) ? false : this.heldFn(handle.resolve()));
  }

  /** The function that a declaration of the app holds, by its own code or by another name. */
  private heldFn(declared: Node | undefined): Functions.Fn | false | undefined {
    if (!declared) return undefined;
    const fn = fnOf(declared) ?? makerOf(declared);
    if (fn !== undefined || !isGiven(declared) || !isFixedName(declared)) return fn;
    return declared.initializer && this.ranBy(declared.initializer);
  }

  /**
   * Takes each change to the names that the value may come from. What a function may change of
   * what it is given counts for each call of a function the graph cannot tell.
   */
  private follow(changes: readonly Change[]) {
    const found = changes.flatMap(({ target, fields }) => {
      const type = fields.length ? this.checker.getTypeAtLocation(target) : undefined;
      const bits = type ? fields.map((field) => this.bitOf(field, type)) : [];
      return bits.flatMap((each) => this.reached(this.originsIn(target, false), each));
    });
    this.spread(found);

    const sent = this.untold.flatMap(({ arguments: args = [] }) =>
      args.flatMap((each) => this.originsIn(each, true)),
    );
    for (let done = 0n; this.byUntold & ~done;) {
      const bits = this.byUntold & ~done;
      done |= bits;
      this.spread(this.reached(sent, bits));
    }
  }

  /** Those of the names that these changes are new to. */
  private reached(origins: readonly Origin[], bits: bigint) {
    return origins.flatMap(({ name, isDeep }) => {
      const held = isDeep ? this.deep(name) : this.own(name);
      if (!(bits & ~held.lost)) return [];
      held.lost |= bits;
      return held;
    });
  }

  /** Takes the changes of each name to the names its value comes from, until none is new. */
  private spread(all: Held[]) {
    for (const held of all) {
      const added = held.lost & ~held.taken;
      if (!added) continue;

      held.taken = held.lost;
      if (this.isGivenByUntold(held.name)) this.byUntold |= added;
      all.push(...this.reached(this.from(held), added));
    }
  }

  /** Whether a name is a parameter that a call the graph cannot follow may give a value. */
  private isGivenByUntold = once((name: TsSymbol) => {
    const declared = this.declaredBy(name);
    const fn = declared && paramOf(declared)?.parent;
    if (!fn || !isFn(fn) || this.sent(fn)) return false;
    return !isSentOn(fn) || this.ranBy(fn.parent.expression) !== false;
  });

  /** The bit of a changed field in an object of a type. */
  private bitOf(field: string, type: Type) {
    const known = this.losses.findIndex((each) => each.field === field && each.type === type);
    return 1n << BigInt(known < 0 ? this.losses.push({ field, type }) - 1 : known);
  }

  private symbolAt(node: Node | undefined): readonly TsSymbol[] {
    return node && (isIdentifier(node) || isPrivateIdentifier(node)) ? this.namedAt(node) : [];
  }

  private namedAt = once((name: MemberName): readonly TsSymbol[] => {
    const symbol = isPrivateIdentifier(name)
      ? this.checker.getSymbolAtLocation(name)
      : symbolOf(this.checker, name);
    return symbol ? [this.fieldOf(symbol)] : [];
  });

  /** The one symbol of a field: a class has another one for its own code than for the rest. */
  private fieldOf(symbol: TsSymbol) {
    const { flags, valueDeclaration: at } = symbol;
    if (!at || !(flags & SymbolFlags.Property)) return symbol;

    const place = `${at.path} ${at.index}`;
    const first = this.fields.get(place) ?? symbol;
    this.fields.set(place, first);
    return first;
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

  /**
   * The object of a member, or the member of a module. A member of `this`, and one that a function
   * gives, is of both.
   */
  private originsOfMember({ expression, name }: PropertyAccessExpression, isDeep: boolean) {
    const own = this.symbolAt(name).map((each) => ({ name: each, isDeep }));
    const on = this.originsIn(expression, true);
    if (isThis(expression) || own.some((each) => this.fnAt(each.name))) return [...own, ...on];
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

  private declaredBy = once(({ valueDeclaration: handle }: TsSymbol) =>
    handle && !isOfPackage(handle.path) ? handle.resolve() : undefined,
  );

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
    const { parent: fn, initializer } = param;
    if (!isFn(fn)) return [];
    const own = initializer ? [{ node: initializer, isInside: false }] : [];
    if (isSentOn(fn)) return [...own, ...besides(fn.parent, fn)];

    const at = fn.parameters.indexOf(param);
    const sent = this.sent(fn);
    if (sent) return at === 0 ? [] : sent.map((node) => ({ node, isInside: true }));
    const isRest = param.dotDotDotToken !== undefined;
    return [...own, ...this.usesOf(fn).flatMap((use) => sentAt(use, at, isRest))];
  }

  /** The places that use a function, by its name or by another name that the code gives it. */
  private usesOf = once((fn: Functions.Fn): readonly Node[] => {
    const found = new Set(this.callsOf.get(fn));
    const name = nameOfFn(fn);
    const names = new Map(name ? [[name.text, name]] : []);
    for (const [text, own] of names) {
      const uses = this.placesOf(text, fn).filter((each) => each !== own);
      for (const use of uses.map(useOf)) {
        const other = otherName(use);
        if (!other) found.add(use);
        else if (!names.has(other.text)) names.set(other.text, other);
      }
    }
    return [...found];
  });

  /** The places of a text that may name this function: not those of some other one. */
  private placesOf(text: string, fn: Functions.Fn) {
    const { sure, open } = this.placesBy(text);
    return [...open, ...(sure.get(fn) ?? [])];
  }

  /**
   * The places of a text by the function that each one names. `open` are those the graph cannot
   * tell, and those of a value that is no function: any function may be in it.
   */
  private placesBy = once((text: string) => {
    const open: Identifier[] = [];
    const sure = new Map<Node, Identifier[]>();
    for (const place of this.places.get(text) ?? []) {
      const own = this.fnNamedAt(place);
      if (own) put(sure, own, place);
      else if (own === undefined) open.push(place);
    }
    return { sure, open };
  });

  /** The function a place names: `false` for a name of a package, `undefined` for any other. */
  private fnNamedAt(place: Identifier) {
    const [symbol] = this.symbolAt(place);
    const declared = symbol && this.declaredBy(symbol);
    if (declared) return fnOf(declared);
    return symbol?.valueDeclaration ? false : undefined;
  }
}

function put<Key, Item>(all: Map<Key, Item[]>, key: Key, item: Item) {
  const known = all.get(key);
  if (known) known.push(item);
  else all.set(key, [item]);
}

/** Whether a function is written in a call, as one of its arguments. */
const isSentOn = (fn: Functions.Fn): fn is Functions.Fn & { parent: Call } =>
  (isCallExpression(fn.parent) || isNewExpression(fn.parent)) && fn.parent.expression !== fn;

/** Whether a file is a package's: its types, or code the app installs. */
const isOfPackage = once((path: string) => /\/node_modules\/|\.d\.[cm]?ts$/.test(path));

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
