/* oxlint-disable eslint/complexity, tinker/body-steps -- a trial (2026-12-24): split these functions before it lands. */
import { SyntaxKind } from "typescript-api/ast";
import type {
  BinaryExpression,
  CallExpression,
  Expression,
  Node,
  SourceFile,
} from "typescript-api/ast";
import {
  isAwaitExpression,
  isBinaryExpression,
  isCallExpression,
  isConditionalExpression,
  isDoStatement,
  isElementAccessExpression,
  isExpressionStatement,
  isForStatement,
  isIfStatement,
  isNonNullExpression,
  isNoSubstitutionTemplateLiteral,
  isPrefixUnaryExpression,
  isPropertyAccessExpression,
  isStringLiteral,
  isTaggedTemplateExpression,
  isTemplateExpression,
  isWhileStatement,
  isYieldExpression,
} from "typescript-api/ast/is";

import { isSql, sqlChanges } from "./sql";
import { isFn } from "./tree";
import { isType } from "./typed";

export declare namespace Logic {
  /**
   * One fault in the logic of the app's own code, inside a function: `was` is the code, `now` what
   * runs in place of it. `at` is its span in the file.
   */
  type Mutant = { id: number; path: string; line: number; was: string; now: string };
  /** A file with each of its mutants in it, all asleep: `__tinker(id)` wakes one (`logicPrelude`). */
  type Kind = "logic" | "sql";
  type Woven = { path: string; text: string; mutants: Mutant[] };
}

/** How one mutant changes the node it is at. */
type Change =
  /** Another expression in place of this one. */
  | { kind: "swap"; now: string }
  /** The receiver alone, in place of a call of its method. */
  | { kind: "drop"; now: string }
  /** No statement at all. */
  | { kind: "gone"; now: string };

type Found = Change & { node: Node; was?: string; shown?: string };

/** Calls that narrow, order or guard a value: the receiver alone is a program that still runs. */
const narrows = new Set([
  "where",
  "having",
  "orderBy",
  "limit",
  "offset",
  "for",
  "filter",
  "sort",
  "toSorted",
  "slice",
  "reverse",
  "toReversed",
  "trim",
  "toLowerCase",
  "toUpperCase",
  "onConflictDoNothing",
  "distinct",
]);

const pairs: Partial<Record<SyntaxKind, string>> = {
  [SyntaxKind.EqualsEqualsEqualsToken]: "!==",
  [SyntaxKind.ExclamationEqualsEqualsToken]: "===",
  [SyntaxKind.LessThanToken]: "<=",
  [SyntaxKind.LessThanEqualsToken]: "<",
  [SyntaxKind.GreaterThanToken]: ">=",
  [SyntaxKind.GreaterThanEqualsToken]: ">",
  [SyntaxKind.AmpersandAmpersandToken]: "||",
  [SyntaxKind.BarBarToken]: "&&",
  [SyntaxKind.MinusToken]: "+",
  [SyntaxKind.AsteriskToken]: "/",
  [SyntaxKind.PlusToken]: "-",
};

/** Text, or a part that is text: `+` on it joins, and `-` of it is no fault a person makes. */
const isText = (node: Expression): boolean =>
  isStringLiteral(node) ||
  isTemplateExpression(node) ||
  (isBinaryExpression(node) && (isText(node.left) || isText(node.right)));

function binaryNow({ left, operatorToken, right }: BinaryExpression) {
  if (operatorToken.kind === SyntaxKind.PlusToken && (isText(left) || isText(right))) return;
  return pairs[operatorToken.kind];
}

/** Whether a node, or one inside it that is no function of its own, passes a test. */
function holds(node: Node, test: (node: Node) => boolean): boolean {
  let found = false;
  const visit = (each: Node): void => {
    if (found || (each !== node && isFn(each))) return;
    if (test(each)) found = true;
    else each.forEachChild(visit);
  };
  visit(node);
  return found;
}

/** `a?.b.filter(f)`: the call is a part of an optional chain, so its receiver stands alone wrong. */
function chained(node: Node): boolean {
  if (
    isPropertyAccessExpression(node) ||
    isCallExpression(node) ||
    isElementAccessExpression(node)
  ) {
    return Boolean(node.questionDotToken) || chained(node.expression);
  }
  return isNonNullExpression(node) && chained(node.expression);
}

const paused = (node: Node) => isAwaitExpression(node) || isYieldExpression(node);

/** The name of the method a call drops: one that narrows, with a receiver that is a value. */
function dropped(node: CallExpression) {
  const { expression } = node;
  if (!isPropertyAccessExpression(expression) || !narrows.has(expression.name.text)) return;
  if (chained(node) || node.arguments.some((each) => holds(each, paused))) return;
  return expression.name.text;
}

/** A statement that acts: a call, or a write of a name. */
function acts(node: Expression): boolean {
  if (isAwaitExpression(node)) return acts(node.expression);
  if (isCallExpression(node)) return true;
  return isBinaryExpression(node) && node.operatorToken.kind === SyntaxKind.EqualsToken;
}

/** The faults of a statement in SQL: a text that is one, or a `sql` template. */
function sqlAt(node: Node): (Change & { was: string; shown: string })[] {
  if (
    !isStringLiteral(node) &&
    !isTemplateExpression(node) &&
    !isNoSubstitutionTemplateLiteral(node)
  ) {
    return [];
  }
  const { parent } = node;
  const tagged = isTaggedTemplateExpression(parent) && parent.template === node;
  const code = node.getText();
  const text = code.slice(1, -1);
  if (tagged ? !/^sql\b/.test(parent.tag.getText()) : !isSql(text)) return [];
  const tag = tagged ? parent.tag.getText() : "";
  return sqlChanges(text).map(({ was, now, text }) => ({
    kind: "swap",
    now: `${tag}${code[0]}${text}${code[0]}`,
    was,
    shown: now,
  }));
}

function changesAt(node: Node): Change[] {
  if (isIfStatement(node) || isConditionalExpression(node)) return [];
  const { parent } = node;
  const isTest =
    (isIfStatement(parent) && parent.expression === node) ||
    (isConditionalExpression(parent) && parent.condition === node);
  const tests: Change[] = isTest
    ? [
        { kind: "swap", now: "true" },
        { kind: "swap", now: "false" },
      ]
    : [];

  if (isExpressionStatement(node) && acts(node.expression)) return [{ kind: "gone", now: "" }];
  if (isPrefixUnaryExpression(node) && node.operator === SyntaxKind.ExclamationToken) {
    return isTest ? tests : [{ kind: "swap", now: node.operand.getText() }];
  }
  if (isCallExpression(node)) {
    const name = dropped(node);
    return name ? [...tests, { kind: "drop", now: "" }] : tests;
  }
  if (!isBinaryExpression(node)) return tests;

  const { left, right, operatorToken } = node;
  if (operatorToken.kind === SyntaxKind.QuestionQuestionToken) {
    return [...tests, { kind: "swap", now: right.getText() }];
  }
  const now = binaryNow(node);
  /** `true` and `false` stand for a flip of `===` in a test already. */
  const flips = now === "===" || now === "!==";
  if (!now || (isTest && flips)) return tests;
  return [...tests, { kind: "swap", now: `${left.getText()} ${now} ${right.getText()}` }];
}

/** A loop's own test: with `true` in it the run never ends, so it gets no mutant. */
const loopTest = (node: Node, parent: Node | undefined = node.parent) =>
  parent !== undefined &&
  ((isWhileStatement(parent) && parent.expression === node) ||
    (isDoStatement(parent) && parent.expression === node) ||
    (isForStatement(parent) && (parent.condition === node || parent.incrementor === node)));

/** The faults of a file: only code inside a function, as a test can reach it. */
function foundIn(source: SourceFile, kinds: readonly Logic.Kind[]) {
  const found: Found[] = [];
  const visit = (node: Node, inside: boolean): void => {
    if (isType(node) || loopTest(node)) return;
    if (inside && kinds.includes("logic")) {
      for (const change of changesAt(node)) found.push({ ...change, node });
    }
    if (inside && kinds.includes("sql")) {
      // A template and its tag are swapped as one.
      const whole = isTaggedTemplateExpression(node.parent) ? node.parent : node;
      for (const change of sqlAt(node)) found.push({ ...change, node: whole });
    }
    const within = inside || isFn(node);
    node.forEachChild((child) => visit(child, within));
  };
  visit(source, false);
  return found;
}

const short = (text: string) => {
  const flat = text.replaceAll(/\s+/g, " ").trim();
  return flat.length > 110 ? `${flat.slice(0, 109)}…` : flat;
};

/**
 * What wakes one mutant: `TINKER_LOGIC` names it. With `TINKER_LOGIC_SEEN`, each mutant a test
 * file reaches goes to that file once, as `test file<tab>id`.
 */
export const logicPrelude = `
globalThis.__tinker ??= (() => {
  const env = globalThis.process?.env ?? {};
  let on = Number(env.TINKER_LOGIC ?? -1);
  let tap;
  const to = env.TINKER_LOGIC_SEEN;
  const fs = to && process.getBuiltinModule("node:fs");
  const seen = new Set();
  const wake = (id) => {
    if (tap) tap.add(id);
    if (to) {
      const line = (globalThis.__vitest_worker__?.filepath ?? "?") + "\\t" + id;
      if (!seen.has(line)) { seen.add(line); fs.appendFileSync(to, line + "\\n"); }
    }
    return id === on;
  };
  wake.drop = (id, on, name, args) => (wake(id) ? on : on[name](...args()));
  /* For a search in one process: wake another mutant, and gather the ones a call reaches. */
  wake.set = (id) => { on = id; };
  wake.tap = (set) => { tap = set; };
  return wake;
})();
var __tinker = globalThis.__tinker;
`.replaceAll("\n", " ");

/** The code with its mutants in: each asks first whether it is the one awake. */
export function weave(
  source: SourceFile,
  path: string,
  start: number,
  kinds: readonly Logic.Kind[] = ["logic", "sql"],
): Logic.Woven {
  const at = new Map<Node, (Found & { id: number })[]>();
  const mutants: Logic.Mutant[] = [];
  for (const each of foundIn(source, kinds)) {
    const { node, kind, now } = each;
    const id = start + mutants.length;
    const list = at.get(node) ?? [];
    at.set(node, [...list, { ...each, id }]);
    const line = source.getLineAndCharacterOfPosition(node.getStart()).line + 1;
    const receiver = kind === "drop" && isCallExpression(node) ? dropped(node) : undefined;
    mutants.push({
      id,
      path,
      line,
      was: short(
        each.was ??
          (receiver
            ? `….${node.getText().slice(node.getText().lastIndexOf(`.${receiver}(`) + 1)}`
            : node.getText()),
      ),
      now: receiver
        ? `no .${receiver}()`
        : kind === "gone"
          ? "no statement"
          : short(each.shown ?? now),
    });
  }

  const full = source.text;
  /** The text of a node with the mutants inside it woven in, and those at it not. */
  const inner = (node: Node): string => {
    const from = node.getStart();
    let text = "";
    let done = from;
    node.forEachChild((child) => {
      if (child.getStart() < done) return;
      text += full.slice(done, child.getStart()) + woven(child);
      done = child.end;
    });
    return text + full.slice(done, node.end);
  };
  const woven = (node: Node): string => {
    const here = at.get(node);
    if (!here) return inner(node);

    const gone = here.find(({ kind }) => kind === "gone");
    if (gone) return `{ if (!__tinker(${gone.id})) { ${inner(node)} } }`;

    let text = inner(node);
    const drop = here.find(({ kind }) => kind === "drop");
    if (drop && isCallExpression(node) && isPropertyAccessExpression(node.expression)) {
      const args = node.arguments.map((each) => woven(each)).join(", ");
      const { expression, name } = node.expression;
      text = `__tinker.drop(${drop.id}, ${woven(expression)}, "${name.text}", () => [${args}])`;
    }
    const swaps = here.filter(({ kind }) => kind === "swap");
    const tests = swaps.map(({ id, now }) => `__tinker(${id}) ? (${now}) : `).join("");
    return swaps.length ? `(${tests}(${text}))` : text;
  };
  const text = mutants.length
    ? logicPrelude.trim() + " " + full.slice(0, source.getStart()) + inner(source)
    : full;
  return { path, text, mutants };
}
