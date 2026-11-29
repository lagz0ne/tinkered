import ts from "typescript-api";

/** A declaration Core's own code makes: its source, or its built types in `dist`. */
export const isCoreFile = ({ fileName }: ts.SourceFile) =>
  /[/\\](@tinkered[/\\]core|packages[/\\]core)[/\\]/.test(fileName);

/** The symbol a name stands for, through an import. */
export function ownSymbol(checker: ts.TypeChecker, node: ts.Node) {
  const symbol = checker.getSymbolAtLocation(node);
  return symbol && symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
}

/** Core's own name for what an expression names: `watch` in `rows.watch`, `resource`. */
export function coreName(checker: ts.TypeChecker, node: ts.Expression) {
  const symbol = ownSymbol(checker, ts.isPropertyAccessExpression(node) ? node.name : node);
  return symbol?.declarations?.some((each) => isCoreFile(each.getSourceFile()))
    ? symbol.name
    : undefined;
}

/** The value a name holds, when the name is a `const`: its initializer, through an import. */
export function valueOf(checker: ts.TypeChecker, node: ts.Expression) {
  if (!ts.isIdentifier(node)) return node;
  const declaration = ownSymbol(checker, node)?.valueDeclaration;
  const constant =
    declaration &&
    ts.isVariableDeclaration(declaration) &&
    ts.getCombinedNodeFlags(declaration) & ts.NodeFlags.Const;
  return (constant && declaration.initializer) || node;
}
