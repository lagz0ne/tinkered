import { SyntaxKind } from "typescript-api/ast";
import type {
  Node,
  ObjectLiteralElementLike,
  ObjectLiteralExpression,
  SourceFile,
} from "typescript-api/ast";
import {
  isCallExpression,
  isObjectLiteralExpression,
  isPropertyAssignment,
} from "typescript-api/ast/is";

import type { Exits } from "@/exits";
import type { Graph } from "@/graph";
import type { Typed } from "@/typed";

import { listed, sorted, unseen } from "./file";
import { entriesOf, factories, madeRows, writtenAt } from "./made-rows";
import { unitOf } from "./unit-of";
import { coreName, exportCall, labelIn, unitIn } from "./units";

/** Each `capsule(…)` call of a file, with a label written as a string and its options. */
export function capsulesIn(source: SourceFile) {
  const found: { label: string; options: ObjectLiteralExpression }[] = [];
  const visit = (node: Node) => {
    if (isCallExpression(node) && coreName(node) === "capsule") {
      const [options] = node.arguments;
      const label = labelIn(options);
      if (label && options && isObjectLiteralExpression(options)) found.push({ label, options });
    }
    node.forEachChild(visit);
  };
  visit(source);
  return found;
}

/** The keys of a capsule's `exports`, `govern`, `config` or `hooks`: none when it has none. */
function recordOf(options: ObjectLiteralExpression, name: string) {
  const property = writtenAt(options, name);
  if (property === unseen) return [{ key: unseen }];
  if (!property) return [];
  return entriesOf(isPropertyAssignment(property) ? property.initializer : undefined);
}

const keysOf = (options: ObjectLiteralExpression, name: string) =>
  sorted(new Set(recordOf(options, name).map(({ key }) => key)));

/**
 * What a capsule's hooks see (ADR 0187): `*` for `governance: true`, else the keys of `govern`.
 * Only the literal counts, as in Core: any other value is `?`.
 */
function governsOf(options: ObjectLiteralExpression) {
  const governance = writtenAt(options, "governance");
  if (governance === unseen) return [unseen];
  if (!governance) return keysOf(options, "govern");

  const all = isPropertyAssignment(governance) ? governance.initializer.kind : undefined;
  if (all === SyntaxKind.TrueKeyword) return ["*"];
  return all === SyntaxKind.FalseKeyword ? keysOf(options, "govern") : [unseen];
}

/**
 * The label of the unit a capsule exports under `key`: an op, a cell, a tag or a resource made
 * by a Core call, or a capsule's export. A capsule an rpc or remoteData call makes is named as its
 * line is: `mail.api`.
 */
function exportedLabel(
  checker: Typed.Checker,
  name: string,
  key: string,
  property: ObjectLiteralElementLike,
) {
  const call = exportCall(checker, property);
  const made = call && coreName(call);
  if (made && factories.includes(made)) return `${name}.${key}`;
  return (call ? unitIn(call) : memberUnit(checker, property))?.label;
}

/** The unit an export written as a member names: `lib.tally`, another capsule's export. */
function memberUnit(checker: Typed.Checker, property: ObjectLiteralElementLike) {
  return isPropertyAssignment(property) ? unitOf(checker, property.initializer) : undefined;
}

/**
 * One item of `exports{}`: `key=label`. A value whose type has a label, a unit the graph cannot
 * name, is `key=?`. Any other value (a component, a plain value) has no unit: the key stands
 * alone.
 */
function exportItem(
  checker: Typed.Checker,
  name: string,
  key: string,
  property: ObjectLiteralElementLike,
) {
  const label = exportedLabel(checker, name, key, property);
  if (label) return `${key}=${label}`;
  return checker.getTypeAtLocation(property).getProperty("label") ? `${key}=${unseen}` : key;
}

/**
 * The capsule lines of one file (ADR 0187): a line for each capsule with a label written as a
 * string, then one for each capsule an rpc or remoteData call it exports makes. A line says what
 * the code writes: `exports{key=unit label}`, `governs{…}`, `config{…}` and `hooks{…}`.
 */
export function capsuleRowsIn(checker: Typed.Checker, { path, source }: Exits.File): Graph.Row[] {
  const lineOf = (node: Node) => source.getLineAndCharacterOfPosition(node.getStart()).line + 1;
  return capsulesIn(source).flatMap(({ label, options }) => {
    const exports = recordOf(options, "exports");
    const items = exports.map(({ key, property }) =>
      property ? exportItem(checker, label, key, property) : key,
    );
    const parts = [
      listed("exports", sorted(new Set(items))),
      listed("governs", governsOf(options)),
      listed("config", keysOf(options, "config")),
      listed("hooks", keysOf(options, "hooks")),
    ];
    const made = exports.flatMap(({ key, property }) =>
      property
        ? madeRows(checker, `${label}.${key}`, property).map((row) => ({
            path,
            line: lineOf(property),
            label: `capsule ${row.label}`,
            parts: row.parts,
          }))
        : [],
    );
    return [{ path, line: lineOf(options), label: `capsule ${label}`, parts }, ...made];
  });
}
