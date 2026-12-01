import type { Expression, Node } from "typescript-api/ast";
import {
  isCallExpression,
  isObjectLiteralExpression,
  isPropertyAccessExpression,
  isPropertyAssignment,
  isSpreadAssignment,
} from "typescript-api/ast/is";

import { coreName, valueOf } from "./core-code";
import type { Exits } from "./exits";
import type { Tools } from "./tools";
import type { Typed } from "./typed";

/** The Core calls that make a unit from an object of options. */
const makers = new Set(["operation", "resource", "capsule"]);

/** The Core calls whose answer is a unit: a spread of it copies that unit's fields. */
const unitCalls = new Set([...makers, "data", "remoteData"]);

/** The name a spread starts at: `route` in `...route` and in `...route.depends`. */
function rootOf(node: Expression): Expression {
  return isPropertyAccessExpression(node) ? rootOf(node.expression) : node;
}

/** A name that holds a Core unit, through `const`s and imports. */
function isUnit(checker: Typed.Checker, node: Expression) {
  const value = valueOf(checker, node);
  return isCallExpression(value) && unitCalls.has(coreName(checker, value.expression) ?? "");
}

/** The first unit spread into these options, or into an object in them: `route`. */
function spreadUnit(checker: Typed.Checker, options: Expression): string | undefined {
  if (!isObjectLiteralExpression(options)) return;
  for (const property of options.properties) {
    if (isSpreadAssignment(property)) {
      const root = rootOf(property.expression);
      if (isUnit(checker, root)) return root.getText();
    }
    const inner = isPropertyAssignment(property)
      ? spreadUnit(checker, property.initializer)
      : undefined;
    if (inner) return inner;
  }
}

/**
 * `tinker/unit-spread` (#91): an operation, a resource or a capsule made from a spread of
 * another unit. The copy is a second unit with the first one's code, and no graph line says
 * the two share it. The finding is the fact: the reader judges it.
 */
export function findSpreads(checker: Typed.Checker, files: readonly Exits.File[]) {
  return files.flatMap(({ path, source }) => {
    const found: Tools.Found[] = [];
    const visit = (node: Node) => {
      const maker = isCallExpression(node) ? coreName(checker, node.expression) : undefined;
      const [options] = isCallExpression(node) ? node.arguments : [];
      const from = maker && makers.has(maker) && options && spreadUnit(checker, options);
      if (from) {
        const line = source.getLineAndCharacterOfPosition(node.getStart()).line + 1;
        const what = `\`${maker}\` made from a spread of \`${from}\``;
        found.push({ path, line, rule: "tinker/unit-spread", what });
      }
      node.forEachChild(visit);
    };
    visit(source);
    return found;
  });
}
