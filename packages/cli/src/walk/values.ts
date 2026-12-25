import * as fc from "fast-check";

import { raise } from "@/errors";

/** What the walk reads of a Zod schema: its definition, the same in `zod` and `zod/mini`. */
type Schema = {
  _zod: { def: Def };
  "~standard": { validate: (value: unknown) => { issues?: unknown } };
};

type Def = {
  type: string;
  shape: Record<string, Schema>;
  innerType: Schema;
  element: Schema;
  items: Schema[];
  options: Schema[];
  in: Schema;
  keyType: Schema;
  valueType: Schema;
  entries: Record<string, string | number>;
  values: readonly unknown[];
  format?: string;
  checks?: { _zod: { def: Check } }[];
};

type Check = {
  check: string;
  minimum?: number;
  maximum?: number;
  length?: number;
  value?: number | bigint;
  inclusive?: boolean;
  format?: string;
  pattern?: RegExp;
};

export declare namespace Values {
  /**
   * Values for the fields a schema says too little of, by address and path, the longest match
   * first: `"pr.unlink.invoice"`, then `invoice`. An id, an email or a name must meet a row that
   * is there, or most calls end at "not found".
   */
  type Fields = Record<string, fc.Arbitrary<unknown>>;
}

/** Where a schema stands: its path, the values the app gave, and how to go one step in. */
type At = {
  path: readonly string[];
  fields: Values.Fields;
  /** The whole input: only its full address names it, for `note.thread` is no field `thread`. */
  whole: boolean;
};

const noValues = (at: string, why: string) =>
  raise("NoValues", { at, reason: `${at}: ${why}; name some in \`values\`` });

const checksOf = ({ checks = [] }: Def) => checks.map((each) => each._zod.def);
const formatOf = (def: Def) => def.format ?? checksOf(def).find(({ format }) => format)?.format;

/** Text a person types, with the odd ones: accents, quotes, spaces at the ends, SQL and HTML. */
const words = fc.oneof(
  { weight: 4, arbitrary: fc.string({ minLength: 1, maxLength: 12 }) },
  { weight: 2, arbitrary: fc.string({ unit: "grapheme", minLength: 1, maxLength: 8 }) },
  {
    weight: 1,
    arbitrary: fc.constantFrom("Hóa đơn số 1", " a ", "O'Brien", "100%_", "<b>x</b>", "null", "0"),
  },
);

/** Zod refuses some of the rare addresses `fc.emailAddress` makes, so `email` has its own form. */
const formats: Record<string, () => fc.Arbitrary<string>> = {
  email: () =>
    fc.stringMatching(/^[a-z0-9]{1,8}([.+_-][a-z0-9]{1,5})?@[a-z0-9]{1,8}(\.[a-z]{2,4}){1,2}$/),
  url: () => fc.webUrl(),
  uuid: () => fc.uuid(),
  guid: () => fc.uuid(),
};

/** A check may read the text after a trim, so the least length holds for the trimmed text. */
function plainText(checks: Check[]) {
  const least = Math.max(0, ...checks.map(({ minimum, length }) => minimum ?? length ?? 0));
  const most = Math.min(...checks.map(({ maximum, length }) => maximum ?? length ?? Infinity));
  const empty = { weight: least ? 0 : 1, arbitrary: fc.constant("") };

  return fc
    .oneof({ weight: 5, arbitrary: words }, empty)
    .filter((text) => text.trim().length >= least && text.length <= most);
}

function textOf(def: Def, { path }: At) {
  const checks = checksOf(def);
  const format = formatOf(def);
  if (!format) return plainText(checks);

  const known = formats[format];
  if (known) return known();
  const pattern = checks.find((each) => each.pattern)?.pattern;
  if (format === "regex" && pattern) return fc.stringMatching(pattern);
  return noValues(path.join("."), `the walk makes no value for text of the format "${format}"`);
}

/** The end that lets the least through, of all that the checks of one kind give. */
const endOf = (checks: Check[], kind: string, way: 1 | -1) =>
  checks
    .filter(({ check }) => check === kind)
    .map(({ value, inclusive }) => ({ at: Number(value), out: !inclusive }))
    .toSorted((a, b) => (b.at - a.at) * way || Number(b.out) - Number(a.out))
    .at(0);

/** The least and the most a number may be: 1,000 to each side where the schema gives no end. */
function rangeOf(checks: Check[]) {
  const from = endOf(checks, "greater_than", 1);
  const to = endOf(checks, "less_than", -1);
  const low = from ?? { at: Math.min(0, to?.at ?? 0) - 1000, out: false };
  const high = to ?? { at: Math.max(0, from?.at ?? 0) + 1000, out: false };

  return { min: low.at, max: high.at, minExcluded: low.out, maxExcluded: high.out };
}

function numberOf(def: Def) {
  const range = rangeOf(checksOf(def));
  const min = range.minExcluded ? Math.floor(range.min) + 1 : Math.ceil(range.min);
  const max = range.maxExcluded ? Math.ceil(range.max) - 1 : Math.floor(range.max);
  if (formatOf(def)) return fc.integer({ min, max });

  const any = fc.double({ ...range, noNaN: true });
  return min > max ? any : fc.oneof(fc.integer({ min, max }), any);
}

/** A field the schema lets be left out is left out, as JSON has no `undefined`. */
const objectOf = ({ shape }: Def, at: At) =>
  fc
    .record(
      Object.fromEntries(
        Object.entries(shape).map(([name, each]) => [name, valuesOf(each, inside(at, name))]),
      ),
    )
    .map((value) =>
      Object.fromEntries(Object.entries(value).filter(([, each]) => each !== undefined)),
    );

const inside = (at: At, name: string): At => ({ ...at, path: [...at.path, name], whole: false });

const same = ({ innerType }: Def, at: At) => valuesOf(innerType, at);

const absent = (freq: number, nil: null | undefined) => (def: Def, at: At) =>
  fc.option(same(def, at), { nil, freq });

/** Each kind of schema that says enough of its values. */
const kinds: Record<string, (def: Def, at: At) => fc.Arbitrary<unknown>> = {
  string: textOf,
  number: numberOf,
  boolean: () => fc.boolean(),
  null: () => fc.constant(null),
  undefined: () => fc.constant(undefined),
  void: () => fc.constant(undefined),
  enum: ({ entries }) => fc.constantFrom(...Object.values(entries)),
  literal: ({ values }) => fc.constantFrom(...values),
  nullable: absent(4, null),
  optional: absent(3, undefined),
  default: absent(3, undefined),
  prefault: absent(3, undefined),
  readonly: same,
  nonoptional: same,
  catch: same,
  pipe: (def, at) => valuesOf(def.in, at),
  array: ({ element }, at) => fc.array(valuesOf(element, at), { maxLength: 3 }),
  tuple: ({ items }, at) => fc.tuple(...items.map((each) => valuesOf(each, at))),
  union: ({ options }, at) => fc.oneof(...options.map((each) => valuesOf(each, at))),
  record: ({ keyType, valueType }, at) =>
    fc
      .array(fc.tuple(valuesOf(keyType, at), valuesOf(valueType, at)), {
        maxLength: 3,
      })
      .map((all) => Object.fromEntries(all.map(([key, value]) => [String(key), value]))),
  object: objectOf,
};

/** A field left out, or null, stays a choice of the schema: a given value is for the rest. */
const wraps = new Set(["optional", "nullable", "default", "prefault"]);

/** The value the app gave for this place: the longest name wins. */
function givenFor({ path, fields, whole }: At) {
  const names = path.map((_, from) => path.slice(from).join("."));
  const name = (whole ? names.slice(0, 1) : names).find((each) => fields[each]);
  return name === undefined ? undefined : fields[name];
}

function valuesOf(schema: Schema, at: At): fc.Arbitrary<unknown> {
  const { def } = schema._zod;
  const given = wraps.has(def.type) ? undefined : givenFor(at);
  if (given) return given;

  const make = kinds[def.type];
  if (!make) {
    return noValues(at.path.join("."), `the walk makes no value for the kind "${def.type}"`);
  }
  return make(def, at);
}

/** How many values a schema gets to take one: with none, the walk would try for ever. */
const TRIES = 100;

/**
 * Inputs an operation takes, made from its own schema: what a caller may send. The schema has the
 * last word, for a rule of its own (`refine`) says nothing of the values it wants.
 */
export async function inputsOf(name: string, input: unknown, fields: Values.Fields) {
  if (!input) return fc.constant(undefined);

  const schema = input as Schema;
  const made = valuesOf(schema, { path: name.split("."), fields, whole: true });
  const takes = (value: unknown) => !schema["~standard"].validate(value).issues;
  const tried = await fc.sample(made, { numRuns: TRIES, seed: 1 });
  if (tried.some(takes)) return made.filter(takes);
  return noValues(name, `the schema takes none of ${TRIES} values that the walk made`);
}
