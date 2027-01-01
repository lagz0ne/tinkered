import { NodeFlags, SyntaxKind } from "typescript-api/ast";
import type { Node, SourceFile } from "typescript-api/ast";
import {
  isBinaryExpression,
  isCallExpression,
  isIdentifier,
  isPostfixUnaryExpression,
  isPrefixUnaryExpression,
  isVariableStatement,
} from "typescript-api/ast/is";
import type { Symbol as TsSymbol } from "typescript-api/sync";

import { coreName } from "./core-code";
import type { Exits } from "./exits";
import type { Tools } from "./tools";
import type { Typed } from "./typed";

/** The Core calls whose options hold code that runs in a scope: a run, a factory, a hook. */
const makers = new Set(["operation", "resource", "keyedResource", "capsule"]);

/** The operators that write a name: `=`, `+=`, `??=` and the rest. */
const writes = new Set([
  SyntaxKind.EqualsToken,
  SyntaxKind.PlusEqualsToken,
  SyntaxKind.MinusEqualsToken,
  SyntaxKind.QuestionQuestionEqualsToken,
  SyntaxKind.BarBarEqualsToken,
  SyntaxKind.AmpersandAmpersandEqualsToken,
]);

/** Each `let` or `var` a file declares at its top level, by its symbol. */
function moduleLets(checker: Typed.Checker, source: SourceFile) {
  const lets = new Set<TsSymbol>();
  for (const statement of source.statements) {
    if (!isVariableStatement(statement)) continue;
    if (statement.declarationList.flags & NodeFlags.Const) continue;
    for (const { name } of statement.declarationList.declarations) {
      const symbol = isIdentifier(name) ? checker.getSymbolAtLocation(name) : undefined;
      if (symbol) lets.add(symbol);
    }
  }
  return lets;
}

/** The name a node writes: `x = …`, `x += …`, `x++`, `++x`. */
function writtenName(node: Node) {
  if (isBinaryExpression(node) && writes.has(node.operatorToken.kind)) return node.left;
  const counted = isPrefixUnaryExpression(node) || isPostfixUnaryExpression(node);
  return counted ? node.operand : undefined;
}

/**
 * `tinker/module-state` (#88): code of an operation, a resource or a capsule that writes a
 * `let` or `var` of its module. Every scope in the process shares that name, so two scopes
 * write over each other. The finding is the fact: where the write is, and the name.
 */
export function findModuleState(checker: Typed.Checker, files: readonly Exits.File[]) {
  return files.flatMap(({ path, source }) => {
    const lets = moduleLets(checker, source);
    if (!lets.size) return [];

    const found: Tools.Found[] = [];
    const visitIn = (maker: string) => (node: Node) => {
      const name = writtenName(node);
      const symbol = name && isIdentifier(name) ? checker.getSymbolAtLocation(name) : undefined;
      if (name && symbol && lets.has(symbol)) {
        const line = source.getLineAndCharacterOfPosition(node.getStart()).line + 1;
        const what = `\`${maker}\` code writes \`${name.getText()}\`, a module-level variable`;
        found.push({ path, line, rule: "tinker/module-state", what });
      }
      node.forEachChild(visitIn(maker));
    };
    const visit = (node: Node): void => {
      const maker = isCallExpression(node) ? coreName(checker, node.expression) : undefined;
      if (maker && makers.has(maker)) return node.forEachChild(visitIn(maker));
      node.forEachChild(visit);
    };
    visit(source);
    return found;
  });
}
