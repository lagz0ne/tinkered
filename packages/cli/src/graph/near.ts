import { existsSync, readFileSync } from "node:fs";

import { cachePath, writeCache } from "@/cache";
import type { Graph } from "@/graph";
import { hashOf } from "@/hash";
import { proved, proverName } from "@/prove";
import type { Prove } from "@/prove";
import { isFn } from "@/tree";
import { codeIn, put } from "@/typed";
import type { Typed } from "@/typed";

import type { Code } from "./code";
import { fieldsIn, readFn, wordsOf } from "./near-read";
import type { NearRead } from "./near-read";
import { codeOf, topOf } from "./same";
import type { Same } from "./same";

export declare namespace Near {
  /** Two functions whose code is the same but for one mark (ADR 0248 point 1). */
  type Pair = { a: Same.Place; b: Same.Place };
  /**
   * What reads the code of a pair: the app's sources and its checker. With `isKept`, an answer
   * of the last run is not asked again.
   */
  type Reader = { code: Code; checker: Typed.Checker; isKept: boolean };
  /** A pair as tla-ts takes it: the names of its inputs, and the model that runs both on each. */
  type Model = { pair: Pair; names: string[]; text: string };
}

/** The most forms of one pair: each is one action of its model. */
const formsMax = 8;

/** The most inputs that tla-ts tries for one pair. */
const inputsMax = 2000;

const byPlace = (a: Same.Place, b: Same.Place) =>
  a.path === b.path ? a.start - b.start : a.path < b.path ? -1 : 1;

/** The pairs of one shape that differ at the mark `at`: only when the mark has two forms there. */
function pairsAt(places: readonly Same.Place[], at: number): Near.Pair[] {
  const byRest = new Map<string, Same.Place[]>();
  for (const place of places) put(byRest, JSON.stringify(place.marks.toSpliced(at, 1)), place);

  return [...byRest.values()].flatMap((alike) => {
    const firsts = new Map(alike.toReversed().map((place) => [place.marks[at], place]));
    const [a, b, third] = [...firsts.values()].sort(byPlace);
    return a && b && !third ? [{ a, b }] : [];
  });
}

/** The marks that not all of these places have the same: only there can two of them differ. */
function spotsOf([first, ...others]: readonly Same.Place[]) {
  const marks = first?.marks ?? [];
  return marks.flatMap((mark, at) =>
    others.some((other) => other.marks[at] !== mark) ? [at] : [],
  );
}

/**
 * The look-alike pairs of an app (ADR 0248 point 1): two functions with one shape and one other
 * mark. Where three functions or more differ at one mark, they are one function with a
 * parameter, and no pair. A pair is the first place of each form, in the order of the code.
 */
function pairsOf(found: readonly Same.Place[]): Near.Pair[] {
  const byShape = new Map<string, Same.Place[]>();
  for (const place of found.toSorted(byPlace)) put(byShape, place.shape, place);

  return [...byShape.values()].flatMap((places) =>
    spotsOf(places).flatMap((at) => pairsAt(places, at)),
  );
}

/** What each model starts with: how it shows an answer, runs a function, and copies an input. */
const head = `const nearShow = (value: unknown): string => {
  if (value === undefined) return "undefined";
  if (typeof value === "function") return "function";
  if (typeof value === "number" && Number.isNaN(value)) return "NaN";
  if (Array.isArray(value)) return "[" + value.map(nearShow).join(",") + "]";
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  const fields = Object.entries(value).map(([key, item]) => key + ":" + nearShow(item));
  return "{" + fields.sort().join(",") + "}";
};
const nearRun = (work: () => unknown): string => {
  try {
    return nearShow(work());
  } catch {
    return "throws";
  }
};
const nearCopy = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(nearCopy);
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, nearCopy(item)]));
};
let nearSame = true;
`;

/** Each way to take one form of each input. */
const combined = (inputs: readonly NearRead.Input[]) =>
  inputs.reduce<NearRead.Form[][]>(
    (rows, { forms }) => rows.flatMap((row) => forms.map((form) => [...row, form])),
    [[]],
  );

/** A call of one function of the pair: what it is given first, then its parameters, each a copy. */
function callOf(name: string, { gives, inputs }: NearRead.Of) {
  const copies = inputs.map((_, at) => `nearCopy(x${at})`);
  const taken = inputs.length - gives.length;
  return `nearRun(() => ${name}(${copies.slice(taken).join(", ")})(${copies.slice(0, taken).join(", ")}))`;
}

/**
 * The model of one pair: both functions, and one action for each form of the inputs, which says
 * whether the two gave one answer. Each gets its own copy of an input: one may change it.
 */
function modelText(a: NearRead.Of, b: NearRead.Of, forms: readonly NearRead.Form[][]) {
  const actions = forms.map((row, at) => {
    const typed = row.map((form, index) => `x${index}: ${form.parts.join(" | ")}`);
    const same = `nearSame = ${callOf("nearA", a)} === ${callOf("nearB", b)};`;
    return `export const form${at} = (${typed.join(", ")}) => {\n  ${same}\n};`;
  });
  return [
    head,
    `const nearA = (${a.gives.join(", ")}) => (${a.text});`,
    `const nearB = (${b.gives.join(", ")}) => (${b.text});`,
    ...actions,
    `export const equal = () => nearSame;\n`,
  ].join("\n");
}

const formsText = ({ inputs }: NearRead.Of) => JSON.stringify(inputs.map(({ forms }) => forms));

/** The model of a pair that tla-ts can run: both take the same inputs, and not too many. */
function modelOf(pair: Near.Pair, a: NearRead.Of, b: NearRead.Of): Near.Model[] {
  if (formsText(a) !== formsText(b)) return [];

  const forms = combined(a.inputs);
  const inputs = forms.map((row) => row.reduce((product, form) => product * form.count, 1));
  const isSmall =
    forms.length <= formsMax && inputs.reduce((sum, count) => sum + count, 0) <= inputsMax;
  const names = a.inputs.map(({ name }) => name);
  return isSmall ? [{ pair, names, text: modelText(a, b, forms) }] : [];
}

function joined(fields: ReadonlySet<string>, other: ReadonlySet<string>) {
  const all = new Set(fields);
  for (const field of other) all.add(field);
  return all;
}

/** The fields of each input that one of two functions reads, when both read fields alone. */
const both = (a: readonly NearRead.Fields[], b: readonly NearRead.Fields[]) =>
  a.map((fields, at) => {
    const other = b[at];
    return fields && other ? joined(fields, other) : undefined;
  });

/** The models of the pairs that tla-ts can run. */
function modelsOf({ code, checker }: Near.Reader, pairs: readonly Near.Pair[]) {
  const tops = new Map<string, Same.Top>();
  const pieceAt = ({ path, start, end }: Same.Place): NearRead.Piece[] => {
    const source = code.sourceAt(path);
    const fn = source && codeIn(source).find((node) => node.pos === start && node.end === end);
    if (!source || !fn || !isFn(fn)) return [];

    const file = { path, source };
    const top = tops.get(path) ?? topOf(file);
    tops.set(path, top);
    return [{ file, fn, code: codeOf(path, top, fn) }];
  };

  return pairs.flatMap((pair) => {
    const [a] = pieceAt(pair.a);
    const [b] = pieceAt(pair.b);
    if (!a || !b) return [];

    const given = { words: wordsOf(a.fn, b.fn), only: both(fieldsIn(a), fieldsIn(b)) };
    const readA = readFn(checker, a, given);
    const readB = readA && readFn(checker, b, given);
    return readA && readB ? modelOf(pair, readA, readB) : [];
  });
}

type Kept = Record<string, Prove.Answer>;

/** The answers of the last run, by the model each is for. A file that is no such list is none. */
function lastAnswers(path: string | undefined): Kept {
  if (!path || !existsSync(path)) return {};
  try {
    const kept: Kept = JSON.parse(readFileSync(path, "utf8"));
    return kept;
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    return {};
  }
}

/**
 * The answer of tla-ts for each model. An answer is the same for the same model, so a run that
 * may keep facts does not ask again for a model of the last run.
 *
 * @throws `ToolFailed` when tla-ts fails: then no line can be trusted.
 */
function answersOf(path: string | undefined, models: readonly Near.Model[]) {
  const last = lastAnswers(path);
  const keys = models.map(({ text }) => hashOf(`${proverName}\n${text}`));
  const fresh = models.filter((_, at) => !last[keys[at] ?? ""]).map(({ text }) => text);

  const ran = fresh.length ? proved(fresh) : [];
  const answers = models.map(({ text }, at) => last[keys[at] ?? ""] ?? ran[fresh.indexOf(text)]);
  const kept = Object.fromEntries(keys.map((key, at) => [key, answers[at]]));
  if (path && fresh.length) writeCache(path, () => JSON.stringify(kept));
  return answers;
}

/** One token of TLA+'s text of a value: a text first, so a mark inside one is no mark. */
const token = /"(?:\\.|[^"\\])*"|<<|>>|\|->|[[\],]|[^\s"<>[\],|]+/g;

/** Each token as JavaScript writes it: `<<1, 2>>` is `[1,2]`, and `[a |-> TRUE]` is `{a:true}`. */
const written = new Map([
  ["<<", "["],
  [">>", "]"],
  ["[", "{"],
  ["]", "}"],
  ["|->", ":"],
  ["TRUE", "true"],
  ["FALSE", "false"],
  ["Undefined", "undefined"],
  ["Null", "null"],
]);

const depthOf = new Map([
  ["<<", 1],
  ["[", 1],
  [">>", -1],
  ["]", -1],
]);

/**
 * The input of a step's label, `form0(<<"a">>,Undefined) line 9, col 1 to …`, with the name of
 * each input: `list=["a"] limit=undefined`.
 */
function inputOf(label: string, names: readonly string[]) {
  const [, args = ""] = /^\w+\((.*)\) line \d+, col /s.exec(label) ?? [];
  const values = [""];
  let depth = 0;
  for (const [text] of args.matchAll(token)) {
    depth += depthOf.get(text) ?? 0;
    if (text === "," && depth === 0) values.push("");
    else values[values.length - 1] += written.get(text) ?? text;
  }
  return names.map((name, at) => `${name}=${values[at]}`).join(" ");
}

const nameOf = ({ path, owner }: Same.Place) => (owner ? `${path}#${owner}` : path);

const isIn = (inner: Same.Place, outer: Same.Place) =>
  inner.path === outer.path && outer.start <= inner.start && inner.end <= outer.end;

/** Whether the two functions of `outer` hold those of `inner`: then both pairs differ in one mark. */
const holds = (outer: Near.Pair, inner: Near.Pair) =>
  outer !== inner && isIn(inner.a, outer.a) && isIn(inner.b, outer.b);

/**
 * The near lines (ADR 0248): two look-alike functions, and an input where tla-ts saw them give
 * other answers. A pair that it cannot run, or that no small input tells apart, has no line.
 * Neither has a pair inside a pair with a line: the line of the outer one says it. Two pairs
 * of the same two holders with the same input are one line: a line is its own name.
 */
export function nearOf(
  { root }: Typed.App,
  reader: Near.Reader,
  found: readonly Same.Place[],
): Graph.Row[] {
  const models = modelsOf(reader, pairsOf(found));
  const path = reader.isKept ? cachePath(root, "near", "json") : undefined;
  const answers = models.length ? answersOf(path, models) : [];

  const differing = models.flatMap(({ pair, names }, at) => {
    const answer = answers[at];
    return answer?.kind === "differ" ? [{ pair, input: inputOf(answer.label, names) }] : [];
  });
  const rows = differing
    .filter(({ pair }) => !differing.some((other) => holds(other.pair, pair)))
    .map(({ pair, input }): Graph.Row => {
      const label = `near ${nameOf(pair.a)} ${nameOf(pair.b)} differ{${input}}`;
      return { path: pair.a.path, line: pair.a.line, label, parts: [] };
    });
  return [...new Map(rows.map((row) => [row.label, row])).values()];
}
