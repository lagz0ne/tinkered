import type {
  CallExpression,
  Expression,
  Identifier,
  MemberName,
  NewExpression,
  Node,
  ParameterDeclaration,
  PropertyAccessExpression,
} from "typescript-api/ast";
import {
  isArrayLiteralExpression,
  isAwaitExpression,
  isBinaryExpression,
  isBindingElement,
  isCallExpression,
  isClassDeclaration,
  isConditionalExpression,
  isForOfStatement,
  isFunctionDeclaration,
  isIdentifier,
  isNewExpression,
  isObjectLiteralExpression,
  isParameterDeclaration,
  isPrivateIdentifier,
  isPropertyAccessExpression,
  isTaggedTemplateExpression,
  isTypeNode,
  isVariableDeclaration,
} from "typescript-api/ast/is";
import { SymbolFlags } from "typescript-api/sync";
import type { Symbol as TsSymbol, Type } from "typescript-api/sync";

import { ownSymbol } from "@/core-code";
import type { Kept } from "@/kept";
import { codeIn, once } from "@/typed";
import type { Typed } from "@/typed";

import { changesAt } from "./altering";
import type { Change } from "./altering";
import { fileOf } from "./code";
import type { Code } from "./code";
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
import { bare } from "./names";
import { isCallback } from "./syntax";
import { typeKeysOf } from "./type-key";
import type { TypeKey } from "./type-key";

export declare namespace Flow {
  /** What a name stands for: the place that declares it, or for one of a package, its number there. */
  type Name = Code.Place;

  /** A name that a value may come from. With a `*`, the value may also be a part of what it holds. */
  type Origin = string;

  /**
   * One change of a value after the code made it (`Change`), by the names it is of. `on` are the
   * origins of the value whose `fields` change, `to` the names that get a new value, and `given`
   * the origins of what they get. `type` is a place with the type of the object that changes.
   */
  type Alter = {
    fields: readonly string[];
    type?: Code.Place;
    on: Origin[];
    to: Name[];
    given: Origin[];
    whole?: { at: Code.Place; own: Origin[]; deep: Origin[] };
  };

  /** What one file does to values: its changes, and the calls that give values to functions. */
  type Own = {
    changes: Alter[];
    /** The types of the objects that change, by the place that an `Alter` gives. */
    types: Record<Code.Place, TypeKey.Of>;
    /** The calls of a function of the app: the function, and the place that names it. */
    calls: { fn: Code.Place; use: Code.Place }[];
    /** Where the arguments of each call of a function that the graph cannot tell come from. */
    untold: Origin[];
  };

  /**
   * The answers that the graph has of one file, by what each is asked about: the names by the place
   * of a function, and by the text of a name the tags bound below the scope (`boundTags`) and what
   * each name with that text stands for (`HeldState`).
   */
  type Answers = {
    from: From;
    uses: Use[];
    sent: Sends;
    names: Named;
    bound: string[];
    refs: { at: Code.Place; of: Code.Place }[];
  };

  /** What the graph knows of one file in this way, as far as it asked. */
  type Facts = { own?: Own } & { [Kind in keyof Answers]: Map<string, Answers[Kind]> };

  /** The same as the store has it. */
  type Stored = { own?: Own } & { [Kind in keyof Answers]: [string, Answers[Kind]][] };

  /**
   * What a use of a function sends it: where each argument comes from, by itself and with its
   * parts. `isAny`: each parameter may get a part of any of them.
   */
  type Sends = { args: { own: Origin[]; deep: Origin[] }[]; isAny: boolean };

  /** What a parameter gets: `own` when no caller gives it, or else what a call has at its place. */
  type Sent = { fn: Code.Place; at: number; isRest: boolean; isDeep: boolean; own: Origin[] };

  /**
   * Where the value of a name comes from by its declaration. `untold` is the function whose
   * parameter it is, when a call that the graph cannot follow may give it one.
   */
  type From = { on: Origin[]; sent?: Sent; untold?: Code.Place };

  /**
   * One place of a name in the code: the function `fn` it names, when the graph can tell, and the
   * place that uses it, or the `other` name that the code gives it there.
   */
  type Use = {
    at: Code.Place;
    fn?: Code.Place;
    use: Code.Place;
    other?: Named;
  };

  /** A name, and the place it is written. */
  type Named = { text?: string; at: Code.Place };
}

type Call = CallExpression | NewExpression;

/** A symbol as a fact names it. It is `declared` in the app's code, or in a package's. */
type Named = { name: Flow.Name; symbol: TsSymbol; declared?: Node };

/** The functions that give a new value: nothing of what they are given is in it. */
const copying = new Set(["structuredClone", "JSON.parse", "JSON.stringify", "String", "Number"]);

/** The methods that give a new list, with items of the one they are called on. */
const listing = new Set(
  "map filter slice concat flat flatMap toSorted toReversed toSpliced entries values".split(" "),
);

export const originOf = (name: Flow.Name, isDeep: boolean): Flow.Origin =>
  isDeep ? `*${name}` : name;

export const isDeepOrigin = (origin: Flow.Origin) => origin.startsWith("*");

export const nameOf = (origin: Flow.Origin): Flow.Name =>
  isDeepOrigin(origin) ? origin.slice(1) : origin;

/** Whether a name is one of the app's code: only there does the graph read where it comes from. */
export const isOfApp = (name: Flow.Name) => !/^[#?]/.test(name);

const eachOnce = (origins: readonly Flow.Origin[]) => [...new Set(origins)];

/** Whether a function is written in a call, as one of its arguments. */
const isSentOn = (fn: Functions.Fn): fn is Functions.Fn & { parent: Call } =>
  isCall(fn.parent) && fn.parent.expression !== fn;

const isCall = (node: Node): node is Call => isCallExpression(node) || isNewExpression(node);

const argumentsAt = (call: Node | undefined): readonly Expression[] =>
  (call && isCall(call) && call.arguments) || [];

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
  (!isDeep && (isObjectLiteralExpression(node) || isArrayLiteralExpression(node)));

/** Whether a node has the value of a part of it, and no part of that. */
const isSame = (node: Node) =>
  isWrapped(node) ||
  isAwaitExpression(node) ||
  isConditionalExpression(node) ||
  isBinaryExpression(node);

const nothing: Flow.From = { on: [] };

/** The facts of a file, those of the last run or none. */
export const factsFrom = (last?: Flow.Stored): Flow.Facts => ({
  own: last?.own,
  from: new Map(last?.from),
  uses: new Map(last?.uses),
  sent: new Map(last?.sent),
  names: new Map(last?.names),
  bound: new Map(last?.bound),
  refs: new Map(last?.refs),
});

export const storedFrom = ({ own, ...facts }: Flow.Facts): Flow.Stored => ({
  own,
  from: [...facts.from],
  uses: [...facts.uses],
  sent: [...facts.sent],
  names: [...facts.names],
  bound: [...facts.bound],
  refs: [...facts.refs],
});

/**
 * Reads how values go through the code of the app, one fact at a time, each a fact of one file:
 * it hangs on that file and on what it imports. No fact holds a node, so the next run may use it.
 */
export class Flow {
  readonly code: Code;
  readonly kept: Kept;
  private checker: Typed.Checker;
  /** The names that are modules: a member of one is a name of its own. */
  private modules = new Set<Flow.Name>();
  /** What the uses of functions send, by the parameter: many functions share the same uses. */
  private sent = new Map<string, (use: Code.Place) => readonly Flow.Origin[]>();

  constructor(checker: Typed.Checker, code: Code, kept: Kept) {
    this.checker = checker;
    this.code = code;
    this.kept = kept;
  }

  /** The changes and the calls of a file. */
  ownOf(path: string): Flow.Own {
    const { of: facts, files } = this.kept.of(path).flow;
    return (facts.own ??= this.code.trace.of(files, () => this.readOwn(path)));
  }

  /** Where the value of a name comes from, by its declaration: from nothing for a package's name. */
  fromOf(origin: Flow.Origin): Flow.From {
    if (!isOfApp(nameOf(origin))) return nothing;
    return this.kept.ask(
      fileOf(nameOf(origin)),
      ({ from }) => from,
      origin,
      () => this.readFrom(origin),
    );
  }

  /** The places of a text in a file that may name a function of the app. */
  usesIn(path: string, text: string): Flow.Use[] {
    return this.kept.ask(
      path,
      ({ uses }) => uses,
      text,
      () => this.readUses(path, text),
    );
  }

  /**
   * What each use of a function gives its parameter at a place. `isRest` for `...others`, which
   * gets all arguments from there on.
   */
  sentBy({ at, isRest, isDeep }: Omit<Flow.Sent, "fn" | "own">) {
    const param = `${at} ${isRest ? "rest" : ""} ${isDeep ? "deep" : ""}`;
    const known = this.sent.get(param);
    if (known) return known;

    const sentBy = (use: Code.Place): readonly Flow.Origin[] => {
      const { args, isAny } = this.sendsOf(use);
      const isAll = isRest || isAny;
      const given = isAll ? args : args.slice(at, at + 1);
      return given.flatMap(({ own, deep }) => (isAll || isDeep ? deep : own));
    };
    this.sent.set(param, sentBy);
    return sentBy;
  }

  /** One fact for each use: many functions share it, and most uses send nothing. */
  private sendsOf = once((use: Code.Place) =>
    this.kept.ask(
      fileOf(use),
      ({ sent }) => sent,
      use,
      () => this.readSends(use),
    ),
  );

  private readSends(use: Code.Place): Flow.Sends {
    const node = this.code.nodeAt(use);
    const { args, isAny } = node ? sentAt(node) : { args: [], isAny: true };
    return isAny ? this.anyOf(args) : { args: args.map((each) => this.partsOf([each])), isAny };
  }

  private anyOf(nodes: readonly Node[]): Flow.Sends {
    const deep = this.originsOfAll(nodes, true);
    return { args: deep.length ? [{ own: [], deep }] : [], isAny: true };
  }

  private partsOf(nodes: readonly Node[]) {
    return { own: this.originsOfAll(nodes, false), deep: this.originsOfAll(nodes, true) };
  }

  /** What the arguments of a call may hold. */
  argumentsOf(call: Code.Place): Flow.Origin[] {
    const { args } = this.kept.ask(
      fileOf(call),
      ({ sent }) => sent,
      call,
      () => this.anyOf(argumentsAt(this.code.nodeAt(call))),
    );
    return args.flatMap(({ deep }) => deep);
  }

  /** The name a function is called by; no text when it has none. */
  nameOfFn(fn: Code.Place): Flow.Named {
    return this.kept.ask(
      fileOf(fn),
      ({ names }) => names,
      fn,
      () => this.readNamed(fn),
    );
  }

  /** What a symbol is: two symbols of one declaration are one name. */
  nameAs(symbol: TsSymbol): Flow.Name {
    return this.named(symbol).name;
  }

  private named(symbol: TsSymbol): Named {
    const { valueDeclaration: handle } = symbol;
    if (handle) this.code.trace.addFile(handle.path);
    return this.namedOnce(symbol);
  }

  private namedOnce = once((symbol: TsSymbol): Named => {
    const { flags, name: text, valueDeclaration: handle } = symbol;
    const isOfCode = handle && !isOfPackage(handle.path);
    const declared = isOfCode ? this.checker.nodeOf(handle) : undefined;

    const shipped = handle ? `#${handle.path}:${handle.index}` : `?${text}`;
    const name = declared ? this.code.placeOf(declared) : shipped;
    if (flags & SymbolFlags.Module) this.modules.add(name);
    return { name, symbol, declared };
  });

  /** What a name in the code stands for: none for any other node. */
  private namedAt(node: Node | undefined): readonly Named[] {
    return node && (isIdentifier(node) || isPrivateIdentifier(node)) ? this.standsFor(node) : [];
  }

  private standsFor(node: MemberName): readonly Named[] {
    const symbol = ownSymbol(this.checker, node);
    return symbol ? [this.named(symbol)] : [];
  }

  private readOwn(path: string): Flow.Own {
    const source = this.code.sourceAt(path);
    const nodes = source ? codeIn(source) : [];
    const ran = nodes.filter(isCall).map((call) => ({ call, fn: this.ranBy(call.expression) }));
    const changes = nodes.flatMap(changesAt);

    const untold = [
      ...ran.flatMap(({ call, fn }) => (fn === undefined ? argumentsAt(call) : [])),
      ...nodes.filter(isTaggedTemplateExpression).filter(({ tag }) => this.ranBy(tag) !== false),
      ...changes.flatMap(({ own, given }) => (this.namedAt(own).some(isSetter) ? given : [])),
    ];
    const types = this.typesOf(changes);
    return {
      changes: changes.map((change) => this.alterOf(change, types)),
      types: this.keysOf(path, types),
      calls: ran.flatMap(({ call, fn }) =>
        fn ? [{ fn: this.code.placeOf(fn), use: this.code.placeOf(call.expression) }] : [],
      ),
      untold: this.originsOfAll(untold, true),
    };
  }

  /** One place for each type of an object that changes. */
  private typesOf(changes: readonly Change[]): ReadonlyMap<Type, Code.Place> {
    const targets = changes.flatMap(({ target, fields }) => (fields.length ? [target] : []));
    this.checker.askTypesOf(targets);
    const types = new Map<Type, Code.Place>();
    for (const target of targets) {
      const type = this.checker.getTypeAtLocation(target);
      if (!types.has(type)) types.set(type, this.code.placeOf(target));
    }

    return types;
  }

  /** Only a fact for a next run needs the keys. */
  private keysOf(path: string, types: ReadonlyMap<Type, Code.Place>) {
    if (!this.kept.isKept) return {};
    const keys = typeKeysOf(this.checker, this, path, [...types.keys()]);
    return Object.fromEntries([...types.values()].map((place, at) => [place, keys[at]]));
  }

  private alterOf(
    { target, fields, given, whole, own }: Change,
    types: ReadonlyMap<Type, Code.Place>,
  ): Flow.Alter {
    const isPart = fields.length > 0;
    return {
      fields,
      ...(isPart ? { type: types.get(this.checker.getTypeAtLocation(target)) } : {}),
      on: isPart ? this.originsOfAll([target], false) : [],
      to: this.namedAt(isPart ? own : target).map(({ name }) => name),
      given: this.originsOfAll(given, true),
      ...(whole ? { whole: this.wholeOf(whole) } : {}),
    };
  }

  private wholeOf(whole: Expression) {
    return { at: this.code.placeOf(whole), ...this.partsOf([whole]) };
  }

  /**
   * The function of the app that a call runs: `false` for one of a package, and `undefined` for
   * one the graph cannot tell: an item of a list, a parameter, or what a call gives.
   */
  private ranBy(called: Expression): Functions.Fn | false | undefined {
    const callee = bare(called);
    if (isCallback(callee)) return callee;

    const [named] = this.namedAt(calledOn(callee).name);
    const handle = named && (named.symbol.valueDeclaration ?? named.symbol.declarations[0]);
    return handle && (isOfPackage(handle.path) ? false : this.heldFn(this.checker.nodeOf(handle)));
  }

  /**
   * The function that a declaration of the app surely holds, by its own code or by another name. A
   * `let` or a member may hold another one: a later one, or that of an object of the same type.
   */
  private heldFn(declared: Node | undefined): Functions.Fn | false | undefined {
    if (!declared) return undefined;
    if (isClassDeclaration(declared)) return makerOf(declared);
    if (isFunctionDeclaration(declared)) return fnOf(declared);
    if (!isVariableDeclaration(declared) || !isFixedName(declared)) return undefined;
    return fnOf(declared) ?? (declared.initializer && this.ranBy(declared.initializer));
  }

  /** The names that the values of some code may come from, or that a part of them may. */
  private originsOfAll(nodes: readonly Node[], isDeep: boolean) {
    return eachOnce(nodes.flatMap((node) => this.originsIn(node, isDeep)));
  }

  /** The names that the value of an expression may come from. A function counts by its answers. */
  private originsIn(node: Node, isDeep: boolean): Flow.Origin[] {
    if (isPropertyAccessExpression(node)) return this.originsOfMember(node, isDeep);
    if (isCall(node)) return this.originsOfCall(node, isDeep);
    if (isCallback(node)) return answersOf(node).flatMap((each) => this.originsIn(each, isDeep));

    const [named] = this.namedAt(isThis(node) ? holderOf(node) : node);
    if (named) return [originOf(named.name, isDeep)];
    return isOnlyNew(node, isDeep) ? [] : this.originsInParts(node, isDeep || !isSame(node));
  }

  private originsInParts(node: Node, isDeep: boolean) {
    const found: Flow.Origin[] = [];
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
    const named = this.namedAt(name);
    const own = named.map((each) => originOf(each.name, isDeep));
    const on = this.originsIn(expression, true);
    if (isThis(expression) || named.some(isOfFn)) return [...own, ...on];
    return on.some((each) => this.modules.has(nameOf(each))) ? own : on;
  }

  /** What a function of the app answers. Any other one may give back what it is given, or holds. */
  private originsOfCall(node: Call, isDeep: boolean): Flow.Origin[] {
    const { expression } = node;
    const { on, name } = calledOn(expression);
    const [callee] = this.namedAt(name);
    if (callee && isOfFn(callee)) return [originOf(callee.name, isDeep)];

    const isList = on.length > 0 && listing.has(name.getText());
    if (copying.has(expression.getText()) || (isList && !isDeep)) return [];
    return this.originsOfAll([expression, ...argumentsAt(node)], true);
  }

  private readFrom(origin: Flow.Origin): Flow.From {
    const declared = this.code.nodeAt(nameOf(origin));
    if (!declared) return nothing;
    const untold = this.untoldOf(declared);
    const from = this.sourcesOf(declared, isDeepOrigin(origin));
    return { ...from, on: eachOnce(from.on), ...(untold ? { untold } : {}) };
  }

  /** The function that a name is a parameter of, when a call the graph cannot follow may call it. */
  private untoldOf(declared: Node) {
    const fn = paramOf(declared)?.parent;
    if (!fn || !isFn(fn)) return undefined;
    const isKnown = isSentOn(fn) && this.ranBy(fn.parent.expression) === false;
    return isKnown ? undefined : this.code.placeOf(fn);
  }

  /** What a declaration has its value from. */
  private sourcesOf(declared: Node, isDeep: boolean): Flow.From {
    if (isBindingElement(declared)) {
      const own = declared.initializer ? this.originsOfAll([declared.initializer], true) : [];
      const around = this.sourcesOf(declared.parent.parent, true);
      return { ...around, on: [...own, ...around.on] };
    }
    if (isParameterDeclaration(declared)) return this.sentTo(declared, isDeep);

    const fn = fnOf(declared);
    if (fn) return { on: answersOf(fn).flatMap((node) => this.originsIn(node, isDeep)) };

    if (!isGiven(declared)) return nothing;
    const { initializer, parent } = declared;
    if (initializer) return { on: this.originsIn(initializer, isDeep) };
    const loop = parent.parent;
    return isForOfStatement(loop) ? { on: this.originsIn(loop.expression, true) } : nothing;
  }

  /** What the code gives a parameter: the list of `rows.map((row) => …)`, or a call's argument. */
  private sentTo(param: ParameterDeclaration, isDeep: boolean): Flow.From {
    const { parent: fn, initializer, dotDotDotToken } = param;
    if (!isFn(fn)) return nothing;
    const own = initializer ? this.originsIn(initializer, isDeep) : [];
    if (isSentOn(fn)) {
      return { on: [...own, ...this.originsOfAll(besides(fn.parent, fn), true)] };
    }

    const [at, isRest] = [fn.parameters.indexOf(param), dotDotDotToken !== undefined];
    return { on: [], sent: { fn: this.code.placeOf(fn), at, isRest, isDeep, own } };
  }

  private readUses(path: string, text: string) {
    return this.code
      .named(path, text)
      .filter(isIdentifier)
      .flatMap((name) => this.useAt(name));
  }

  /** What a name in the code is used for; nothing for a name of a package. */
  private useAt(name: Identifier): Flow.Use[] {
    const [named] = this.namedAt(name);
    const { declared, symbol } = named ?? {};
    if (!declared && symbol?.valueDeclaration) return [];

    const fn = declared && fnOf(declared);
    const use = useOf(name);
    const other = otherName(use);
    return [
      {
        at: this.code.placeOf(name),
        use: this.code.placeOf(use),
        ...(fn ? { fn: this.code.placeOf(fn) } : {}),
        ...(other ? { other: { text: other.text, at: this.code.placeOf(other) } } : {}),
      },
    ];
  }

  private readNamed(place: Code.Place): Flow.Named {
    const fn = this.code.nodeAt(place);
    const name = fn && isFn(fn) ? nameOfFn(fn) : undefined;
    return name ? { text: name.text, at: this.code.placeOf(name) } : { at: place };
  }
}

/** Whether a new value for a name runs a function. */
const isSetter = ({ symbol }: Named) => (symbol.flags & SymbolFlags.SetAccessor) !== 0;

/** Whether a name is a function of the app. */
const isOfFn = ({ declared }: Named) => declared !== undefined && fnOf(declared) !== undefined;
