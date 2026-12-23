import { relative } from "node:path";

import { NodeFlags, SyntaxKind } from "typescript-api/ast";
import type {
  CallExpression,
  ImportDeclaration,
  Node,
  PropertyAccessExpression,
  SourceFile,
  Statement,
} from "typescript-api/ast";
import {
  isBindingElement,
  isCallExpression,
  isIdentifier,
  isImportDeclaration,
  isNamedImports,
  isObjectBindingPattern,
  isPropertyAccessExpression,
  isStringLiteral,
} from "typescript-api/ast/is";
import type { Type } from "typescript-api/sync";

import type { Codemod } from "./codemods";
import { isCoreSymbol } from "./core-code";
import { checkerOf, Trace } from "./typed";
import type { Typed } from "./typed";

/** One change to a file's text: the span it replaces, and the new text. */
type Edit = { start: number; end: number; text: string };

/** The members 0.37.0 removes (ADR 0187), each by the event kind that has it. */
const removed: Readonly<Record<string, string>> = { op: "run", cell: "write", is: "run" };

/** The name Core gives the function that replaces `is`. */
const replacement = "isEventFor";

/** The files the codemod reads: the app's own TypeScript in its program, no declaration file. */
const codeFile = /\.(?:ts|tsx|mts|cts)$/;

/**
 * Whether a value's type is Core's run or write event of this `kind`: its `target` is Core's,
 * and its `kind` is that literal. It reads `target`, not the removed member, so it holds on
 * the Core before 0.37.0 and after.
 */
function isEvent(checker: Typed.Checker, type: Type, kind: string) {
  if (!isCoreSymbol(type.getProperty("target"))) return false;
  const tag = type.getProperty("kind");
  const value = tag && checker.getTypeOfSymbol(tag);
  return value?.isStringLiteralType() === true && value.value === kind;
}

/** The event kind a removed member's name belongs to, or none for any other name. */
const kindOf = (name: string | undefined) =>
  name !== undefined && Object.hasOwn(removed, name) ? removed[name] : undefined;

/** The removed member a property access reads on an event, or none. */
function removedMember(checker: Typed.Checker, access: PropertyAccessExpression) {
  const name = access.name.text;
  const kind = kindOf(name);
  if (!kind) return undefined;
  const type = checker.getNonNullableType(checker.getTypeAtLocation(access.expression));
  return isEvent(checker, type, kind) ? name : undefined;
}

/** The removed member a destructure takes from an event: `op` in `const { op } = event`. */
function destructured(checker: Typed.Checker, node: Node) {
  if (!isBindingElement(node) || !isObjectBindingPattern(node.parent)) return false;
  const key = node.propertyName ?? node.name;
  const kind = kindOf(key && isIdentifier(key) ? key.text : undefined);
  return kind !== undefined && isEvent(checker, checker.getTypeAtLocation(node.parent), kind);
}

/** `x.is(y)` → `isEventFor(x, y)`: the callee becomes the function, `x` the first argument. */
function callEdits({ call, access }: Asked, name: string): Edit[] {
  const open = call.arguments.pos;
  const event = access.expression.getText();
  const text = call.arguments.length ? `${event}, ` : event;
  return [
    { start: access.getStart(), end: access.end, text: name },
    { start: open, end: open, text },
  ];
}

/** A value import from Core: `import { … } from "@tinkered/core"`, but no `import type`. */
function isCoreValueImport(statement: Statement): statement is ImportDeclaration {
  return (
    isImportDeclaration(statement) &&
    isStringLiteral(statement.moduleSpecifier) &&
    statement.moduleSpecifier.text === "@tinkered/core" &&
    statement.importClause?.phaseModifier !== SyntaxKind.TypeKeyword
  );
}

/**
 * The lists of names the file's value imports from Core take, each with its last name. An
 * `import type` holds no value, so a name added there would be a type.
 */
function coreValueImports(source: SourceFile) {
  return source.statements.filter(isCoreValueImport).flatMap(({ importClause }) => {
    const names = importClause?.namedBindings;
    if (!names || !isNamedImports(names)) return [];

    const last = names.elements.at(-1);
    return last ? [{ elements: names.elements, last }] : [];
  });
}

/** An insert: an edit that replaces nothing. */
const at = (position: number, text: string): Edit => ({ start: position, end: position, text });

/** Add `isEventFor` to a list of names, before the first that sorts after it. */
function namedInsert({ elements, last }: ReturnType<typeof coreValueImports>[number]) {
  const after = elements.find((element) => element.name.text.localeCompare(replacement) > 0);
  return after ? at(after.getStart(), `${replacement}, `) : at(last.end, `, ${replacement}`);
}

/** Add one import line for `isEventFor`, after the file's last import. */
function lineInsert(source: SourceFile) {
  const line = `import { ${replacement} } from "@tinkered/core";`;
  const last = source.statements.filter(isImportDeclaration).at(-1);
  return last ? at(last.end, `\n${line}`) : at(0, `${line}\n`);
}

/** The name `isEventFor` has in the file, and the edit that imports it when it has none. */
function importOf(source: SourceFile): { name: string; edits: Edit[] } {
  const lists = coreValueImports(source);
  const own = lists
    .flatMap(({ elements }) => elements)
    .find(
      (element) =>
        !element.isTypeOnly && (element.propertyName ?? element.name).text === replacement,
    );
  if (own) return { name: own.name.text, edits: [] };

  const [first] = lists;
  return { name: replacement, edits: [first ? namedInsert(first) : lineInsert(source)] };
}

/** An `x.is(y)` call on an event, and its callee. */
type Asked = { call: CallExpression; access: PropertyAccessExpression };

/** What the walk of one file finds: the edits, the `is` calls, the places left to the writer. */
type Found = { edits: Edit[]; asked: Asked[]; byHand: Node[] };

/**
 * Note what one property access on an event needs. An event that may be undefined or null
 * (`x?.op`, `x?.is(y)`, or after any `?.`) is left to the writer: `isEventFor(x, y)` would
 * read it where `x?.is(y)` did not. So is an `is` that is not called, or called as
 * `x.is?.(y)`. An `is` that is called is kept as a call to rewrite, and given back, so the
 * walk reads only its arguments.
 */
function accessed(checker: Typed.Checker, access: PropertyAccessExpression, found: Found) {
  const member = removedMember(checker, access);
  if (!member) return undefined;
  if (access.flags & NodeFlags.OptionalChain) {
    found.byHand.push(access);
    return undefined;
  }
  if (member !== "is") {
    found.edits.push({ start: access.name.getStart(), end: access.end, text: "target" });
    return undefined;
  }

  const call = access.parent;
  if (isCallExpression(call) && call.expression === access && !call.questionDotToken) {
    found.asked.push({ call, access });
    return call;
  }
  found.byHand.push(access);
  return undefined;
}

/** The edits one file needs, and the lines of each place it leaves to the writer. */
function editsIn(checker: Typed.Checker, source: SourceFile) {
  const found: Found = { edits: [], asked: [], byHand: [] };
  const visit = (node: Node): void => {
    if (destructured(checker, node)) found.byHand.push(node);
    const call = isPropertyAccessExpression(node) ? accessed(checker, node, found) : undefined;
    if (call) return call.arguments.forEach(visit);
    node.forEachChild(visit);
  };
  visit(source);

  const lines = found.byHand.map(
    (node) => source.getLineAndCharacterOfPosition(node.getStart()).line + 1,
  );
  if (!found.asked.length) return { edits: found.edits, byHand: lines };
  const { name, edits: imported } = importOf(source);
  const called = found.asked.flatMap((asked) => callEdits(asked, name));
  return { edits: [...found.edits, ...called, ...imported], byHand: lines };
}

/** The text with each edit made, from the end, so no edit moves the span of another. */
function applied(text: string, edits: readonly Edit[]) {
  return [...edits]
    .sort((a, b) => b.start - a.start || b.end - a.end)
    .reduce((out, { start, end, text: put }) => out.slice(0, start) + put + out.slice(end), text);
}

/**
 * The `0.37.0 event-target` codemod (ADR 0187, 0192 decision 5): on a run or write event,
 * `x.op` and `x.cell` become `x.target`, and `x.is(y)` becomes `isEventFor(x, y)`, with
 * `isEventFor` imported from `@tinkered/core`. Only where the checker says `x` is Core's
 * event. A destructure of a removed member, and an event that may be undefined or null, are
 * left to the writer.
 */
export function eventTarget(app: Typed.App): Codemod.Result {
  const { root, project, held } = app;
  if (!project) return { texts: new Map(), byHand: [] };
  const files = [...held].flatMap((name) => {
    const path = relative(root, name).replaceAll("\\", "/");
    const outside = path.startsWith("../") || path.includes("node_modules/");
    const source =
      outside || !codeFile.test(path) ? undefined : project.program.getSourceFile(name);
    return source && !source.isDeclarationFile ? [{ path, source }] : [];
  });
  const checker = checkerOf(
    app,
    project,
    new Trace(root),
    files.map(({ source }) => source),
  );

  const texts = new Map<string, string>();
  const byHand: Codemod.ByHand[] = [];
  for (const { path, source } of files) {
    const found = editsIn(checker, source);
    if (found.edits.length) texts.set(path, applied(source.text, found.edits));
    byHand.push(...found.byHand.map((line) => ({ path, line })));
  }
  return { texts, byHand };
}
