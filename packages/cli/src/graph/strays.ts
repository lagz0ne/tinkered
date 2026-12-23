import type { Node, SourceFile } from "typescript-api/ast";
import {
  isArrowFunction,
  isCallExpression,
  isFunctionExpression,
  isImportDeclaration,
  isJsxClosingElement,
  isMethodDeclaration,
  isPropertyAccessExpression,
  isPropertyAssignment,
} from "typescript-api/ast/is";

import type { Exits } from "@/exits";
import type { Graph } from "@/graph";
import { isType, memberName } from "@/typed";
import type { Typed } from "@/typed";

import { typesFor } from "./database";
import { unseen } from "./file";
import { handedTo, handing, stepsAt } from "./tables";
import { keyText } from "./units";

/** The calls that run their callback before they answer. */
const atOnce = new Set(["transaction", "forEach", "map", "flatMap"]);

/** Whether a function runs where it is written: it is the callback of such a call. */
function runsAtOnce({ parent }: Node) {
  return (
    isCallExpression(parent) &&
    isPropertyAccessExpression(parent.expression) &&
    atOnce.has(parent.expression.name.text)
  );
}

/** A function that runs at a time of its own, not where it is written. */
const isOwnTime = (node: Node) =>
  isMethodDeclaration(node) ||
  ((isArrowFunction(node) || isFunctionExpression(node)) && !runsAtOnce(node));

/**
 * Whether code runs once, as a capsule starts: in the `start` hook itself, not in a function the
 * hook hands on. A migration is such a write: no answer is kept before it.
 */
function isAtStart(node: Node): boolean {
  if (!node.parent) return false;
  if (!isOwnTime(node)) return isAtStart(node.parent);

  const member = isMethodDeclaration(node) ? node : node.parent;
  const isMember = isMethodDeclaration(member) || isPropertyAssignment(member);
  return isMember && keyText(memberName(member)) === "start";
}

/** Code that runs nothing: a type, an import, or the end of a tag. */
const isIdle = (node: Node) =>
  isType(node) || isImportDeclaration(node) || isJsxClosingElement(node);

/** The code of a file outside its operations: a node comes after what is in it. */
function outsideOf(source: SourceFile, operations: ReadonlySet<Node>) {
  const found: Node[] = [];
  const visit = (node: Node) => {
    if (operations.has(node) || isIdle(node)) return;
    node.forEachChild(visit);
    found.push(node);
  };
  visit(source);
  return found;
}

/**
 * The writes to a table outside an operation, but for those of a capsule's start: a row per
 * place, with its tables. A package that is handed the database is one too: it may write any. No rule of the graph sees when such a write runs.
 */
export function straysIn(
  checker: Typed.Checker,
  files: readonly Exits.File[],
  operations: readonly Exits.Operation[],
): Graph.Row[] {
  const known = new Set<Node>(operations.map(({ options }) => options));
  const code = files.map((file) => ({ file, nodes: outsideOf(file.source, known) }));
  checker.askTypesOf(
    code.flatMap(({ nodes }) =>
      nodes.flatMap((node) => [...typesFor(checker, node), ...handing(checker, node).given]),
    ),
  );
  return code.flatMap(({ file, nodes }) => nodes.flatMap((node) => rowsAt(checker, file, node)));
}

function rowsAt(checker: Typed.Checker, { path, source }: Exits.File, node: Node): Graph.Row[] {
  const holder = handedTo(checker, node);
  const tables = stepsAt(checker, node)
    .filter(({ verb }) => verb !== "read")
    .map(({ table }) => (table.includes(unseen) ? "*" : table));
  const isStray = tables.length > 0 && !isAtStart(node);
  if (!holder && !isStray) return [];

  const line = source.getLineAndCharacterOfPosition(node.getStart()).line + 1;
  const at = { path, line };
  const handed = holder ? [{ ...at, label: `${holder} at ${path}:${line}`, parts: ["*"] }] : [];
  const parts = [...new Set(tables)].sort();
  return isStray ? [...handed, { ...at, label: `${path}:${line}`, parts }] : handed;
}
