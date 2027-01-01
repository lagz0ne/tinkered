import { SyntaxKind } from "typescript-api/ast";
import type { CallExpression, Node } from "typescript-api/ast";
import { isCallExpression, isIdentifier } from "typescript-api/ast/is";

import type { Check } from "./check";
import { importPath, library, outsideImport, takenPath, wholePath } from "./lazy";
import { appFile, coreCall, graphOption, lineOf, memberOf, nameOf, property } from "./plain";
import type { File } from "./plain";
import { enclosingFn, walk } from "./tree";
import type { Fn } from "./tree";

/** The names that load a module while code runs, beside `import()` (ADR 0107 rule 8). */
const loaderNames = new Set(["require", "createRequire"]);

/** A lazy module that passes: the key of what it loads, its path as written, and where it is. */
type Lazy = { key: string; written: string; path: string; line: number };

function loads(node: Node): node is CallExpression {
  if (!isCallExpression(node)) return false;
  const callee = node.expression;
  return (
    callee.kind === SyntaxKind.ImportKeyword ||
    (isIdentifier(callee) && loaderNames.has(callee.text))
  );
}

/** The unit body a node is in: the nearest function around it that is a graph option. */
export function unitOf(file: File, node: Node) {
  for (let fn = enclosingFn(node); fn; fn = enclosingFn(fn)) {
    if (graphOption(file, fn)) return fn;
  }
}

/** A resource's `factory`: the options it sits in. */
export function factoryOptions(file: File, fn: Fn) {
  const options = memberOf(fn);
  if (!options || nameOf(fn) !== "factory") return undefined;
  const made = coreCall(file, options);
  return made === "resource" || made === "keyedResource" ? options : undefined;
}

/** A lazy module, when the factory has the one shape for its path: the path it loads. */
function lazyPath(fn: Fn) {
  const taken = takenPath(fn);
  if (taken !== undefined) return library(taken) ? taken : undefined;
  const whole = wholePath(fn);
  return whole !== undefined && !library(whole) ? whole : undefined;
}

const textOf = (file: File, node: Node) => node.getText(file.source).replace(/\s+/g, " ");

function finding(file: File, node: Node, what: string): Check.Finding {
  return { path: file.path, line: lineOf(file, node), rule: "tinker/module", what };
}

/**
 * What a factory that imports an outside module in another shape says: the one shape. When the
 * body is already that shape, the cause is the `depends` beside it, and the words say so.
 */
function shapeFinding(file: File, call: Node, depends: boolean) {
  const path = importPath(call);
  const right = `const { a } = await import("${path}"); return { a };`;
  const cause = depends ? "a lazy module has no `depends`" : "a lazy module takes names";
  return finding(file, call, `\`${textOf(file, call)}\`: ${cause}: \`${right}\``);
}

/**
 * What a resource's factory is: a lazy module, or a shape finding at its outside import, and
 * whether `depends` is all that keeps it from being a lazy module.
 */
type Factory = { kind: "lazy"; path: string } | { kind: "shape"; call: Node; depends: boolean };

function readFactory(file: File, unit: Fn): Factory | undefined {
  const options = factoryOptions(file, unit);
  if (!options) return undefined;

  const path = lazyPath(unit);
  const depends = property(options, "depends") !== undefined;
  if (path !== undefined && !depends) return { kind: "lazy", path };
  const call = outsideImport(unit);
  return call && { kind: "shape", call, depends: depends && path !== undefined };
}

function lazyAt(file: File, node: Node, path: string): Lazy {
  const key = library(path) ? path : appFile(file, path);
  return { key, written: path, path: file.path, line: lineOf(file, node) };
}

/**
 * The findings of one file, and each lazy module it has. A factory with a shape finding gives
 * no other finding: one mistake, one line.
 */
function findIn(file: File, lazies: Lazy[]) {
  const hits: Check.Finding[] = [];
  const judged = new Set<Fn>();

  walk(file.source, (node) => {
    const unit = loads(node) ? unitOf(file, node) : undefined;
    if (!unit || judged.has(unit)) return;

    const factory = readFactory(file, unit);
    if (!factory) {
      const what = `\`${textOf(file, node)}\` in a unit body: take the module from a lazy module in \`depends\``;
      hits.push(finding(file, node, what));
      return;
    }
    judged.add(unit);
    if (factory.kind === "shape") hits.push(shapeFinding(file, factory.call, factory.depends));
    else lazies.push(lazyAt(file, node, factory.path));
  });
  return hits;
}

/** Each lazy module after the first for its path, by file path, then line (ADR 0107 rule 9). */
function seconds(lazies: Lazy[]): Check.Finding[] {
  const first = new Map<string, Lazy>();
  const hits: Check.Finding[] = [];
  lazies.sort((a, b) => a.path.localeCompare(b.path) || a.line - b.line);

  for (const lazy of lazies) {
    const one = first.get(lazy.key);
    if (!one) {
      first.set(lazy.key, lazy);
      continue;
    }
    const what = `a second lazy module for "${lazy.written}": the first is at ${one.path}:${one.line}; depend on that one`;
    hits.push({ path: lazy.path, line: lazy.line, rule: "tinker/module", what });
  }
  return hits;
}

/**
 * `tinker/module` (ADR 0198): a unit body loads a module only through a lazy module. It reads
 * the files `tinker/plain` reads, by syntax only. A finding is one of:
 * - a resource whose factory imports an outside module in any shape but
 *   `const { a, b } = await import("<path>"); return { a, b };`, with no `depends`;
 * - `import()`, `require` or `createRequire` anywhere else in a unit body: an own module's
 *   lazy module is the whole factory, `() => import("./x")`, as ADR 0107 has it;
 * - a second lazy module for one path in the app. An own path is the file it names. The key
 *   is the path as written, so `./x.js` and `./x`, `./x/index` and `./x`, `node:fs` and
 *   `fs` are two paths.
 *
 * Own is what `tinker/plain` calls app code: a relative path, `~/`, `@/`, and `@tinkered/core`.
 * Code outside a unit body is not read: a top-level `import()`, a React component.
 */
export function findModule(files: readonly File[]) {
  const lazies: Lazy[] = [];
  const hits = files.flatMap((file) => findIn(file, lazies));
  return [...hits, ...seconds(lazies)];
}
