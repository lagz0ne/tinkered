import type { Expression, Node } from "typescript-api/ast";
import { isCallExpression, isPropertyAccessExpression, isSourceFile } from "typescript-api/ast/is";

import { coreName, valueOf } from "./core-code";
import type { Exits } from "./exits";
import type { Tools } from "./tools";
import type { Typed } from "./typed";

/** The Core calls whose code may hold a watch: the unit owns it and ends it (#83). */
const units = new Set(["operation", "resource", "capsule"]);

/** The calls that read one part of a keyed cell. */
const partKinds = new Set(["of", "where"]);

const outside = "outside an operation, resource or capsule";

/** A node inside the call of a Core unit: an operation's `run`, a factory, a capsule hook. */
function inUnit(checker: Typed.Checker, node: Node) {
  for (let up = node.parent; !isSourceFile(up); up = up.parent) {
    if (isCallExpression(up) && units.has(coreName(checker, up.expression) ?? "")) return true;
  }
  return false;
}

/** The unit a `scope.resolve(…)` read names, followed through a `const`. */
function resolved(checker: Typed.Checker, receiver: Expression) {
  const read = valueOf(checker, receiver);
  if (!isCallExpression(read) || coreName(checker, read.expression) !== "resolve") return;
  const [arg] = read.arguments;
  return arg && valueOf(checker, arg);
}

/** The cell a part read is made on: `board.messages` in `board.messages.where(…)`. */
function cellOf(part: Expression | undefined) {
  if (!part || !isCallExpression(part)) return;
  const callee = part.expression;
  if (!isPropertyAccessExpression(callee) || !partKinds.has(callee.name.text)) return;
  return isPropertyAccessExpression(callee.expression) ? callee.expression : undefined;
}

/**
 * The remote part a watch reads, as the code names its cell: `board.messages` for the read
 * `scope.resolve(board.messages.where(…))`, where `board` is a `remoteData(…)` call. A read the
 * code makes some other way gives none.
 */
function remotePart(checker: Typed.Checker, receiver: Expression) {
  const cell = cellOf(resolved(checker, receiver));
  if (!cell) return;
  const board = valueOf(checker, cell.expression);
  const remote = isCallExpression(board) && coreName(checker, board.expression) === "remoteData";
  return remote ? `${cell.expression.getText()}.${cell.name.text}` : undefined;
}

/** What a loose watch reads: a remote part by its cell, or a read the check does not follow. */
function whatOf(checker: Typed.Checker, receiver: Expression) {
  const part = remotePart(checker, receiver);
  return part ? `\`remoteData\` part \`${part}\`: watched ${outside}` : `\`watch\` ${outside}`;
}

/**
 * `tinker/loose-watch` (#83): a call of a Core reader's `watch` outside the call of an
 * operation, a resource or a capsule. No unit owns that watch, so no scope ends it, and no
 * trace or graph shows it. A watch of a remote part, followed through `const`s to its
 * `remoteData(…)` board, names that part. The finding is the fact: the reader judges it.
 */
export function findWatches(checker: Typed.Checker, files: readonly Exits.File[]) {
  return files.flatMap(({ path, source }) => {
    const found: Tools.Found[] = [];
    const visit = (node: Node) => {
      if (
        isCallExpression(node) &&
        isPropertyAccessExpression(node.expression) &&
        node.expression.name.text === "watch" &&
        coreName(checker, node.expression) === "watch" &&
        !inUnit(checker, node)
      ) {
        const line = source.getLineAndCharacterOfPosition(node.getStart()).line + 1;
        const what = whatOf(checker, node.expression.expression);
        found.push({ path, line, rule: "tinker/loose-watch", what });
      }
      node.forEachChild(visit);
    };
    visit(source);
    return found;
  });
}
