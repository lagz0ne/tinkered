import type { Expression } from "typescript-api/ast";
import { isExpression } from "typescript-api/ast/is";
import type { Symbol as TsSymbol } from "typescript-api/sync";

import { hashOf } from "@/hash";
import type { Kept } from "@/kept";
import { once, put } from "@/typed";
import type { Typed } from "@/typed";

import { fileOf } from "./code";
import type { Code } from "./code";
import { isDeepOrigin, isOfApp, nameOf, originOf } from "./flow";
import type { Flow } from "./flow";
import type { Remains } from "./remains";
import type { TypeKey } from "./type-key";

export declare namespace Altered {
  /** The operations of the app: the place of each `run`, and of each call that runs it. */
  type Runs = ReadonlyMap<Code.Place, readonly Code.Place[]>;

  /** What the app needs to know of its own code: how values go, and what holds a name. */
  type App = { checker: Typed.Checker; code: Code; kept: Kept; flow: Flow };
}

/**
 * The changes of what a name holds, or of any part of it: one bit for each. `taken` are those that
 * all it comes from has too.
 */
type Held = { lost: bigint; taken: bigint; source: () => Source };

/**
 * What a value comes from: other names, or one list of uses that many share. It `isUntold` when a
 * call that the graph cannot follow may give it too.
 */
type Source = { from: readonly Held[]; isUntold: boolean };

/** The uses of a function: its own, and the texts whose open uses may each be of it. */
type Uses = { own: readonly Code.Place[]; open: readonly string[] };

function heldFrom(read: () => Source): Held {
  let source: Source | undefined;
  return { lost: 0n, taken: 0n, source: () => (source ??= read()) };
}

/** What the code puts in a name later. `isPart`: the name holds an object that gets it. */
type Given = { own: Flow.Origin[]; deep: Flow.Origin[]; isPart: boolean };

/** A field that the code changes in an object, and the place with the type of that object. */
type Loss = { field: string; at: Code.Place };

/**
 * What the code of an app changes after it made it: `words.push("a")`, or `patch.status = "b"`.
 * A change through one name counts for each name the value came from, as in `const same = patch`,
 * or in a function that is given `patch`, however it is called. A call of a function that the
 * graph cannot tell, as in `rules[0](patch)`, may make each change that some function of the app
 * makes of what it is given. Only the field that changes is lost. A `let` that only gets whole
 * values, as in `next = "b"`, holds one of them.
 *
 * It asks only for facts of the code (`Flow`), so a file that is as it was is not read.
 */
export class Altered {
  /** The names that a question was asked about, for one walk after the other. */
  asked = new Set<Flow.Name>();
  private app: Altered.App;
  private runs: Altered.Runs;
  /** The names that get a value the graph cannot read. */
  private lost = new Set<Flow.Name>();
  private later = new Map<Flow.Name, Code.Place[]>();
  private losses: Loss[] = [];
  /** The type at the place of each change, as a kept fact names it. */
  private types: ReadonlyMap<Code.Place, TypeKey.Of>;
  private bits = new Map<string, bigint>();
  private held = once((origin: Flow.Origin) => heldFrom(() => this.sourceOf(origin)));
  private given = new Map<Flow.Name, Given[]>();
  /** The calls of each function of the app. */
  private callsOf = new Map<Code.Place, Code.Place[]>();
  /** The changes that a function the graph cannot tell may make of what it is given. */
  private byUntold = 0n;

  constructor(app: Altered.App, runs: Altered.Runs) {
    this.app = app;
    this.runs = runs;

    const files = app.kept.paths.map((path) => app.flow.ownOf(path));
    for (const { fn, use } of files.flatMap(({ calls }) => calls)) put(this.callsOf, fn, use);
    this.types = new Map(files.flatMap(({ types }) => Object.entries(types)));
    const changes = files.flatMap((file) => file.changes);
    for (const change of changes) this.note(change);
    this.follow(
      changes,
      files.flatMap(({ untold }) => untold),
    );
  }

  /** Whether a name gets a new value after its first one. */
  has(symbol: TsSymbol) {
    const name = this.nameAs(symbol);
    return this.lost.has(name) || this.later.has(name);
  }

  /** The values a name gets after its first one; `undefined` when what it holds is lost. */
  laterOf(symbol: TsSymbol): readonly Expression[] | undefined {
    const name = this.nameAs(symbol);
    if (this.lost.has(name)) return undefined;
    return (this.later.get(name) ?? []).flatMap((place) => {
      const code = this.app.code.nodeAt(place);
      return code && isExpression(code) ? [code] : [];
    });
  }

  /** The changes that may be of what a name holds. */
  lossesOf(symbol: TsSymbol): readonly Remains.Loss[] {
    return this.typedLosses(this.bitsOf(this.nameAs(symbol)));
  }

  private nameAs(symbol: TsSymbol) {
    const name = this.app.flow.nameAs(symbol);
    this.asked.add(name);
    return name;
  }

  private bitsOf(name: Flow.Name) {
    return `${this.held(name).lost} ${this.held(originOf(name, true)).lost}`;
  }

  /** The losses by the bits of a name and of its parts: many names have the same ones. */
  private lossesAt = once((bits: string) => {
    const [own = "", deep = ""] = bits.split(" ").map((each) => BigInt(each).toString(2));
    return this.losses.flatMap((loss, index) => {
      const isDeep = deep.at(-1 - index) === "1";
      return isDeep || own.at(-1 - index) === "1" ? { ...loss, isDeep } : [];
    });
  });

  /** The changes with their types. An answer hangs on those by `saidOf`, not by their files. */
  private typedLosses = once((bits: string): Remains.Loss[] => {
    const { code, checker } = this.app;
    const read = () =>
      this.lossesAt(bits).flatMap(({ field, at, isDeep }) => {
        const node = code.nodeAt(at);
        return node ? [{ field, type: checker.getTypeAtLocation(node), isDeep }] : [];
      });
    const all = code.trace.of(new Set(), read);

    const each = new Map(all.map((loss) => [`${loss.field} ${loss.type.id} ${loss.isDeep}`, loss]));
    return [...each.values()];
  });

  /** The changes as a text. Two of one field in objects of one type say the same. */
  private lossText = once((bits: string) => {
    const losses = this.lossesAt(bits).map(({ field, at, isDeep }) => {
      const type = this.types.get(at);
      return [field, isDeep, type && this.app.kept.typeOf(type)].join();
    });
    return losses.length ? hashOf([...new Set(losses)].sort().join("\n")) : "";
  });

  /**
   * All that the app does to a name, as a text: a fact that asked about the name still holds while
   * the text is the same.
   */
  readonly saidOf = once((name: Flow.Name): string => {
    const later = this.later.get(name) ?? [];
    const state = this.app.kept.stateOf(new Set(later.map(fileOf)));
    const values = later.length ? hashOf([...later, state].join("\n")) : "";
    const lost = this.lost.has(name) ? "lost" : "";
    return [lost, values, this.lossText(this.bitsOf(name))].filter(Boolean).join();
  });

  private note({ on, to, given, whole, fields }: Flow.Alter) {
    const isPart = fields.length > 0;
    const inside = { own: given, deep: given };
    if (isPart && given.length) {
      for (const origin of on) put(this.given, nameOf(origin), { ...inside, isPart: true });
    }

    for (const name of to) {
      put(this.given, name, { ...inside, isPart: false });
      if (whole) {
        put(this.later, name, whole.at);
        put(this.given, name, { own: whole.own, deep: whole.deep, isPart: false });
      } else if (!isPart) this.lost.add(name);
    }
  }

  /**
   * Takes each change to the names that the value may come from. What a function may change of
   * what it is given counts for each call of a function the graph cannot tell.
   */
  private follow(changes: readonly Flow.Alter[], untold: readonly Flow.Origin[]) {
    const found = changes.flatMap(({ fields, type, on }) => {
      const bits = type === undefined ? [] : fields.map((field) => this.bitOf(field, type));
      const held = this.heldOf(on);
      return bits.flatMap((each) => this.reached(held, each));
    });
    this.spread(found);

    const given = this.heldOf(untold);
    for (let done = 0n; this.byUntold & ~done;) {
      const bits = this.byUntold & ~done;
      done |= bits;
      this.spread(this.reached(given, bits));
    }
  }

  private heldOf(origins: Iterable<Flow.Origin>) {
    return [...new Set(origins)].map((origin) => this.held(origin));
  }

  /** Those that these changes are new to. */
  private reached(all: readonly Held[], bits: bigint) {
    const found: Held[] = [];
    for (const held of all) {
      const lost = held.lost | bits;
      if (lost === held.lost) continue;
      held.lost = lost;
      found.push(held);
    }
    return found;
  }

  /** Takes the changes of each name to the names its value comes from, until none is new. */
  private spread(all: Held[]) {
    for (const held of all) {
      const added = held.lost & ~held.taken;
      if (!added) continue;

      held.taken = held.lost;
      const { from, isUntold } = held.source();
      if (isUntold) this.byUntold |= added;
      for (const next of this.reached(from, added)) all.push(next);
    }
  }

  private bitOf(field: string, at: Code.Place) {
    const key = `${field} ${at}`;
    const bit = this.bits.get(key) ?? 1n << BigInt(this.losses.push({ field, at }) - 1);
    this.bits.set(key, bit);
    return bit;
  }

  /** What the value of a name comes from: at its declaration, or later. */
  private sourceOf(origin: Flow.Origin): Source {
    const isDeep = isDeepOrigin(origin);
    const known: Flow.From = isOfApp(nameOf(origin)) ? this.app.flow.fromOf(origin) : { on: [] };
    const { on, sent, untold } = known;

    const given = (this.given.get(nameOf(origin)) ?? []).filter(({ isPart }) => isDeep || !isPart);
    const later = given.flatMap((each) => (isDeep ? each.deep : each.own));

    return {
      from: [...this.heldOf([...on, ...later]), ...(sent ? this.sentTo(sent) : [])],
      isUntold: untold !== undefined && !this.runs.has(untold),
    };
  }

  /** What the calls of a function give a parameter. An operation gets all that its calls send. */
  private sentTo({ fn, own, ...param }: Flow.Sent): readonly Held[] {
    const calls = this.runs.get(fn);
    if (calls) return param.at === 0 ? [] : [this.sentByRuns(calls)];

    const sentBy = this.app.flow.sentBy(param);
    const uses = this.usesOf(fn);
    return [
      ...this.heldOf([...own, ...uses.own.flatMap(sentBy)]),
      ...uses.open.map((text) => this.sentByOpen(sentBy)(text)),
    ];
  }

  private sentByRuns = once((calls: readonly Code.Place[]) =>
    heldFrom(() => ({
      from: this.heldOf(calls.flatMap((call) => this.app.flow.argumentsOf(call))),
      isUntold: false,
    })),
  );

  /**
   * What the open uses of a text give a parameter at one place, and those of each other name they
   * give it. Every function with a name such as `get` may be the one they call, so all of those
   * share this one list: a list for each of them grows with the square of the app.
   */
  private sentByOpen = once((sentBy: (use: Code.Place) => readonly Flow.Origin[]) => {
    const sentIn: (text: string) => Held = once((text: string) =>
      heldFrom(() => {
        const { open, others } = this.placesBy(text);
        const from = [...this.heldOf(open.flatMap(sentBy)), ...others.map(sentIn)];
        return { from, isUntold: false };
      }),
    );
    return sentIn;
  });

  /** The uses of a function, by its name or by another name that the code gives it. */
  private usesOf = once((fn: Code.Place): Uses => {
    const own = new Set(this.callsOf.get(fn));
    const { text: first } = this.app.flow.nameOfFn(fn);
    const open = new Set(first === undefined ? [] : [first]);
    const names = new Set(open);

    for (const text of names) {
      const { sure, others } = this.placesBy(text);
      for (const { use, other } of sure.get(fn) ?? []) {
        if (other?.text === undefined) own.add(use);
        else open.add(other.text);
      }
      for (const other of [...open, ...others]) names.add(other);
    }
    return { own: [...own], open: [...open] };
  });

  /**
   * The places of a text by the function that each one names. `open` are the uses that the graph
   * cannot tell, and those of a value that is no function: any function may be in it. `others` are
   * the names that such a place gives it.
   */
  private placesBy = once((text: string) => {
    const { kept, flow } = this.app;
    const open: Code.Place[] = [];
    const others = new Set<string>();
    const sure = new Map<Code.Place, Flow.Use[]>();

    for (const each of kept.filesWith(text).flatMap((path) => flow.usesIn(path, text))) {
      if (each.fn) put(sure, each.fn, each);
      else if (each.other?.text === undefined) open.push(each.use);
      else others.add(each.other.text);
    }
    return { sure, open, others: [...others] };
  });
}
