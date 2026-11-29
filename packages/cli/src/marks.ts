import { relative } from "node:path";

import ts from "typescript-api";

import { coreName, isCoreFile, ownSymbol } from "./core-code";
import { labelOf } from "./exits";
import type { Exits } from "./exits";
import type { Graph } from "./graph";

/** The Core calls that make a unit with `tags`: its facts (ADR 0129). */
const makers = new Set(["operation", "resource", "data"]);

/** A word of a mark line: no space, brace or comma, so the line splits back into its parts. */
const word = /^[^\s{},]+$/;

/** A literal as a word: text and numbers as written, `?` for what the code does not say. */
function wordOf(node: ts.Expression) {
  if (ts.isStringLiteralLike(node)) {
    return word.test(node.text) ? node.text : JSON.stringify(node.text);
  }
  if (ts.isNumericLiteral(node)) return node.text;
  if (node.kind === ts.SyntaxKind.TrueKeyword) return "true";
  return node.kind === ts.SyntaxKind.FalseKeyword ? "false" : "?";
}

/** The value under `as const`, `satisfies` or brackets: these say nothing of the value. */
function bare(node: ts.Expression): ts.Expression {
  const wrapped =
    ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isParenthesizedExpression(node);
  return wrapped ? bare(node.expression) : node;
}

/** One part: `to{kept}`, or `from{claimed,asked}` for a list, in the order it is written. */
function partOf(name: string, value: ts.Expression) {
  const items = ts.isArrayLiteralExpression(value)
    ? value.elements.map((item) => wordOf(bare(item)))
    : [wordOf(value)];
  return `${name}{${items.join(",")}}`;
}

/** The parts of one key of an object. A key with no value written beside it says `?`. */
function keyParts(prefix: string, property: ts.ObjectLiteralElementLike): string[] {
  const name = `${prefix}${property.name?.getText() ?? "?"}`;
  return ts.isPropertyAssignment(property) ? partsAt(name, property.initializer) : [`${name}{?}`];
}

/**
 * A value as parts, each named by its path (ADR 0178 point 3): `set.status{open}` for an
 * object in an object, `from.0.live{false}` for an object in a list. The line keeps one
 * level of braces, so a reader splits it as it splits each line of the graph.
 */
function partsAt(name: string, written: ts.Expression): string[] {
  const value = bare(written);
  if (ts.isObjectLiteralExpression(value)) {
    const parts = value.properties.flatMap((property) => keyParts(`${name}.`, property));
    return parts.length ? parts : [`${name}{}`];
  }
  const items = ts.isArrayLiteralExpression(value) ? value.elements.map(bare) : [];
  if (!items.some(ts.isObjectLiteralExpression)) return [partOf(name, value)];
  return items.flatMap((item, index) => partsAt(`${name}.${index}`, item));
}

/** A fact's value as parts: one for each key of an object, else one `value{…}`. */
function partsOf(written: ts.Expression | undefined) {
  if (!written) return [];
  const value = bare(written);
  if (!ts.isObjectLiteralExpression(value)) return partsAt("value", value);
  return value.properties.flatMap((property) => keyParts("", property));
}

/** A tag made with `on`: its type is Core's `Tag.Marker` (ADR 0177). */
function isMarker(checker: ts.TypeChecker, made: ts.Expression) {
  const alias = checker.getTypeAtLocation(made).aliasSymbol;
  return (
    alias?.name === "Marker" &&
    alias.declarations?.some((each) => isCoreFile(each.getSourceFile())) === true
  );
}

/** The package of a file under `node_modules`: `@easel/world`, or `zod`. */
const packageOf = (file: string) =>
  /[/\\]node_modules[/\\]((?:@[^/\\]+[/\\])?[^/\\]+)[/\\](?!.*[/\\]node_modules[/\\])/.exec(
    file,
  )?.[1];

/** A package's name, or a file's path from the app's root. */
const whereOf = (root: string, file: string) =>
  (packageOf(file) ?? relative(root, file)).replaceAll("\\", "/");

/**
 * Where a marker is declared, and its name there (ADR 0178): `@easel/world#move` for one of a
 * package, `src/marks.ts#state` for one of the app. A package ships types, so its label is not
 * in the code: the declaration is the one name the code gives each marker.
 */
function nameOf(checker: ts.TypeChecker, root: string, made: ts.Expression) {
  const symbol = ownSymbol(checker, ts.isPropertyAccessExpression(made) ? made.name : made);
  const [declared] = symbol?.declarations ?? [];
  if (!symbol || !declared) return "?";
  return `${whereOf(root, declared.getSourceFile().fileName)}#${symbol.name}`;
}

/** Each call in a unit's `tags`, through a list written in place. */
function factsIn(tags: ts.Expression): ts.CallExpression[] {
  if (ts.isCallExpression(tags)) return [tags];
  return ts.isArrayLiteralExpression(tags) ? tags.elements.flatMap(factsIn) : [];
}

/** A call that makes a unit with `tags`: its options, and what `tags` holds. */
function taggedUnit(checker: ts.TypeChecker, node: ts.Node) {
  if (!ts.isCallExpression(node) || !makers.has(coreName(checker, node.expression) ?? "")) return;
  const [options] = node.arguments;
  if (!options || !ts.isObjectLiteralExpression(options)) return;

  const tags = options.properties.find((each) => each.name?.getText() === "tags");
  return tags && ts.isPropertyAssignment(tags) ? { options, tags: tags.initializer } : undefined;
}

/** The mark lines of one unit, at the line of its call. */
function rowsOf(
  checker: ts.TypeChecker,
  root: string,
  at: { path: string; line: number },
  unit: { options: ts.ObjectLiteralExpression; tags: ts.Expression },
): Graph.Row[] {
  const label = labelOf(unit.options) ?? "?";
  const facts = factsIn(unit.tags).filter((fact) => isMarker(checker, fact.expression));
  return facts.map((fact) => {
    const name = nameOf(checker, root, fact.expression);
    const words = [label, name, ...partsOf(fact.arguments[0])];
    return { ...at, label: `mark ${words.join(" ")}`, parts: [] };
  });
}

/**
 * The mark lines of one file (ADR 0178): one for each fact of a marker in the `tags` of an
 * operation, a resource or a cell. The whole line is its name, so a unit may carry one marker
 * twice. A plain tag's fact gives no line.
 */
export function marksIn(
  checker: ts.TypeChecker,
  root: string,
  { path, source }: Exits.File,
): Graph.Row[] {
  const rows: Graph.Row[] = [];
  const visit = (node: ts.Node) => {
    const unit = taggedUnit(checker, node);
    const line = source.getLineAndCharacterOfPosition(node.getStart()).line + 1;
    if (unit) rows.push(...rowsOf(checker, root, { path, line }, unit));
    ts.forEachChild(node, visit);
  };
  visit(source);
  return rows;
}
