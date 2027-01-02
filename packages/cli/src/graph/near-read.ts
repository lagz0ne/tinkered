import { SyntaxKind } from "typescript-api/ast";
import type { Node, ParameterDeclaration } from "typescript-api/ast";
import {
  isArrowFunction,
  isFunctionDeclaration,
  isFunctionExpression,
  isIdentifier,
  isNumericLiteral,
  isObjectBindingPattern,
  isParameterDeclaration,
  isPropertyAccessExpression,
} from "typescript-api/ast/is";
import { TypeFlags } from "typescript-api/sync";
import type { Type } from "typescript-api/sync";

import { reads } from "@/closure";
import type { Exits } from "@/exits";
import { walk } from "@/tree";
import type { Fn } from "@/tree";
import { isStringLiteralLike, isType } from "@/typed";
import type { Typed } from "@/typed";

import type { Same } from "./same";

export declare namespace NearRead {
  /** What a small value is: the model names it so, and one input has values of one kind. */
  type Kind = "text" | "number" | "flag" | "nil" | "list" | "object";
  /**
   * One form of an input: the `parts` of its type as the model writes them, and how many values
   * they are. An input that is a text or an object has two forms: tla-ts lists one kind at a time.
   */
  type Form = { kind: Kind; parts: string[]; count: number };
  type Input = { name: string; forms: Form[] };
  /** The small texts and whole numbers that the inputs of two functions take. */
  type Words = { texts: string[]; numbers: number[] };
  /** A function where it is, with its code as the copy finder reads it. */
  type Piece = { file: Exits.File; fn: Fn; code: Same.Code };
  /** The fields that the code reads of one input, when it reads nothing else of it. */
  type Fields = ReadonlySet<string> | undefined;
  /**
   * A function as tla-ts can run it (ADR 0248): its `text`, the names that a function around it
   * `gives`, and its `inputs`: its parameters, then what it is given.
   */
  type Of = { text: string; gives: string[]; inputs: Input[] };
}

/** The small texts and numbers of each type, before the ones of the code (Jackson's small scope). */
const small = { texts: ["", "a", "b"], numbers: [-1, 0, 1, 2] };

/** The most fields of an input: more give too many values. */
const fieldsMax = 8;

/** The deepest an input goes: a list of objects of lists. */
const depthMax = 3;

/** The names of the language that give the same answer for the same input. */
const pure = new Set([
  "Array",
  "Boolean",
  "Infinity",
  "JSON",
  "Map",
  "Math",
  "NaN",
  "Number",
  "Object",
  "RegExp",
  "Set",
  "String",
  "decodeURIComponent",
  "encodeURIComponent",
  "isFinite",
  "isNaN",
  "parseFloat",
  "parseInt",
  "undefined",
]);

/**
 * Code that tla-ts cannot run as a plain function of its inputs: it reads `this` or its module,
 * or it makes page markup. And a loop that may not end for a small input: the check would hang.
 */
const refused = new Set([
  SyntaxKind.WhileStatement,
  SyntaxKind.DoStatement,
  SyntaxKind.ForStatement,
  SyntaxKind.ThisKeyword,
  SyntaxKind.SuperKeyword,
  SyntaxKind.MetaProperty,
  SyntaxKind.ImportKeyword,
  SyntaxKind.JsxElement,
  SyntaxKind.JsxSelfClosingElement,
  SyntaxKind.JsxFragment,
]);

const plainName = /^[A-Za-z_$][\w$]*$/;

const isScalar = ({ kind }: NearRead.Form) => kind !== "list" && kind !== "object";

const formOf = (kind: NearRead.Kind, parts: string[], count = parts.length): NearRead.Form => ({
  kind,
  parts,
  count,
});

/** Some forms as one: texts with texts, or a form with `null` and `undefined`. */
function merged(forms: readonly NearRead.Form[]): NearRead.Form[] {
  const [first] = forms;
  if (!first) return [];

  const parts = [...new Set(forms.flatMap((form) => form.parts))];
  const count = forms.every(isScalar)
    ? parts.length
    : forms.reduce((sum, form) => sum + form.count, 0);
  return [formOf(first.kind, parts, count)];
}

/** The `random` of `Math`: a name of the language that is pure but for this. */
const isRandom = (node: Node) =>
  isPropertyAccessExpression(node) &&
  node.name.text === "random" &&
  isIdentifier(node.expression) &&
  node.expression.text === "Math";

/** Whether the code under a function has a part that tla-ts cannot run, by its syntax alone. */
function hasRefused(fn: Fn) {
  let isFound = false;
  walk(fn, (node) => {
    isFound ||= !isType(node) && (refused.has(node.kind) || isRandom(node));
  });
  return isFound;
}

/** A plain function: an arrow or a `function` with no `async`, no `*` and no rest parameter. */
function isPlain(fn: Fn) {
  if (!isArrowFunction(fn) && !isFunctionExpression(fn) && !isFunctionDeclaration(fn)) return false;

  const isAsync = fn.modifiers?.some(({ kind }) => kind === SyntaxKind.AsyncKeyword);
  const isStarred = !isArrowFunction(fn) && fn.asteriskToken !== undefined;
  return !isAsync && !isStarred && !fn.parameters.some((parameter) => parameter.dotDotDotToken);
}

/** The name of a parameter where it is declared: no read of its value. */
const isOwnName = (node: Node) => isParameterDeclaration(node.parent) && node.parent.name === node;

/** The fields that a name is read by, when each read of it is `name.field`. */
function fieldsOf(fn: Fn, name: string): NearRead.Fields {
  const fields = new Set<string>();
  let isWhole = false;
  walk(fn, (node) => {
    if (!reads(node) || node.text !== name || isOwnName(node)) return;

    const { parent } = node;
    if (isPropertyAccessExpression(parent) && parent.expression === node) {
      fields.add(parent.name.text);
    } else {
      isWhole = true;
    }
  });
  return isWhole || fields.size === 0 ? undefined : fields;
}

/** The fields that `({ a, b: c }) => …` takes: all that it reads of its parameter. */
function takenBy(fn: Fn, { name }: ParameterDeclaration): NearRead.Fields {
  if (isIdentifier(name)) return fieldsOf(fn, name.text);
  if (!isObjectBindingPattern(name)) return undefined;

  const fields = name.elements.flatMap((element) => {
    const key = element.propertyName ?? element.name;
    return !element.dotDotDotToken && key && isIdentifier(key) ? [key.text] : [];
  });
  return fields.length === name.elements.length ? new Set(fields) : undefined;
}

/** The small values of each input type, as the forms of a model (ADR 0248 point 3). */
class Small {
  /** Whether an input has values that tla-ts cannot list. */
  isRefused = false;
  private checker: Typed.Checker;
  private words: NearRead.Words;

  constructor(checker: Typed.Checker, words: NearRead.Words) {
    this.checker = checker;
    this.words = words;
  }

  formsOf(type: Type, depth: number, only?: ReadonlySet<string>): NearRead.Form[] {
    if (depth > depthMax) return this.refuse();
    if (type.isUnionType()) {
      return this.joined(type.getTypes().flatMap((member) => this.formsOf(member, depth, only)));
    }
    return this.scalarOf(type) ?? this.listOf(type, depth) ?? this.objectOf(type, depth, only);
  }

  private refuse(): NearRead.Form[] {
    this.isRefused = true;
    return [];
  }

  /** The forms of a union: one for each kind, each with `null` and `undefined` when the union has them. */
  private joined(forms: readonly NearRead.Form[]) {
    const nil = forms.filter(({ kind }) => kind === "nil");
    const kinds = ["text", "number", "flag"] as const;
    const scalars = kinds.flatMap((kind) => merged(forms.filter((form) => form.kind === kind)));
    const rest = [...scalars, ...forms.filter((form) => !isScalar(form))];
    return rest.length ? rest.flatMap((form) => merged([form, ...nil])) : merged(nil);
  }

  private scalarOf(type: Type): NearRead.Form[] | undefined {
    if (type.isStringLiteralType()) return [formOf("text", [JSON.stringify(type.value)])];
    if (type.isBooleanLiteralType()) return [formOf("flag", [String(type.value)])];
    if (type.isNumberLiteralType()) {
      const isWhole = Number.isInteger(type.value);
      return isWhole ? [formOf("number", [String(type.value)])] : this.refuse();
    }
    return this.wideOf(type.flags);
  }

  /** A type of many values as its small ones. */
  private wideOf(flags: TypeFlags) {
    const { texts, numbers } = this.words;
    if (flags & TypeFlags.String) {
      const parts = texts.map((text) => JSON.stringify(text));
      return [formOf("text", parts)];
    }
    if (flags & TypeFlags.Number) return [formOf("number", numbers.map(String))];
    if (flags & TypeFlags.Undefined) return [formOf("nil", ["undefined"])];
    return flags & TypeFlags.Null ? [formOf("nil", ["null"])] : undefined;
  }

  /** A list: tla-ts tries each one of up to three items. */
  private listOf(type: Type, depth: number) {
    const name = type.getSymbol()?.name;
    const item =
      name === "Array" || name === "ReadonlyArray" ? type.getNumberIndexType() : undefined;
    if (!item) return undefined;

    const [form, ...more] = this.formsOf(item, depth + 1);
    if (!form || more.length) return this.refuse();

    const count = 1 + form.count + form.count ** 2 + form.count ** 3;
    return [formOf("list", [`(${form.parts.join(" | ")})[]`], count)];
  }

  /** An object by its fields, or by the `only` ones that the code reads. */
  private objectOf(type: Type, depth: number, only?: ReadonlySet<string>) {
    if (!this.isRecord(type)) return this.refuse();

    const fields = type.getProperties().filter(({ name }) => !only || only.has(name));
    const isSmall = fields.length > 0 && fields.length <= fieldsMax;
    if (!isSmall || !fields.every(({ name }) => plainName.test(name))) return this.refuse();

    const forms = fields.map((field) => this.fieldOf(this.checker.getTypeOfSymbol(field), depth));
    const texts = fields.map(({ name }, at) => `${name}: ${forms[at]?.parts.join(" | ")}`);
    const count = forms.reduce((product, form) => product * (form?.count ?? 0), 1);
    return [formOf("object", [`{ ${texts.join("; ")} }`], count)];
  }

  /** An object with fields alone: no function, and no value under any key. */
  private isRecord(type: Type) {
    const isObject = (type.flags & (TypeFlags.Object | TypeFlags.Intersection)) !== 0;
    const calls = [...type.getCallSignatures(), ...type.getConstructSignatures()];
    return isObject && !calls.length && !type.getIndexInfos().length;
  }

  /** A field has values of one kind: tla-ts lists one kind at a time. */
  private fieldOf(type: Type, depth: number) {
    const [form, ...more] = this.formsOf(type, depth + 1);
    if (more.length) this.refuse();
    return form;
  }
}

/** The texts and the whole numbers that a function writes. */
function wordsIn(fn: Fn, { texts, numbers }: NearRead.Words) {
  walk(fn, (node) => {
    if (isStringLiteralLike(node) && !texts.includes(node.text)) texts.push(node.text);
    const number = isNumericLiteral(node) ? Number(node.text) : undefined;
    if (number !== undefined && Number.isInteger(number) && !numbers.includes(number)) {
      numbers.push(number);
    }
  });
}

/**
 * The small texts and numbers for two functions: those of each type, then those that the two
 * write. Each of them gets both, so a value that one tells apart is an input of the other.
 */
export function wordsOf(a: Fn, b: Fn): NearRead.Words {
  const words = { texts: [...small.texts], numbers: [...small.numbers] };
  wordsIn(a, words);
  wordsIn(b, words);
  return words;
}

/** Whether tla-ts has each name that a function reads: it has only the function's text. */
const isAlone = ({ isClosed, names }: Same.Code) =>
  isClosed && names.every((name) => pure.has(name));

/** Whether a declared function calls itself: the copy finder writes its own name so. */
const isRecursive = ({ shape }: Same.Code) => shape.includes("$self");

/** The text of a function as a value: with no `export`, and with no name of its own. */
function textOf({ source: { text } }: Exits.File, fn: Fn) {
  const start = fn.modifiers?.at(-1)?.end ?? fn.getStart();
  const own = isArrowFunction(fn) ? undefined : fn.name;
  return own
    ? text.slice(start, own.getStart()) + text.slice(own.end, fn.end)
    : text.slice(start, fn.end);
}

/** The names of a function's inputs: its parameters, then what a function around it gives. */
const namesOf = ({ fn, code }: NearRead.Piece) => [
  ...fn.parameters.map(({ name }, at) => (isIdentifier(name) ? name.text : `$${at + 1}`)),
  ...code.given.map(({ text }) => text),
];

/** What a function reads of each of its inputs, in their order. */
export const fieldsIn = ({ fn, code }: NearRead.Piece): NearRead.Fields[] => [
  ...fn.parameters.map((parameter) => takenBy(fn, parameter)),
  ...code.given.map(({ text }) => fieldsOf(fn, text)),
];

/**
 * Reads a function for tla-ts (ADR 0248 point 2). It can run a plain function that reads only its
 * inputs and pure names of the language, when each input has small values that it can list.
 * `only` has the fields to list of each input: the twin of the function may read other ones.
 */
export function readFn(
  checker: Typed.Checker,
  piece: NearRead.Piece,
  { words, only }: { words: NearRead.Words; only: readonly NearRead.Fields[] },
): NearRead.Of | undefined {
  const { file, fn, code } = piece;
  if (!isPlain(fn) || hasRefused(fn) || isRecursive(code) || !isAlone(code)) return undefined;

  const lister = new Small(checker, words);
  const nodes = [...fn.parameters, ...code.given];
  checker.askTypesOf(nodes);
  const names = namesOf(piece);
  const inputs = nodes.map((node, at) => ({
    name: names[at] ?? "",
    forms: lister.formsOf(checker.getTypeAtLocation(node), 0, only[at]),
  }));

  const gives = code.given.map(({ text }) => text);
  return lister.isRefused ? undefined : { text: textOf(file, fn), gives, inputs };
}
