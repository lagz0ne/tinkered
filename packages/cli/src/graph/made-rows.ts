import type {
  CallExpression,
  Expression,
  ObjectLiteralElementLike,
  ObjectLiteralExpression,
} from "typescript-api/ast";
import {
  isIdentifier,
  isObjectLiteralExpression,
  isPropertyAssignment,
  isSpreadAssignment,
} from "typescript-api/ast/is";

import { coreImports, labelOf } from "@/exits";
import { isStringLiteralLike, memberName } from "@/typed";
import type { Typed } from "@/typed";

import { listed, sorted, unseen } from "./file";
import { cellAt } from "./unit-of";
import { coreName, exportCall, keyText } from "./units";
import type { Unit } from "./units";

/**
 * Each key of a record written in place, with its property. A record not written in place, a
 * spread or a key the graph cannot read gives `?`: the graph never guesses a key.
 */
export function entriesOf(record: Expression | undefined) {
  if (!record || !isObjectLiteralExpression(record)) return [{ key: unseen }];
  return record.properties.map((property) => {
    const key = keyText(memberName(property));
    return key === undefined ? { key: unseen } : { key, property };
  });
}

/**
 * The property the options hold under `key`: the last one written, as in JS. A spread after it,
 * or any spread when no key is written, may write the key: that is `?`, never a guess.
 */
export function writtenAt(options: ObjectLiteralExpression, key: string) {
  for (const property of [...options.properties].reverse()) {
    if (isSpreadAssignment(property)) return unseen;
    if (keyText(memberName(property)) === key) return property;
  }
  return undefined;
}

/** The Core functions whose call makes a capsule: an export of one has lines of its own. */
export const factories = ["rpc", "remoteData"];

/** The config keys Core's `rpc` capsule takes (rpc.ts), in code-unit order. */
const rpcConfig = ["implement", "onError", "onFinish", "onStart", "onSuccess", "remote", "retry"];

/** The label of a capsule `rpc` makes: its `label` written as a string, else Core's `rpc`. */
function rpcLabel(call: CallExpression) {
  const [, options] = call.arguments;
  if (!options) return "rpc";
  if (!isObjectLiteralExpression(options)) return unseen;

  const label = writtenAt(options, "label");
  if (label === unseen) return unseen;
  return label ? (labelOf(options) ?? unseen) : "rpc";
}

/**
 * An rpc capsule's parts, as Core's `rpc` makes it: each contract key is an op, named as the
 * graph names a member (`sea.api/wave.press`); `answer` and `stream` are its own ops, and
 * `plainRuns` the cell of the addresses with nothing around their run. Its run
 * hook sees its own exports, so it governs nothing past them.
 */
function rpcParts(name: string, label: string, keys: string[]) {
  const members = keys.map((key) => (key === unseen ? key : `${key}=${name}/${key}`));
  const served = ["answer", "plainRuns", "stream"].map(
    (key) => `${key}=${label === unseen ? unseen : `${label}.${key}`}`,
  );
  return [
    listed("exports", sorted([...members, ...served])),
    listed("governs", []),
    listed("config", rpcConfig),
    listed("hooks", ["run", "start"]),
  ];
}

/** The text of a property written as `key: "text"`; undefined for any other form. */
function textOf(property: ObjectLiteralElementLike) {
  if (!isPropertyAssignment(property)) return undefined;
  return isStringLiteralLike(property.initializer) ? property.initializer.text : undefined;
}

/**
 * The mode of a cell remoteData takes, as its call writes it: `keyed`, `plain` (another mode
 * written as a string, or no mode and no spread), or `?` when the call does not say.
 */
/** Whether a cell call is keyedData(...), the keyed form since 0.63.0. */
function madeByKeyedData(call: CallExpression): boolean {
  if (!isIdentifier(call.expression) || coreName(call) !== "data") return false;
  const local = call.expression.text;
  const item = coreImports(call.expression.getSourceFile()).find(({ name }) => name.text === local);
  return item !== undefined && (item.propertyName ?? item.name).text === "keyedData";
}

function modeOf({ call }: Unit) {
  if (madeByKeyedData(call)) return "keyed";
  const [options] = call.arguments;
  if (!options) return "plain";

  const mode = isObjectLiteralExpression(options) ? writtenAt(options, "mode") : unseen;
  if (!mode) return "plain";
  const text = mode === unseen ? undefined : textOf(mode);
  if (text === undefined) return unseen;
  return text === "keyed" ? "keyed" : "plain";
}

/** The units of a remoteData capsule past its cells: Core's own, labelled `remoteData.<key>`. */
const boardUnits = ["drop", "faults", "invalidate", "states"];

/**
 * The two capsules a remoteData call makes (remote-data.ts): its cells, which govern the cells
 * it takes, and its wire, an rpc labelled `remoteData` with a stream key per cell (and an
 * `.ask` key per keyed cell). A cell the graph cannot read, or whose mode it cannot read, may be
 * keyed: its wire has `?`.
 */
function boardParts(checker: Typed.Checker, name: string, call: CallExpression) {
  const [given] = call.arguments;
  const cells = entriesOf(given).map(({ key, property }) => ({
    key,
    unit: cellAt(checker, property),
  }));

  const shown = new Set(
    cells.map(({ key, unit }) => (key === unseen ? key : `${key}=${unit?.label ?? unseen}`)),
  );
  for (const key of boardUnits) shown.add(`${key}=remoteData.${key}`);

  const wire = cells.flatMap(({ key, unit }) => {
    const mode = unit ? modeOf(unit) : unseen;
    if (mode === unseen) return [key, unseen];
    return mode === "keyed" ? [key, `${key}.ask`] : [key];
  });

  return {
    cells: [
      listed("exports", sorted(shown)),
      listed("governs", sorted(new Set(cells.map(({ key }) => key)))),
      listed("config", ["initial", "load", "read", "refetchInterval", "serve"]),
      listed("hooks", ["session", "start", "write"]),
    ],
    wire: rpcParts(`${name}.wire`, "remoteData", sorted(new Set(wire))),
  };
}

/**
 * The lines of the capsules an export's rpc or remoteData call makes, named by the export's path
 * (`sea.api`), as the graph names a contract member. A remoteData call makes two: its cells, and
 * its wire (`sea.board.wire`).
 */
export function madeRows(checker: Typed.Checker, name: string, property: ObjectLiteralElementLike) {
  const call = exportCall(checker, property);
  const made = call && coreName(call);
  if (!call || !made || !factories.includes(made)) return [];
  if (made === "rpc") {
    const [contracts] = call.arguments;
    const keys = entriesOf(contracts).map(({ key }) => key);
    return [{ label: name, parts: rpcParts(name, rpcLabel(call), sorted(new Set(keys))) }];
  }

  const { cells, wire } = boardParts(checker, name, call);
  return [
    { label: name, parts: cells },
    { label: `${name}.wire`, parts: wire },
  ];
}
