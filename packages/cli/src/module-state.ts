import ts from "typescript-api";

import { coreName } from "./core-code";
import type { Exits } from "./exits";
import type { Tools } from "./tools";

/** The Core calls whose options hold code that runs in a scope: a run, a factory, a hook. */
const makers = new Set(["operation", "resource", "capsule"]);

/** The operators that write a name: `=`, `+=`, `??=` and the rest. */
const writes = new Set([
  ts.SyntaxKind.EqualsToken,
  ts.SyntaxKind.PlusEqualsToken,
  ts.SyntaxKind.MinusEqualsToken,
  ts.SyntaxKind.QuestionQuestionEqualsToken,
  ts.SyntaxKind.BarBarEqualsToken,
  ts.SyntaxKind.AmpersandAmpersandEqualsToken,
]);

/** Each `let` or `var` a file declares at its top level, by its symbol. */
function moduleLets(checker: ts.TypeChecker, source: ts.SourceFile) {
  const lets = new Set<ts.Symbol>();
  for (const statement of source.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    if (statement.declarationList.flags & ts.NodeFlags.Const) continue;
    for (const { name } of statement.declarationList.declarations) {
      const symbol = ts.isIdentifier(name) ? checker.getSymbolAtLocation(name) : undefined;
      if (symbol) lets.add(symbol);
    }
  }
  return lets;
}

/** The name a node writes: `x = …`, `x += …`, `x++`, `++x`. */
function writtenName(node: ts.Node) {
  if (ts.isBinaryExpression(node) && writes.has(node.operatorToken.kind)) return node.left;
  const counted = ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node);
  return counted ? node.operand : undefined;
}

/**
 * `tinker/module-state` (#88): code of an operation, a resource or a capsule that writes a
 * `let` or `var` of its module. Every scope in the process shares that name, so two scopes
 * write over each other. The finding is the fact: where the write is, and the name.
 */
export function findModuleState(checker: ts.TypeChecker, files: readonly Exits.File[]) {
  return files.flatMap(({ path, source }) => {
    const lets = moduleLets(checker, source);
    if (!lets.size) return [];

    const found: Tools.Found[] = [];
    const visitIn = (maker: string) => (node: ts.Node) => {
      const name = writtenName(node);
      const symbol = name && ts.isIdentifier(name) ? checker.getSymbolAtLocation(name) : undefined;
      if (name && symbol && lets.has(symbol)) {
        const line = source.getLineAndCharacterOfPosition(node.getStart()).line + 1;
        const what = `\`${maker}\` code writes \`${name.getText()}\`, a module-level variable`;
        found.push({ path, line, rule: "tinker/module-state", what });
      }
      ts.forEachChild(node, visitIn(maker));
    };
    const visit = (node: ts.Node): void => {
      const maker = ts.isCallExpression(node) ? coreName(checker, node.expression) : undefined;
      if (maker && makers.has(maker)) return ts.forEachChild(node, visitIn(maker));
      ts.forEachChild(node, visit);
    };
    visit(source);
    return found;
  });
}
