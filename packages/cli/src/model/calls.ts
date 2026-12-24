/* oxlint-disable eslint/complexity, tinker/body-steps -- a trial (2026-12-24): split these functions before it lands. */
import * as fc from "fast-check";

/** What this file reads of a Zod schema: its definition, the same in `zod` and `zod/mini`. */
type Schema = { _zod: { def: Def } };

type Def = {
  type: string;
  shape?: Record<string, Schema>;
  innerType?: Schema;
  element?: Schema;
  items?: Schema[];
  options?: Schema[];
  in?: Schema;
  keyType?: Schema;
  valueType?: Schema;
  entries?: Record<string, string | number>;
  values?: readonly unknown[];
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

export declare namespace Calls {
  /** One call of an api: its address and its input. */
  type Call = { op: string; input: unknown };
  /**
   * Values for the fields a schema says too little of, by address and path, the longest match
   * first: `"pr.unlink.invoice"`, then `invoice`. An id, an email or a name must meet a row that
   * is there, or most calls end at "not found".
   */
  type Fields = Record<string, fc.Arbitrary<unknown>>;
  /** What `rpc({ … })` gives: its contract by address. */
  type Api = { contracts: Record<string, { input?: unknown }> };
}

const checksOf = ({ checks = [] }: Def) => checks.map((each) => each._zod.def);

/** Text a person types, with the odd ones: accents, quotes, spaces at the ends, SQL and HTML. */
const words = fc.oneof(
  { weight: 4, arbitrary: fc.string({ minLength: 1, maxLength: 12 }) },
  { weight: 2, arbitrary: fc.string({ unit: "grapheme", minLength: 1, maxLength: 8 }) },
  {
    weight: 1,
    arbitrary: fc.constantFrom("Hóa đơn số 1", " a ", "O'Brien", "100%_", "<b>x</b>", "null", "0"),
  },
);

/** An address Zod takes: `fc.emailAddress` also makes the rare ones that Zod refuses. */
const email = fc.stringMatching(
  /^[a-z0-9]{1,8}([.+_-][a-z0-9]{1,5})?@[a-z0-9]{1,8}(\.[a-z]{2,4}){1,2}$/,
);

function textOf(def: Def) {
  const checks = checksOf(def);
  const format = def.format ?? checks.find((each) => each.format)?.format;
  if (format === "email") return email;
  if (format === "url") return fc.webUrl();
  if (format === "uuid" || format === "guid") return fc.uuid();
  const pattern = checks.find((each) => each.pattern)?.pattern;
  if (format === "regex" && pattern) return fc.stringMatching(pattern);
  if (format) {
    throw new Error(
      `no values known for a string of format "${format}": name the field in \`fields\``,
    );
  }

  const least = Math.max(0, ...checks.map(({ minimum, length }) => minimum ?? length ?? 0));
  const most = Math.min(...checks.map(({ maximum, length }) => maximum ?? length ?? Infinity));
  // A check may read the text after a trim, so the least length holds for the trimmed text.
  return fc
    .oneof({ weight: 5, arbitrary: words }, { weight: least ? 0 : 1, arbitrary: fc.constant("") })
    .filter((text) => text.trim().length >= least && text.length <= most);
}

function numberOf(def: Def) {
  const checks = checksOf(def);
  const whole = Boolean(def.format ?? checks.find((each) => each.format)?.format);
  let min = -1000;
  let max = 1000;
  for (const { check, value, inclusive } of checks) {
    const step = inclusive ? 0 : 1;
    if (check === "greater_than") {
      [min, max] = [Number(value) + step, Math.max(max, Number(value) + 1000)];
    }
    if (check === "less_than") max = Number(value) - step;
  }
  return whole
    ? fc.integer({ min, max })
    : fc.oneof(fc.integer({ min, max }), fc.double({ min, max, noNaN: true }));
}

/** Values a schema lets in: what a caller may send. `path` is where it stands, for `fields`. */
function valuesOf(
  schema: Schema,
  fields: Calls.Fields,
  path: string[],
  /** The whole input: only its full address names it, for `note.thread` is no field `thread`. */
  whole = false,
): fc.Arbitrary<unknown> {
  const { def } = schema._zod;
  // A field left out, or null, stays a choice of the schema: the given values are for the rest.
  const wraps = ["optional", "nullable", "default", "prefault"].includes(def.type);
  for (let from = 0; from < (whole ? 1 : path.length) && !wraps; from++) {
    const given = fields[path.slice(from).join(".")];
    if (given) return given;
  }
  const inner = () => valuesOf(def.innerType!, fields, path, whole);

  switch (def.type) {
    case "string":
      return textOf(def);
    case "number":
      return numberOf(def);
    case "int":
      return fc.integer({ min: -1000, max: 1000 });
    case "boolean":
      return fc.boolean();
    case "null":
      return fc.constant(null);
    case "undefined":
    case "void":
      return fc.constant(undefined);
    case "enum":
      return fc.constantFrom(...Object.values(def.entries!));
    case "literal":
      return fc.constantFrom(...def.values!);
    case "nullable":
      return fc.option(inner(), { nil: null, freq: 4 });
    case "optional":
    case "default":
    case "prefault":
      return fc.option(inner(), { nil: undefined, freq: 3 });
    case "readonly":
    case "nonoptional":
    case "catch":
      return inner();
    case "pipe":
      return valuesOf(def.in!, fields, path);
    case "array":
      return fc.array(valuesOf(def.element!, fields, path), { maxLength: 3 });
    case "tuple":
      return fc.tuple(...def.items!.map((each) => valuesOf(each, fields, path)));
    case "union":
      return fc.oneof(...def.options!.map((each) => valuesOf(each, fields, path)));
    case "record":
      return fc.dictionary(
        valuesOf(def.keyType!, fields, path) as fc.Arbitrary<string>,
        valuesOf(def.valueType!, fields, path),
        { maxKeys: 3 },
      );
    case "object": {
      const shape = Object.entries(def.shape!).map(
        ([name, each]) => [name, valuesOf(each, fields, [...path, name])] as const,
      );
      return fc
        .record(Object.fromEntries(shape), { noNullPrototype: true })
        .map((value) =>
          Object.fromEntries(Object.entries(value).filter(([, each]) => each !== undefined)),
        );
    }
    default:
      throw new Error(
        `${path.join(".")}: a "${def.type}" schema says nothing of its values. Name them in \`fields\`.`,
      );
  }
}

/**
 * Every call of an api, made from its own schemas: a new operation joins the search with no line
 * of test. `leave` names the ones left out.
 */
export function callsOf(api: Calls.Api, fields: Calls.Fields = {}, leave: string[] = []) {
  const each = Object.entries(api.contracts)
    .filter(([op]) => !leave.includes(op))
    .map(([op, { input }]) => {
      const values = input
        ? valuesOf(input as Schema, fields, op.split("."), true)
        : fc.constant(undefined);
      return [op, values.map((value): Calls.Call => ({ op, input: value }))] as const;
    });
  return Object.fromEntries(each);
}
