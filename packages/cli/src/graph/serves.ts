import { SyntaxKind } from "typescript-api/ast";
import type {
  CallExpression,
  Expression,
  Identifier,
  ObjectLiteralElementLike,
  ObjectLiteralExpression,
} from "typescript-api/ast";
import {
  isArrayLiteralExpression,
  isCallExpression,
  isIdentifier,
  isNumericLiteral,
  isObjectLiteralExpression,
  isPropertyAccessExpression,
  isPropertyAssignment,
  isShorthandPropertyAssignment,
  isVariableDeclaration,
  isVariableStatement,
} from "typescript-api/ast/is";
import type { Symbol as TsSymbol } from "typescript-api/sync";

import type { Exits } from "@/exits";
import type { Graph } from "@/graph";
import { callsIn, codeIn } from "@/typed";
import type { Typed } from "@/typed";

import { listed, sorted, unseen } from "./file";
import { entriesOf, writtenAt } from "./made-rows";
import { unitOf } from "./unit-of";
import { keyText, unitIn } from "./units";
import type { Unit } from "./units";
import { depUnit } from "./uses";

/** The hook lists of an rpc capsule's config, in the order one call runs them (rpc-lifecycle.ts). */
const hookLists = ["onStart", "onSuccess", "onError", "onFinish"] as const;

/** What runs around one address: each list in the order it runs, and `retry` as it is written. */
type Around = Record<(typeof hookLists)[number], string[]> & { retry: string[] };

/** The value the options hold under `key`: `?` for one the graph cannot see, or none. */
function valueAt(options: ObjectLiteralExpression, key: string) {
  const property = writtenAt(options, key);
  if (property === undefined || property === unseen) return property;
  return isPropertyAssignment(property) ? property.initializer : unseen;
}

/** Whether a word names a key or a member, as `list` in `{ list: 1 }` or `user.list`: no variable. */
const isKey = (word: Identifier) =>
  (isPropertyAssignment(word.parent) || isPropertyAccessExpression(word.parent)) &&
  word.parent.name === word;

/** Whether a word gives a variable to a hook list: `onStart: guards`, or `{ onStart }`. */
const isHook = ({ parent }: Identifier) =>
  (isPropertyAssignment(parent) || isShorthandPropertyAssignment(parent)) &&
  hookLists.some((key) => key === keyText(parent.name));

/**
 * What a variable of the same file holds, when the file only gives it to hook lists. One that is
 * exported, given to a call or changed (`guards.push(…)`) may hold another item by then.
 */
function heldBy(name: Identifier): Expression | undefined {
  const words = codeIn(name.getSourceFile()).filter(isIdentifier);
  const others = words.filter((word) => word.text === name.text && !isKey(word) && !isHook(word));
  const [made, ...rest] = others;
  if (!made || rest.length > 0 || !isVariableDeclaration(made.parent)) return undefined;

  const { parent } = made.parent;
  return isVariableStatement(parent.parent) && parent.parent.modifiers
    ? undefined
    : made.parent.initializer;
}

/** The list the options hold under `key`: written in place, or in a variable of the same file. */
function listIn(options: ObjectLiteralExpression, key: string) {
  const property = writtenAt(options, key);
  if (property === undefined || property === unseen) return property;

  const value = isPropertyAssignment(property) ? property.initializer : property.name;
  return value && isIdentifier(value) ? (heldBy(value) ?? unseen) : (value ?? unseen);
}

/** The operations of a hook list, in the order they run: never sorted, since the order is a fact. */
function listAt(checker: Typed.Checker, options: ObjectLiteralExpression, key: string) {
  const list = listIn(options, key);
  if (list === undefined) return [];
  if (list === unseen || !isArrayLiteralExpression(list)) return [unseen];

  return list.elements.map((item) => opLabel(unitOf(checker, item)));
}

/** The operation a value names, or `?`. */
const opLabel = (unit: Unit | undefined) => (unit?.made === "operation" ? unit.label : unseen);

/** `retry: { failed: 2 }` gives `failed=2`; a count that is not a number in the code is `?`. */
function retryAt(options: ObjectLiteralExpression) {
  const retry = valueAt(options, "retry");
  if (retry === undefined) return undefined;
  if (retry === unseen) return [unseen];

  return sorted(
    entriesOf(retry).map(({ key, property }) => {
      if (!property) return unseen;
      const count = isPropertyAssignment(property) ? property.initializer : undefined;
      return `${key}=${count && isNumericLiteral(count) ? count.text : unseen}`;
    }),
  );
}

function aroundOf(checker: Typed.Checker, options: ObjectLiteralExpression): Around {
  const list = (key: string) => listAt(checker, options, key);
  return {
    onStart: list("onStart"),
    onSuccess: list("onSuccess"),
    onError: list("onError"),
    onFinish: list("onFinish"),
    retry: retryAt(options) ?? [],
  };
}

const none: Around = { onStart: [], onSuccess: [], onError: [], onFinish: [], retry: [] };

const hidden: Around = {
  onStart: [unseen],
  onSuccess: [unseen],
  onError: [unseen],
  onFinish: [unseen],
  retry: [unseen],
};

/** What an entry takes from its capsule: all of it, nothing with `inherit: false`, or `?`. */
function inheritedBy(entry: ObjectLiteralExpression, capsule: Around) {
  const inherit = valueAt(entry, "inherit");
  if (inherit === undefined) return capsule;
  if (inherit === unseen) return hidden;
  if (inherit.kind === SyntaxKind.FalseKeyword) return none;
  return inherit.kind === SyntaxKind.TrueKeyword ? capsule : hidden;
}

/** An entry's hooks run after its capsule's; its `retry` stands in for the capsule's. */
function aroundEntry(checker: Typed.Checker, entry: ObjectLiteralExpression, capsule: Around) {
  const own = aroundOf(checker, entry);
  const inherited = inheritedBy(entry, capsule);
  return {
    onStart: [...inherited.onStart, ...own.onStart],
    onSuccess: [...inherited.onSuccess, ...own.onSuccess],
    onError: [...inherited.onError, ...own.onError],
    onFinish: [...inherited.onFinish, ...own.onFinish],
    retry: retryAt(entry) ?? inherited.retry,
  };
}

/** The operation a property holds: one it names, or an `operation(…)` call written in place. */
function opAt(checker: Typed.Checker, property: ObjectLiteralElementLike | undefined) {
  const value = property && isPropertyAssignment(property) ? property.initializer : undefined;
  const made = value && isCallExpression(value) ? unitIn(value) : undefined;
  return opLabel(made ?? depUnit(checker, property));
}

/** What one address runs: a plain operation, or `{ run, ...hooks }` written in place. */
function entryOf(
  checker: Typed.Checker,
  property: ObjectLiteralElementLike | undefined,
  capsule: Around,
) {
  const value = property && isPropertyAssignment(property) ? property.initializer : undefined;
  if (value && isObjectLiteralExpression(value)) {
    const run = writtenAt(value, "run");
    const op = run === unseen ? unseen : opAt(checker, run);
    return { op, around: aroundEntry(checker, value, capsule) };
  }

  const op = opAt(checker, property);
  return { op, around: op === unseen ? hidden : capsule };
}

/**
 * The property an address is written as: through a `const`, an import or a spread. A spread in an
 * `as const` object copies each symbol with its declarations, and no `valueDeclaration`.
 */
function writtenFor(checker: Typed.Checker, address: TsSymbol) {
  const [first] = address.declarations;
  const declaration = checker.nodeOf(address.valueDeclaration ?? first);
  const written =
    declaration &&
    (isPropertyAssignment(declaration) || isShorthandPropertyAssignment(declaration));
  return written ? declaration : undefined;
}

/** What only the handle `rpc` makes has, beside its label (rpc.ts). */
const rpcKeys = ["addresses", "contracts", "uploads"];

/** The options of a call that installs an rpc capsule on the side that runs its addresses. */
function servedBy(checker: Typed.Checker, call: CallExpression) {
  const [options] = call.arguments;
  if (!options || !isObjectLiteralExpression(options)) return undefined;
  const implement = valueAt(options, "implement");
  if (implement === undefined || implement === unseen) return undefined;

  const callee = checker.getTypeAtLocation(call.expression);
  return rpcKeys.every((key) => callee.getProperty(key)) ? { options, implement } : undefined;
}

/**
 * The serve lines of one file: a line for each address an rpc capsule runs here, where the call
 * `issues.api({ implement })` is. `runs{}` is the app's operation, then the hooks around it in
 * the order they run, the capsule's before the entry's, then `retry{}`. A value the graph cannot
 * read is `?`.
 */
export function serveRowsIn(checker: Typed.Checker, { path, source }: Exits.File): Graph.Row[] {
  return callsIn(source).flatMap((node) => {
    const served = servedBy(checker, node);
    if (!served) return [];

    const line = source.getLineAndCharacterOfPosition(node.getStart()).line + 1;
    const capsule = aroundOf(checker, served.options);
    return checker
      .getTypeAtLocation(served.implement)
      .getProperties()
      .map((address) => {
        const { op, around } = entryOf(checker, writtenFor(checker, address), capsule);
        const parts = [
          listed("runs", [op]),
          ...Object.entries(around).map(([name, items]) => listed(name, items)),
        ];
        return { path, line, label: `serve ${path}#${address.name}`, parts };
      });
  });
}
