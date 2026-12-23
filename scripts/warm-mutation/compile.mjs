// Turns the package's modules into plain functions, one per file. Calling
// them again gives a new Core in about half a millisecond, with no new
// process and no import cache to work around.
import { existsSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

const LOCAL = ["__metaUrl", "__mutant", "__cover", "__hit"];

const TIME = [
  "setTimeout",
  "clearTimeout",
  "setInterval",
  "clearInterval",
  "setImmediate",
  "clearImmediate",
  "Date",
  "performance",
  "AbortSignal",
];

const PARAMS = ["exports", "require", "module", "__filename", "__dirname", ...LOCAL, ...TIME];

const IDS = /stryCov_9fa48\(((?:\s*"\d+",?\s*)+)\)/g;

/** Stryker's switch as one compare. */
const switched = (js) => js.replace(/stryMutAct_9fa48\("(\d+)"\)/g, "(__mutant === $1 && __hit())");

/** The dry run counts each mutant's hits; a mutant run does not. */
export const forDryRun = (js) =>
  switched(js).replace(IDS, (_, ids) => {
    const counts = ids.match(/\d+/g).map((id) => `__cover[${id}]++`);
    return `(${counts.join(", ")})`;
  });

export const forMutants = (js) => switched(js).replace(IDS, "0");

const AWAITS = /^(?:(?:const|let) [^\n]*= |export const [^\n]*= )?await /m;

/** The code is the package's own, read from its folder. */
export function compile(js) {
  const body = AWAITS.test(js) ? `return (async () => {${js}\n})();` : js;
  // oxlint-disable-next-line typescript/no-implied-eval
  return new Function(...PARAMS, body);
}

/** The arguments of a compiled module, in the order of its parameters. */
export const argsOf = (values) => PARAMS.map((name) => values[name]);

const isFile = (path) => existsSync(path) && statSync(path).isFile();

/** Finds a module of the package itself; undefined for any other. */
export function resolver(root, alias) {
  const known = new Map();
  const find = (from, spec) => {
    if (spec.startsWith(".")) return resolve(from, spec);
    const name = Object.keys(alias).find((key) =>
      key.endsWith("/") ? spec.startsWith(key) : spec === key,
    );
    return name && join(root, alias[name], spec.slice(name.length));
  };
  return (spec, importer) => {
    const from = dirname(importer);
    const key = `${from}\0${spec}`;
    if (known.has(key)) return known.get(key);

    const base = find(from, spec);
    const path = base && [base, `${base}.ts`, `${base}.mjs`, join(base, "index.ts")].find(isFile);
    known.set(key, path);
    return path;
  };
}

/** Every module that `path` loads, also by a late `import()`, as a set of paths. */
export function importsOf(path, modules, resolve) {
  const seen = new Set([path]);
  for (const from of seen) {
    for (const [, spec] of (modules.get(from) ?? "").matchAll(/\brequire\("([^"]+)"\)/g)) {
      const to = resolve(spec, from);
      if (to) seen.add(to);
    }
  }
  return seen;
}
