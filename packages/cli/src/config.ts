import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";

import type { Check } from "./check";
import { raise } from "./errors";
import { isRecord } from "./record";

/** A lint rule's setting, in the shape the app's lint config takes. */
type Setting = "error" | ["error", Readonly<Record<string, boolean | string>>];

/**
 * Tinker's gates (ADR 0156 decisions 5 and 6), for the app's lint `overrides`. The app places
 * them on the files they guard, such as `src/**`.
 *
 * - The kind gate: a `switch` on a call's answer has a case for each kind, and no `default`.
 *   A `default` does not stand in for a kind, so a new kind still fails.
 * - The cast gate: no `as` but `as const`, no `!`, no `any`.
 */
export const gates: Readonly<Record<string, Setting>> = {
  "typescript/switch-exhaustiveness-check": [
    "error",
    { considerDefaultExhaustiveForUnions: false, allowDefaultCaseForExhaustiveSwitch: false },
  ],
  "typescript/consistent-type-assertions": ["error", { assertionStyle: "never" }],
  "typescript/no-non-null-assertion": "error",
  "typescript/no-explicit-any": "error",
};

export const configName = "tinker.json";

/** The name before ADR 0156: a file by this name alone stops the run with the new name. */
const oldName = "tinker-analyze.json";

function isReasons(value: unknown) {
  return isRecord(value) && Object.values(value).every((reason) => typeof reason === "string");
}

function isEntries(value: unknown) {
  return isRecord(value) && Object.values(value).every(isReasons);
}

function isGlobs(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((glob) => typeof glob === "string");
}

/** A `*` part stands for whole label parts: `issues*` is no pattern. */
function isPattern(value: unknown) {
  return (
    typeof value === "string" &&
    value.split(".").every((part) => part === "*" || (part !== "" && !part.includes("*")))
  );
}

/** A rule selects by `writes` or by `uses`: one of the two, never both. */
function isRule(value: unknown) {
  if (!isRecord(value) || typeof value.calls !== "string") return false;
  const { writes, uses } = value;
  if ((writes === undefined) === (uses === undefined)) return false;
  return isPattern(writes ?? uses) && (value.except === undefined || isReasons(value.except));
}

/** A command's name, as `node_modules/.bin` holds it: no path, no flag, no shell line. */
function isCommands(value: unknown) {
  return (
    Array.isArray(value) &&
    value.every((name) => typeof name === "string" && /^[\w.-]+$/.test(name))
  );
}

/** A limit in whole or tenth KB, as size-limit writes one: `"170 KB"`, `"12.5 KB"`. */
const limitText = /^\d+(?:\.\d)? KB$/;

/** An entry is a page (`.html`) or a cmd (`.ts`, `.tsx`), each with its limit and reason. */
function isBudgets(value: unknown) {
  return (
    isRecord(value) &&
    Object.entries(value).every(
      ([entry, budget]) =>
        /\.(?:html|tsx?)$/.test(entry) &&
        isRecord(budget) &&
        typeof budget.limit === "string" &&
        limitText.test(budget.limit) &&
        typeof budget.reason === "string",
    )
  );
}

/** A limit is `{ max }`, a whole number; a name the check does not know is a typo, not a limit. */
function isLimits(value: unknown) {
  return (
    isRecord(value) &&
    Object.entries(value).every(
      ([name, limit]) =>
        ["complexity", "copies", "repeats"].includes(name) &&
        isRecord(limit) &&
        Object.keys(limit).join() === "max" &&
        Number.isInteger(limit.max) &&
        Number(limit.max) >= 0,
    )
  );
}

/** Each part of the config: where it is, the test it passes, and what to say when it fails. */
const parts: readonly [keys: readonly string[], ok: (value: unknown) => boolean, why: string][] = [
  [[], isRecord, "the file is not an object"],
  [["plain"], isRecord, "`plain` and `page` are objects"],
  [["page"], isRecord, "`plain` and `page` are objects"],
  [["plain", "entries"], isEntries, "`plain.entries` maps a file to its names and reasons"],
  [["page", "files"], isGlobs, "`page.files` is a list of globs"],
  [["page", "skip"], isReasons, "`page.skip` maps a glob to a reason"],
  [["gaps"], (value) => typeof value === "string", "`gaps` is the path of the gaps doc"],
  [["tests"], (value) => typeof value === "string", "`tests` is the command that runs the tests"],
  [["graph"], isRecord, "`graph` is an object"],
  [
    ["graph", "rules"],
    (value) => Array.isArray(value) && value.every(isRule),
    "`graph.rules` is a list of { writes or uses, calls, except }; a `*` is a whole part",
  ],
  [["graph", "pure"], isReasons, "`graph.pure` maps a package to a reason"],
  [["build"], isRecord, "`build` is an object"],
  [
    ["build", "server"],
    (value) => isGlobs(value) && value.length > 0,
    "`build.server` lists the server's entry, then its workers",
  ],
  [["build", "page"], (value) => typeof value === "string", "`build.page` is the page's `.html`"],
  [
    ["build", "plugins"],
    () => false,
    "`build.plugins` is gone with `tinker build` in 0.63.0: give each plugin to `Bun.build` in your own build script, and take the key out",
  ],
  [
    ["build", "aot"],
    () => false,
    "`build.aot` is gone with `tinker build` in 0.63.0: give `compile: { aot: true }` to `Bun.build` in your own build script, and take the key out",
  ],
  [["entries"], isGlobs, "`entries` lists the files that start the app, as globs"],
  [["stages"], isCommands, "`stages` is a list of command names, such as `easel-world`"],
  [
    ["types"],
    (value) => value === "bun" || value === "tsc" || value === "tsrs",
    '`types` is "bun", "tsc" or "tsrs"',
  ],
  [
    ["runExternalCode"],
    (value) => typeof value === "boolean",
    "`runExternalCode` is true or false",
  ],
  [
    ["budgets"],
    isBudgets,
    '`budgets` maps a `.html` or `.ts` entry to { limit: "<n> KB", reason }',
  ],
  [
    ["limits"],
    isLimits,
    "`limits` holds `complexity`, `copies` and `repeats`, each { max: <a whole number> }",
  ],
];

function parse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return raise("BadConfig", { path: configName, reason: "the file is not JSON" });
  }
}

/** The config's one door: the file's JSON becomes a `Check.Config`, or the run stops. */
function readConfig(root: string): Check.Config {
  const config = parse(readFileSync(join(root, configName), "utf8"));

  for (const [keys, ok, reason] of parts) {
    const value = keys.reduce((at, key) => (isRecord(at) ? at[key] : undefined), config);
    if (keys.length && value === undefined) continue;
    if (!ok(value)) raise("BadConfig", { path: configName, reason });
  }
  return config as Check.Config;
}

/** The app's `tinker.json`, read once at its door; an app with none has every key absent. */
export function configOf(root: string): Check.Config {
  if (globSync(configName, { cwd: root }).length) return readConfig(root);
  if (globSync(oldName, { cwd: root }).length) {
    raise("BadConfig", { path: oldName, reason: `rename this file to ${configName}` });
  }
  return {};
}
