import type { Node } from "typescript-api/ast";
import {
  isArrowFunction,
  isCallExpression,
  isFunctionExpression,
  isMethodDeclaration,
  isPropertyAccessExpression,
  isPropertyAssignment,
} from "typescript-api/ast/is";

import type { Exits } from "@/exits";
import type { Graph } from "@/graph";
import { memberName } from "@/typed";
import type { Typed } from "@/typed";

import { unseen } from "./file";
import { handedTo, stepsAt } from "./tables";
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

/**
 * The writes to a table outside an operation, but for those of a capsule's start: a row per
 * place, with its tables. A package that is handed the database is one too: it may write any. No rule of the graph sees when such a write runs.
 */
export function straysIn(
  checker: Typed.Checker,
  { path, source }: Exits.File,
  operations: readonly Exits.Operation[],
): Graph.Row[] {
  const known = new Set<Node>(operations.map(({ options }) => options));
  const rows: Graph.Row[] = [];
  const visit = (node: Node) => {
    if (known.has(node)) return;
    node.forEachChild(visit);
    const line = source.getLineAndCharacterOfPosition(node.getStart()).line + 1;
    const holder = handedTo(checker, node);
    if (holder) rows.push({ path, line, label: `${holder} at ${path}:${line}`, parts: ["*"] });

    const tables = stepsAt(checker, node)
      .filter(({ verb }) => verb !== "read")
      .map(({ table }) => (table.includes(unseen) ? "*" : table));
    if (!tables.length || isAtStart(node)) return;

    rows.push({ path, line, label: `${path}:${line}`, parts: [...new Set(tables)].sort() });
  };
  visit(source);
  return rows;
}
