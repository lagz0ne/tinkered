import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterAll, beforeAll } from "vitest";

import { main } from "@/index";

/** This package's folder: an app takes its base `tsconfig.json` from it. */
const at = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url));

const folders: string[] = [];

const configs = {
  "package.json": JSON.stringify({ name: "app", private: true, type: "module" }),
  "tinker.json": "{}",
  "tsconfig.json": JSON.stringify({
    extends: at("base/tsconfig.json"),
    compilerOptions: { target: "esnext", module: "esnext", moduleResolution: "bundler" },
    include: ["src"],
  }),
};

/** An app with these files in `src`. Its own `node_modules` takes what a run keeps. */
export function appOf(files: Record<string, readonly string[]>) {
  const folder = mkdtempSync(join(tmpdir(), "tinker-near-"));
  folders.push(folder);

  mkdirSync(join(folder, "src"));
  mkdirSync(join(folder, "node_modules"));
  for (const [path, text] of Object.entries(configs)) writeFileSync(join(folder, path), text);
  for (const [name, lines] of Object.entries(files)) {
    writeFileSync(join(folder, "src", name), lines.join("\n"));
  }
  return folder;
}

/** Removes the apps that a test file made. */
export function removeApps() {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
}

/** The near lines of an app. */
export const linesOf = (folder: string) =>
  main(["graph", folder], "/")
    .out.split("\n")
    .filter((line) => line.startsWith("near "));

/**
 * The near lines of each case of a test file, with no path before a name. The cases are the
 * files of one app, and the graph runs once, before the tests: a run for each case takes a
 * second, and a mutation run pays it for each mutant. A case is other code than each other case,
 * so no pair has a function of two cases.
 */
export function casesOf(cases: readonly (readonly [string, readonly string[], ...string[]])[]) {
  const names = cases.map((_, index) => `case${index}.tsx`);
  const files = Object.fromEntries(cases.map(([, lines], index) => [names[index], lines]));
  let found: string[] = [];

  beforeAll(() => {
    found = linesOf(appOf(files));
  }, 120_000);
  afterAll(removeApps);

  return (title: string) => {
    const path = `src/${names[cases.findIndex(([name]) => name === title)]}#`;
    return found
      .filter((line) => line.startsWith(`near ${path}`))
      .map((line) => line.replaceAll(path, "").slice(5));
  };
}

/**
 * A function that keeps the numbers of a list that pass `test`, each times `by` and plus `by`.
 * Each case has its own `by`: its functions differ from those of each other case in two marks,
 * so they are no look-alikes.
 */
export const kept = (
  name: string,
  test: string,
  by: number,
  inputs = "list: number[], limit: number",
) =>
  `export const ${name} = (${inputs}) => list.filter((n) => ${test}).map((n) => n * ${by} + ${by});`;

/** Two look-alike functions: `<` in one is `<=` in the other. */
export const pair = (by: number, inputs?: string, test = "n < limit", head = "") => [
  head,
  kept("under", test, by, inputs),
  kept("upTo", test.replace("<", "<="), by, inputs),
];

/** A function of this many inputs, each a text or an object: a run of the model for each way. */
export const kinds = (name: string, count: number, test: string) => {
  const names = ["a", "b", "c", "d"].slice(0, count);
  const inputs = names.map((input) => `${input}: string | { to: string }`).join(", ");
  return `export const ${name} = (${inputs}) => ([${names.join(", ")}].filter((one) => typeof one === typeof "").length ${test} 2 ? [1, 2, 3] : [4]);`;
};

/** The inputs of `kept`, and one more with these fields. */
export const wide = (fields: string) => `list: number[], limit: number, wide: { ${fields} }`;
