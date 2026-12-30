import { relative } from "node:path";

import { SyntaxKind } from "typescript-api/ast";
import type {
  CallExpression,
  Node,
  ObjectLiteralExpression,
  PropertyAssignment,
  SourceFile,
} from "typescript-api/ast";
import {
  isCallExpression,
  isIdentifier,
  isImportDeclaration,
  isNamedImports,
  isObjectLiteralExpression,
  isPropertyAccessExpression,
  isPropertyAssignment,
  isShorthandPropertyAssignment,
  isStringLiteral,
} from "typescript-api/ast/is";
import { API } from "typescript-api/sync";

import type { Codemod } from "./codemods";
import type { Typed } from "./typed";

const codeFile = /\.(?:ts|tsx|mts|cts)$/;
const coreModule = /^@tinkered\/core(\/|$)/;

/** One change to a file's text: the span it replaces, and the new text. */
type Edit = { start: number; end: number; text: string };

type Scan = {
  source: SourceFile;
  text: string;
  names: Map<string, string>;
  edits: Edit[];
  needed: Set<string>;
  byHand: number[];
};

/** The named imports of one statement, when it imports from Core. */
function coreBindingsOf(statement: Node) {
  if (!isImportDeclaration(statement) || !isStringLiteral(statement.moduleSpecifier)) {
    return undefined;
  }
  if (!coreModule.test(statement.moduleSpecifier.text)) return undefined;
  const bindings = statement.importClause?.namedBindings;
  return bindings && isNamedImports(bindings) ? bindings : undefined;
}

function coreNames(source: SourceFile): Map<string, string> {
  const names = new Map<string, string>();
  for (const statement of source.statements) {
    for (const element of coreBindingsOf(statement)?.elements ?? []) {
      names.set(element.name.text, (element.propertyName ?? element.name).text);
    }
  }
  return names;
}

/** The property named `name` of an object literal, when it is written there plainly. */
function propertyOf(object: ObjectLiteralExpression, name: string) {
  return object.properties.find(
    (property) =>
      (isPropertyAssignment(property) || isShorthandPropertyAssignment(property)) &&
      isIdentifier(property.name) &&
      property.name.text === name,
  );
}

/** Whether a property is `mode: "keyed"`. */
function isKeyedMode(property: Node | undefined): property is PropertyAssignment {
  return (
    property !== undefined &&
    isPropertyAssignment(property) &&
    isStringLiteral(property.initializer) &&
    property.initializer.text === "keyed"
  );
}

/** The span a removed property takes, with the comma and spaces after it. */
function removalOf(scan: Scan, object: ObjectLiteralExpression, property: Node): Edit {
  const { text } = scan;
  let end = property.end;

  while (end < object.end && /\s/.test(text[end]!)) end++;
  if (text[end] === ",") end++;
  while (end < object.end && /[ \t]/.test(text[end]!)) end++;
  return { start: property.pos, end, text: text[property.pos] === " " ? " " : "" };
}

/** The Core export a call's callee names, or undefined when it is not a plain Core import. */
function calleeOf(scan: Scan, call: CallExpression): string | undefined {
  return isIdentifier(call.expression) ? scan.names.get(call.expression.text) : undefined;
}

/** The object literal a `data` or `resource` call configures, if the call is one of them. */
function keyedOptions(
  scan: Scan,
  call: CallExpression,
): { callee: string; options: ObjectLiteralExpression } | undefined {
  const callee = calleeOf(scan, call);
  const [options] = call.arguments;
  if (
    (callee !== "data" && callee !== "resource") ||
    !options ||
    !isObjectLiteralExpression(options)
  ) {
    return undefined;
  }
  return { callee, options };
}

/** `data({ mode: "keyed" })` -> `keyedData({ ... })`, and the same for a keyed resource. */
function keyedCall(scan: Scan, call: CallExpression): void {
  const found = keyedOptions(scan, call);
  if (!found) return;
  const { callee, options } = found;
  const mode = propertyOf(options, "mode");
  const keyedMode = isKeyedMode(mode);
  if (!keyedMode && !(callee === "resource" && propertyOf(options, "config") !== undefined)) return;

  const next = callee === "data" ? "keyedData" : "keyedResource";
  scan.needed.add(next);
  scan.edits.push({ start: call.expression.getStart(), end: call.expression.end, text: next });
  if (keyedMode) scan.edits.push(removalOf(scan, options, mode));
}

/** `observe: { ... }` -> `observe: withTrace({ ... })`. */
function observeOption(scan: Scan, node: PropertyAssignment): void {
  if (!isIdentifier(node.name) || node.name.text !== "observe") return;
  if (!isObjectLiteralExpression(node.initializer)) return;
  scan.needed.add("withTrace");
  const start = node.initializer.getStart();

  scan.edits.push({ start, end: start, text: "withTrace(" });
  scan.edits.push({ start: node.initializer.end, end: node.initializer.end, text: ")" });
}

/** A remoteData `serve: true` -> `serve: withRemoteDataServer()`. */
function serveOption(scan: Scan, node: PropertyAssignment): void {
  if (!isIdentifier(node.name) || node.name.text !== "serve") return;
  if (node.initializer.kind !== SyntaxKind.TrueKeyword) return;
  scan.needed.add("withRemoteDataServer");
  scan.edits.push({
    start: node.initializer.getStart(),
    end: node.initializer.end,
    text: "withRemoteDataServer()",
  });
}

/** An inline `scope.run({ depends, run })` has no rewrite: the writer declares an operation. */
function inlineRun(scan: Scan, call: CallExpression): void {
  const callee = call.expression;
  if (!isPropertyAccessExpression(callee)) return;
  if (callee.name.text !== "run" && callee.name.text !== "settle") return;
  const [first] = call.arguments;

  if (!first || !isObjectLiteralExpression(first) || !propertyOf(first, "run")) return;
  scan.byHand.push(scan.source.getLineAndCharacterOfPosition(call.getStart()).line + 1);
}

function visit(scan: Scan, node: Node): void {
  if (isCallExpression(node)) {
    keyedCall(scan, node);
    inlineRun(scan, node);
  }
  if (isPropertyAssignment(node)) {
    observeOption(scan, node);
    serveOption(scan, node);
  }
  node.forEachChild((child) => visit(scan, child));
}

/** Whether a statement is a value import from the main core entry. */
function isMainImport(statement: Node): boolean {
  return (
    isImportDeclaration(statement) &&
    isStringLiteral(statement.moduleSpecifier) &&
    statement.moduleSpecifier.text === "@tinkered/core" &&
    statement.importClause?.phaseModifier !== SyntaxKind.TypeKeyword
  );
}

/** The first value import of named exports from the main core entry. */
function coreImportOf(source: SourceFile) {
  for (const statement of source.statements.filter(isMainImport)) {
    const bindings = coreBindingsOf(statement);
    if (bindings && bindings.elements.length > 0) return bindings;
  }
  return undefined;
}

/** Adds the names the rewrite needs to the file's first named `@tinkered/core` import. */
function importEdit(scan: Scan): Edit | undefined {
  const missing = [...scan.needed].filter((name) => ![...scan.names.values()].includes(name));
  if (missing.length === 0) return undefined;
  const bindings = coreImportOf(scan.source);

  if (!bindings) {
    return { start: 0, end: 0, text: `import { ${missing.join(", ")} } from "@tinkered/core";\n` };
  }
  const last = bindings.elements[bindings.elements.length - 1]!;
  return { start: last.end, end: last.end, text: missing.map((name) => `, ${name}`).join("") };
}

function apply(text: string, edits: Edit[]): string {
  const ordered = [...edits].sort((a, b) => b.start - a.start || b.end - a.end);
  let out = text;
  for (const edit of ordered) out = out.slice(0, edit.start) + edit.text + out.slice(edit.end);
  return out;
}

/**
 * Rewrites one parsed file for the 0.63.0 size-split API changes:
 * 1. `observe: { ... }` -> `observe: withTrace({ ... })`
 * 2. `data({ ..., mode: "keyed", ... })` -> `keyedData({ ... })`, type arguments kept
 * 3. `resource({ ..., mode: "keyed", ... })` or `resource({ config })` -> `keyedResource({ ... })`
 * 4. `serve: true` -> `serve: withRemoteDataServer()`
 * 5. Inline `scope.run({ depends, run })` -> flagged in `byHand`.
 * `capsules: [...]` stays as it is.
 */
export function rewriteSizeSplit(source: SourceFile): {
  text: string;
  changed: boolean;
  byHand: number[];
} {
  const text = source.text;
  const byHand: number[] = [];
  const names = coreNames(source);
  if (names.size === 0) return { text, changed: false, byHand };

  const scan: Scan = { source, text, names, edits: [], needed: new Set(), byHand };
  visit(scan, source);
  const added = importEdit(scan);
  if (added) scan.edits.push(added);

  const out = apply(text, scan.edits);
  return { text: out, changed: out !== text, byHand };
}

/** Parses `text` on its own, for tests of {@link rewriteSizeSplit}. */
export function rewriteSizeSplitText(text: string): ReturnType<typeof rewriteSizeSplit> {
  const api = new API({ cwd: process.cwd() });
  try {
    return rewriteSizeSplit(api.createSourceFile("file.tsx", text).sourceFile);
  } finally {
    api.close();
  }
}

/** Whether a held file is the app's own TypeScript, outside `node_modules`. */
function ownCode(root: string, name: string): string | undefined {
  const path = relative(root, name).replaceAll("\\", "/");
  if (path.startsWith("../") || path.includes("node_modules/") || !codeFile.test(path)) {
    return undefined;
  }
  return path;
}

/**
 * The `0.63.0 size-split` codemod: migrates `observe: {...}` to `withTrace({...})`,
 * `data/resource({ mode: "keyed" })` to `keyedData`/`keyedResource`, and a remoteData
 * `serve: true` to `serve: withRemoteDataServer()`. `capsules: [...]` stays as it is.
 */
export function sizeSplit(app: Typed.App): Codemod.Result {
  const { root, project, held } = app;
  const texts = new Map<string, string>();
  const byHand: Codemod.ByHand[] = [];

  if (!project) return { texts, byHand };
  for (const name of held) {
    const path = ownCode(root, name);
    const source = project.program.getSourceFile(name);
    if (path === undefined || !source || source.isDeclarationFile) continue;

    const res = rewriteSizeSplit(source);
    if (res.changed) texts.set(path, res.text);
    for (const line of res.byHand) byHand.push({ path, line });
  }
  return { texts, byHand };
}
