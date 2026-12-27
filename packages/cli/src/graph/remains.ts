import { all, SymbolFlags, TypeFlags } from "typescript-api/sync";
import type {
  APIRequestGenerator,
  Checker as TsChecker,
  Symbol as TsSymbol,
  Type,
} from "typescript-api/sync";

import { once } from "@/typed";
import type { Typed } from "@/typed";

import { anyField, fewerItems, moreItems, oneOf, unseenValue } from "./words";
import type { Words } from "./words";

export declare namespace Remains {
  /**
   * A field that the code changes in an object of a type, after it made it. `isDeep` when the
   * object may be any part of the value, and not only the value itself.
   */
  type Loss = { field: string; type: Type; isDeep: boolean };
}

/** Whether a value of this type can be changed in place: a text or a number cannot. */
export const isChangeable = (type: Type): boolean =>
  type.isUnionType()
    ? type.getTypes().some(isChangeable)
    : isLoose(type) || (type.flags & (TypeFlags.Object | TypeFlags.Intersection)) !== 0;

const loose = TypeFlags.Any | TypeFlags.Unknown | TypeFlags.TypeParameter | TypeFlags.NonPrimitive;

/** Whether a value of this type may have any other type too. */
const isLoose = (type: Type) => (type.flags & loose) !== 0;

const deepIn = once(
  (losses: readonly Remains.Loss[]) => losses.filter(({ isDeep }) => isDeep),
  new WeakMap<readonly Remains.Loss[], { answer: Remains.Loss[] }>(),
);

const anyItem = new Set([anyField, moreItems, fewerItems]);

/**
 * What the graph still knows of a value when the code changes a part of it. A change counts only
 * for a type that fits the one it was made on: an object of another type is another object. The
 * types of all the changes of a value are asked in one round.
 */
export class Remains {
  private checker: Typed.Checker;
  /** By the two types: whether an object may be of both. */
  private fitting = new Map<string, boolean>();
  private shapes = new Map<Type, readonly Shape[]>();
  /** The types of the objects that an object, or each item of a list, has in it. */
  private partsOf = once((type: Type) => {
    const item = this.itemOf(type);
    if (item) return [item];
    return this.shapesOf(type)
      .flatMap(({ fields }) => [...fields.values()])
      .map((each) => this.checker.getTypeOfSymbol(each))
      .filter(isChangeable);
  });

  constructor(checker: Typed.Checker) {
    this.checker = checker;
  }

  /** What is left of a value. With no `type`, each change may be of it. */
  of(value: Words.Value, type: Type | undefined, losses: readonly Remains.Loss[]): Words.Value {
    if (!losses.length) return value;
    if (value.kind === "either") {
      return oneOf(value.items.map((item) => this.of(item, type, losses)));
    }

    if (value.kind === "read") return this.ofRead(value, type, losses);
    if (value.kind === "record") return this.ofRecord(value, type, losses);
    return value.kind === "list" ? this.ofList(value, type, losses) : value;
  }

  /** The fields that change in a value of a type itself, and not in a part of it. */
  private lostIn(type: Type | undefined, losses: readonly Remains.Loss[]): string[] {
    const own = type ? this.fitsOf(losses)(type) : losses;
    return own.map(({ field }) => field);
  }

  /** Whether one field of a value of a type changes. */
  isLost(field: string, type: Type, losses: readonly Remains.Loss[]) {
    const all = losses.filter((loss) => loss.field === field || loss.field === anyField);
    return this.lostIn(type, all).length > 0;
  }

  /** Whether something in a value of a type changes, some steps down. */
  isTouched(type: Type, losses: readonly Remains.Loss[], steps = 1): boolean {
    if (this.lostIn(type, losses).length) return true;
    if (!steps) return false;
    const deep = deepIn(losses);
    return (
      deep.length > 0 && this.partsOf(type).some((part) => this.isTouched(part, deep, steps - 1))
    );
  }

  private ofRecord(
    { fields, rest }: Words.Fields,
    type: Type | undefined,
    losses: readonly Remains.Loss[],
  ) {
    const lost = this.lostIn(type, losses);
    if (lost.includes(anyField)) return unseenValue;

    const deep = deepIn(losses);
    const kept = Object.entries(fields).map(([key, each]) => [
      key,
      this.of(each, this.under(type, key), deep),
    ]);
    const gone = lost.map((key) => [key, unseenValue]);
    const all = { ...Object.fromEntries(kept), ...Object.fromEntries(gone) };
    return { kind: "record" as const, fields: all, rest: rest && this.of(rest, type, losses) };
  }

  private ofList(
    { items, rest }: Words.List,
    type: Type | undefined,
    losses: readonly Remains.Loss[],
  ) {
    const lost = this.lostIn(type, losses);
    if ([anyField, moreItems, fewerItems].some((each) => lost.includes(each))) return unseenValue;

    const deep = deepIn(losses);
    const each = (item: Words.Value) => this.of(item, this.itemOf(type), deep);
    return { kind: "list" as const, items: items.map(each), rest: rest && each(rest) };
  }

  /**
   * The rows of a statement, whose columns may change. A row that is taken out of them leaves the
   * others as they are.
   */
  private ofRead(
    read: Words.Read,
    type: Type | undefined,
    losses: readonly Remains.Loss[],
  ): Words.Value {
    if (read.column !== undefined) return read;
    const lost = this.lostIn(type, losses);
    if ([anyField, moreItems, "rows"].some((each) => lost.includes(each))) return unseenValue;
    const inner = this.itemOf(type) ?? this.under(type, "rows");
    return inner ? this.ofRead(read, inner, deepIn(losses)) : this.ofRow(read, type, losses);
  }

  /** One row, or with more tables than one, a row of each. */
  private ofRow(read: Words.Read, type: Type | undefined, losses: readonly Remains.Loss[]) {
    const parts = type && read.tables?.length !== 1 ? this.partsOf(type) : [];
    const lost = [
      ...this.lostIn(type, losses),
      ...parts.flatMap((part) => this.lostIn(part, deepIn(losses))),
    ];
    if (lost.includes(anyField)) return unseenValue;
    return { ...read, changed: [...new Set([...(read.changed ?? []), ...lost])].sort() };
  }

  /** The type of what a value has under a key; `undefined` when the graph cannot tell. */
  private under(type: Type | undefined, key: string) {
    const [one, other] = type ? this.shapesOf(type) : [];
    const found = other ? undefined : one?.fields.get(key);
    return found && this.checker.getTypeOfSymbol(found);
  }

  private itemOf(type: Type | undefined) {
    return type && this.shapesOf(type).find(({ item }) => item !== undefined)?.item;
  }

  private shapesOf(type: Type) {
    this.askShapes([type]);
    return this.shapes.get(type) ?? [];
  }

  private askShapes(types: readonly Type[]) {
    const asked = [...new Set(types)].filter((type) => !this.shapes.has(type));
    const found = this.checker.inRounds(asked, (_, type) => shapesIn(type));
    asked.forEach((type, at) => this.shapes.set(type, found[at] ?? []));
  }

  /**
   * The changes that may be of an object of a type: it may have the field, and be of both. Many
   * values share one list of changes.
   */
  private fitsOf = once(
    (losses: readonly Remains.Loss[]) =>
      once((type: Type) => {
        const mayHave = (field: string) =>
          anyItem.has(field) ||
          this.shapesOf(type).some((each) => each.isOpen || each.fields.has(field));
        const named = losses.filter(({ field }) => mayHave(field));
        this.askFitting(
          type,
          named.map((each) => each.type),
        );
        return named.filter((each) => this.fitting.get(pairOf(type, each.type)));
      }),
    new WeakMap<readonly Remains.Loss[], { answer: (type: Type) => Remains.Loss[] }>(),
  );

  private askFitting(type: Type, others: readonly Type[]) {
    const asked = [...new Set(others)].filter((other) => !this.fitting.has(pairOf(type, other)));
    this.askShapes(asked);
    const found = this.checker.inRounds(asked, (checker, other) =>
      isLike(checker, this.shapesOf(type), this.shapesOf(other)),
    );
    asked.forEach((other, at) => this.fitting.set(pairOf(type, other), found[at] === true));
  }
}

const pairOf = (type: Type, other: Type) => `${type.id} ${other.id}`;

/**
 * An object type and its fields: `needed` are the names of those each object of it has. It is
 * `isOpen` when an object may have others too, and `isLoose` when it may have any type, as a
 * `Record<Key, string>` of a parameter `Key` may.
 */
type Shape = {
  type: Type;
  fields: ReadonlyMap<string, TsSymbol>;
  needed: string[];
  item?: Type;
  isOpen: boolean;
  isLoose: boolean;
};

/** Whether an object may be of a type of each side: the names of their fields say no at no cost. */
function* isLike(
  checker: Pick<TsChecker, "isTypeAssignableTo">,
  ones: readonly Shape[],
  others: readonly Shape[],
): APIRequestGenerator<boolean> {
  const pairs = ones.flatMap((one) => others.map((other) => [one, other] as const));
  if (pairs.some(([one, other]) => one.isLoose || other.isLoose)) return true;

  const asked = pairs
    .flatMap(([one, other]) => [
      { from: one, to: other },
      { from: other, to: one },
    ])
    .filter(({ from, to }) => to.needed.every((name) => from.fields.has(name)));
  const answers = yield* all(
    ...asked.map(({ from, to }) => checker.isTypeAssignableTo.gen(from.type, to.type)),
  );
  return answers.includes(true);
}

/** The shapes of the objects a value of a type may be: one for each type of a union. */
function* shapesIn(type: Type): APIRequestGenerator<Shape[]> {
  const types = type.isUnionType() ? yield* type.getTypes.gen() : [type];
  return yield* all(...types.filter(isChangeable).map(shapeOf));
}

/**
 * The shape of one object type. A mapped type whose keys depend on a type parameter has none by
 * itself, so it may be of any.
 */
function* shapeOf(type: Type): APIRequestGenerator<Shape> {
  const isAny: Shape = { type, fields: new Map(), needed: [], isOpen: true, isLoose: true };
  if (isLoose(type)) return isAny;

  const [fields, open, item] = yield* all(
    type.getProperties.gen(),
    type.getStringIndexType.gen(),
    type.getNumberIndexType.gen(),
  );
  if (type.isMappedType() && !fields.length && !open) return isAny;
  const isNeeded = ({ flags }: TsSymbol) => (flags & SymbolFlags.Optional) === 0;
  return {
    type,
    fields: new Map(fields.map((each) => [each.name, each])),
    needed: fields.filter(isNeeded).map(({ name }) => name),
    item,
    isOpen: open !== undefined,
    isLoose: false,
  };
}
