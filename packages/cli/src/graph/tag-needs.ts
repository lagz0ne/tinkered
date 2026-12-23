import type { Node, SourceFile } from "typescript-api/ast";
import {
  isArrowFunction,
  isCallExpression,
  isExportSpecifier,
  isFunctionExpression,
  isIdentifier,
  isImportSpecifier,
  isMethodDeclaration,
  isPropertyAssignment,
  isVariableDeclaration,
} from "typescript-api/ast/is";
import type { Symbol as TsSymbol, Type } from "typescript-api/sync";

import type { Exits } from "@/exits";
import type { Kept } from "@/kept";
import { codeIn, memberName } from "@/typed";
import type { Typed } from "@/typed";

import type { Code } from "./code";
import { unseen } from "./file";
import { callAt, coreName, keyText, unitAt } from "./units";
import { depUnit, isResource } from "./uses";

/** The keys whose value only names a tag: it binds none. */
const naming = new Set(["depends", "config"]);

const isFunction = (node: Node) =>
  isArrowFunction(node) || isFunctionExpression(node) || isMethodDeclaration(node);

/** A name where it is made, or passed on by an import or an export. */
const isNamed = (node: Node) =>
  isImportSpecifier(node.parent) ||
  isExportSpecifier(node.parent) ||
  (isVariableDeclaration(node.parent) && node.parent.name === node);

/** A place that gives a tag no value below the scope: `depends`, `config` or `createScope`. */
const isScopePlace = (node: Node) =>
  isPropertyAssignment(node)
    ? naming.has(keyText(memberName(node)) ?? "")
    : isCallExpression(node) && coreName(node) === "createScope";

/** Whether a use of a tag leaves its value the same for the whole scope. */
function isScopeWide(node: Node): boolean {
  if (!node.parent || isFunction(node)) return false;
  return isNamed(node) || isScopePlace(node) || isScopeWide(node.parent);
}

/** The names of the tags that a file makes. */
export const tagsMadeIn = (source: SourceFile) =>
  codeIn(source).flatMap((node) => {
    if (!isVariableDeclaration(node) && !isPropertyAssignment(node)) return [];
    if (!isIdentifier(node.name)) return [];
    const call = node.initializer;
    return call && isCallExpression(call) && coreName(call) === "tag" ? [node.name.text] : [];
  });

/**
 * The tags the app may give a value below the scope: to a session, to one run, or in a hook. An
 * operation that depends on one may answer two callers in two ways.
 */
export function boundTags(checker: Typed.Checker, code: Code, kept: Kept) {
  const names = new Set(kept.paths.flatMap((path) => kept.of(path).own?.of.tags ?? []));
  for (const name of names) for (const other of kept.renamesOf(name)) names.add(other);

  const boundIn = (path: string, name: string) =>
    code
      .named(path, name)
      .filter((node) => isIdentifier(node) && !isScopeWide(node))
      .flatMap((node) => {
        const unit = unitAt(checker, checker.getSymbolAtLocation(node));
        return unit?.made === "tag" ? [unit.label] : [];
      });
  const labels = [...names].flatMap((name) =>
    kept.filesWith(name).flatMap((path) =>
      kept.ask(
        path,
        ({ bound }) => bound,
        name,
        () => boundIn(path, name),
      ),
    ),
  );
  return new Set(labels);
}

/** An operation, by its type: a handle has a `run`; a controller's edge has a handle as target. */
function isOperation(checker: Typed.Checker, type: Type) {
  const target = type.getProperty("target");
  return [type, target && checker.getTypeOfSymbol(target)].some((each) => each?.getProperty("run"));
}

/** The need of an operation for a tag. */
export const tagNeed = (label: string) => `tag:${label}`;

/**
 * The tags of an operation's `depends` whose value may differ between two callers. `asked` are
 * those that do when the app binds them below the scope. A dep the graph cannot name, such as a
 * package's own tag, is `sure`: a `tag:?`.
 */
export function tagNeeds(
  checker: Typed.Checker,
  { options }: Exits.Operation,
  depends: readonly TsSymbol[],
) {
  const units = depends.map((key) => ({
    key,
    unit: depUnit(checker, checker.nodeOf(key.valueDeclaration)),
  }));
  const isUnseen = (key: TsSymbol) => {
    const type = checker.getTypeOfSymbolAtLocation(key, options);
    const isKnown = callAt(checker, key) !== undefined || isResource(checker, type);
    return !isKnown && !isOperation(checker, type);
  };
  return {
    asked: units.flatMap(({ unit }) => (unit?.made === "tag" ? [unit.label] : [])),
    sure: units.flatMap(({ key, unit }) => (!unit && isUnseen(key) ? [tagNeed(unseen)] : [])),
  };
}
