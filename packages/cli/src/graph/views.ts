import type { CallExpression, Expression, Node, SourceFile } from "typescript-api/ast";
import {
  isArrayLiteralExpression,
  isAsExpression,
  isCallExpression,
  isClassDeclaration,
  isExportAssignment,
  isFunctionDeclaration,
  isIdentifier,
  isParenthesizedExpression,
  isSatisfiesExpression,
  isSpreadElement,
  isVariableStatement,
} from "typescript-api/ast/is";
import type { Symbol as TsSymbol } from "typescript-api/sync";

import { importsOf } from "@/exits";
import type { Exits } from "@/exits";
import type { Graph } from "@/graph";
import type { Typed } from "@/typed";

import { touchesOf } from "./deps";
import { listed, sorted, unseen } from "./file";
import { unitOf } from "./unit-of";

/**
 * A React hook a view line reads: the part it adds to, the Core function that makes the unit its
 * first argument names, and the call on that unit whose fact it gives. A grouped hook also takes
 * a tuple of units as its first argument.
 */
type Hook = { part: "reads" | "runs"; made: string; kind: string; grouped: boolean };

/** The hooks of `@tinkered/react` a view line reads, by their own names. */
const viewHooks = new Map<string, Hook>([
  ["useData", { part: "reads", made: "data", kind: "get", grouped: true }],
  ["useRun", { part: "runs", made: "operation", kind: "run", grouped: false }],
]);

/** Each hook a file imports from `@tinkered/react`, by the symbol of its name in the file. */
function hooksIn(checker: Typed.Checker, source: SourceFile) {
  const hooks = new Map<TsSymbol, Hook>();
  for (const { propertyName, name } of importsOf(source, "@tinkered/react")) {
    const hook = viewHooks.get((propertyName ?? name).text);
    const symbol = checker.getSymbolAtLocation(name);
    if (hook && symbol) hooks.set(symbol, hook);
  }
  return hooks;
}

/**
 * Each top-level declaration of a file, by its name: a function, a class, each `const`, or a
 * default export. A default export with no name is `default`.
 */
function declarationsIn(source: SourceFile) {
  return source.statements.flatMap((statement): { name: string; node: Node }[] => {
    if (isFunctionDeclaration(statement) || isClassDeclaration(statement)) {
      return [{ name: statement.name?.text ?? "default", node: statement }];
    }
    if (isExportAssignment(statement)) return [{ name: "default", node: statement }];
    if (!isVariableStatement(statement)) return [];
    return statement.declarationList.declarations.flatMap((node) =>
      isIdentifier(node.name) ? [{ name: node.name.text, node }] : [],
    );
  });
}

/** The fact one unit gives a hook: the read a `get` makes on it, or the op it runs; else `?`. */
function unitFact(checker: Typed.Checker, { made, kind }: Hook, value: Expression) {
  const unit = isSpreadElement(value) ? undefined : unitOf(checker, value);
  const fact = unit?.made === made ? touchesOf(unit).get(kind)?.fact : undefined;
  return fact ?? unseen;
}

/**
 * The facts one hook call gives, from the unit its first argument names. A grouped hook's tuple
 * written in place gives one fact per item, also under `as const`, `satisfies` or parentheses; a
 * spread item gives `?`. A tuple held in a name is one argument the graph cannot name, so it
 * gives `?`.
 */
function viewCallFacts(checker: Typed.Checker, hook: Hook, call: CallExpression) {
  const [first] = call.arguments;
  if (!first) return [unseen];
  const tuple = hook.grouped ? bare(first) : first;
  if (!isArrayLiteralExpression(tuple)) return [unitFact(checker, hook, first)];
  return tuple.elements.map((item) => unitFact(checker, hook, item));
}

/** A tuple under `as const`, `satisfies` or parentheses is still written in place. */
function bare(node: Expression): Expression {
  const wrapped =
    isAsExpression(node) || isSatisfiesExpression(node) || isParenthesizedExpression(node);
  return wrapped ? bare(node.expression) : node;
}

/** The React hook a call names, by its symbol: `read(…)` is `useData` when it is an alias. */
function hookAt(checker: Typed.Checker, hooks: Map<TsSymbol, Hook>, call: CallExpression) {
  if (!isIdentifier(call.expression)) return undefined;
  const symbol = checker.getSymbolAtLocation(call.expression);
  return symbol && hooks.get(symbol);
}

/** The facts of one view: what each call of a React hook in its code adds, a callback's too. */
function viewFacts(checker: Typed.Checker, hooks: Map<TsSymbol, Hook>, node: Node) {
  const facts = { reads: new Set<string>(), runs: new Set<string>() };
  const see = (call: CallExpression) => {
    const hook = hookAt(checker, hooks, call);
    if (hook) for (const fact of viewCallFacts(checker, hook, call)) facts[hook.part].add(fact);
  };
  const visit = (child: Node) => {
    if (isCallExpression(child)) see(child);
    child.forEachChild(visit);
  };
  visit(node);
  return facts;
}

/**
 * The view lines of one file: a line for each top-level declaration whose code calls `useData`
 * or `useRun` from `@tinkered/react`. The hooks are found by their import, so an alias counts
 * and a local function of the same name does not.
 */
export function viewsIn(checker: Typed.Checker, { path, source }: Exits.File): Graph.Row[] {
  const hooks = hooksIn(checker, source);
  if (!hooks.size) return [];

  return declarationsIn(source).flatMap(({ name, node }) => {
    const { reads, runs } = viewFacts(checker, hooks, node);
    if (!reads.size && !runs.size) return [];
    const line = source.getLineAndCharacterOfPosition(node.getStart()).line + 1;
    const parts = [listed("reads", sorted(reads)), listed("runs", sorted(runs))];
    return [{ path, line, label: `view ${path}#${name}`, parts }];
  });
}
