import type { Node } from "typescript-api/ast";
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
import { memberName } from "@/typed";
import type { Typed } from "@/typed";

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

/**
 * The tags the app may give a value below the scope: to a session, to one run, or in a hook. An
 * operation that depends on one may answer two callers in two ways.
 */
export function boundTags(checker: Typed.Checker, files: readonly Exits.File[]) {
  const nodes = files.flatMap(({ source }) => {
    const found: Node[] = [];
    const visit = (node: Node) => {
      node.forEachChild(visit);
      found.push(node);
    };
    visit(source);
    return found;
  });

  const made = nodes.flatMap((node) => {
    if (!isVariableDeclaration(node) && !isPropertyAssignment(node)) return [];
    if (!isIdentifier(node.name)) return [];
    const call = node.initializer;
    return call && isCallExpression(call) && coreName(call) === "tag" ? [node.name.text] : [];
  });
  const names = new Set(made);
  for (const node of nodes) {
    const isRenamed = isImportSpecifier(node) || isExportSpecifier(node);
    const first = isRenamed ? node.propertyName : undefined;
    if (isRenamed && first && names.has(first.text)) names.add(node.name.text);
  }
  const uses = nodes.filter((node) => isIdentifier(node) && names.has(node.text));
  return new Set(
    uses.flatMap((node) => {
      if (isScopeWide(node)) return [];
      const unit = unitAt(checker, checker.getSymbolAtLocation(node));
      return unit?.made === "tag" ? [unit.label] : [];
    }),
  );
}

/** An operation, by its type: a handle has a `run`; a controller's edge has a handle as target. */
function isOperation(checker: Typed.Checker, type: Type) {
  const target = type.getProperty("target");
  return [type, target && checker.getTypeOfSymbol(target)].some((each) => each?.getProperty("run"));
}

/**
 * The tags of an operation's `depends` whose value may differ between two callers:
 * `tag:viewer`, or `tag:?` for a dep the graph cannot name, such as a package's own tag.
 */
export function tagNeeds(
  checker: Typed.Checker,
  { options }: Exits.Operation,
  depends: readonly TsSymbol[],
  bound: ReadonlySet<string>,
) {
  return depends.flatMap((key) => {
    const unit = depUnit(checker, key.valueDeclaration?.resolve());
    if (unit) return unit.made === "tag" && bound.has(unit.label) ? [`tag:${unit.label}`] : [];

    const type = checker.getTypeOfSymbolAtLocation(key, options);
    const isKnown = callAt(checker, key) !== undefined || isResource(checker, type);
    return isKnown || isOperation(checker, type) ? [] : [`tag:${unseen}`];
  });
}
