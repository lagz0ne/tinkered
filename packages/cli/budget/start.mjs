import { realpathSync } from "node:fs";
import { relative, resolve } from "node:path";
import { gzipSync } from "node:zlib";

import { build } from "vite-plus";

/**
 * The start size of one entry (ADR 0183): `tinker check` runs this file in the app's folder,
 * with the app root and the entry from it. It builds the entry with the app's own Vite config
 * and writes no file. It prints one JSON line: the bytes of the start code, each package's raw
 * bytes in it, biggest first, the app's own files in it, and each package in a chunk that only
 * an `import()` reaches (ADR 0199). A page counts gzip, a cmd its minified bytes. `vite-plus` is
 * a peer of this package, so the import finds the app's own copy.
 */
const [root = ".", entry = ""] = process.argv.slice(2);
const file = resolve(root, entry);
const page = entry.endsWith(".html");

/** A cmd bundles each package, as its start loads it; `node:` and `bun:` are the runtime's. */
const cmd = {
  ssr: file,
  minify: true,
  rollupOptions: { external: [/^(?:node|bun):/, "bun"] },
};

/** Paths from the app's real folder: the build names each module by its real path. */
const home = realpathSync(resolve(root));
const pathOf = (id) => relative(home, id.split("?")[0]).replaceAll("\\", "/");

/**
 * What the bundle drops, read from the module graph while the build has it: each module's
 * static imports, and each lazy entry's module with the modules whose `import()` loads it.
 */
const imported = new Map();
const importers = new Map();

/** Each module's static imports, from those the chunks hold, at any depth. */
const readImports = (context, chunks) => {
  const queue = chunks.flatMap(({ modules }) => Object.keys(modules));
  for (const id of queue) {
    if (imported.has(id)) continue;
    const { importedIds = [] } = context.getModuleInfo(id) ?? {};
    imported.set(id, importedIds);
    queue.push(...importedIds);
  }
};

/** Each lazy entry's module, and the modules whose `import()` loads it. */
const readImporters = (context, chunks) => {
  for (const { isDynamicEntry, facadeModuleId } of chunks) {
    if (!isDynamicEntry || !facadeModuleId) continue;
    const { dynamicImporters = [] } = context.getModuleInfo(facadeModuleId) ?? {};
    importers.set(facadeModuleId, dynamicImporters);
  }
};

const graph = {
  name: "tinker:graph",
  generateBundle(_options, bundle) {
    const chunks = Object.values(bundle).filter(({ type }) => type === "chunk");
    readImports(this, chunks);
    readImporters(this, chunks);
  },
};

const built = await build({
  ...(page ? {} : { root, ssr: { noExternal: true, target: "node" } }),
  logLevel: "silent",
  plugins: [graph],
  build: { write: false, sourcemap: false, ...(page ? { rollupOptions: { input: file } } : cmd) },
});

const chunks = [built]
  .flat()
  .flatMap(({ output }) => output)
  .filter(({ type }) => type === "chunk");

const named = new Map(chunks.map((chunk) => [chunk.fileName, chunk]));
const start = new Set();

const visit = (chunk) => {
  if (!chunk || start.has(chunk)) return;
  start.add(chunk);
  chunk.imports.forEach((name) => visit(named.get(name)));
};

chunks.filter(({ isEntry }) => isEntry).forEach(visit);

/** A module's package: the folder after its last `node_modules/`, with its scope. */
const packageOf = (id) => {
  const at = id.lastIndexOf("node_modules/");
  if (at < 0) return "(app)";
  const [scope = "", name = ""] = id.slice(at + "node_modules/".length).split("/");
  return scope.startsWith("@") ? `${scope}/${name}` : scope;
};

const size = ({ code }) => (page ? gzipSync(code, { level: 9 }).length : Buffer.byteLength(code));

const packages = new Map();

for (const chunk of start) {
  for (const [id, { renderedLength }] of Object.entries(chunk.modules)) {
    packages.set(packageOf(id), (packages.get(packageOf(id)) ?? 0) + renderedLength);
  }
}

/**
 * Every module of the start code: each module a start chunk holds, and each module those import
 * at the top, at any depth. A module that only re-exports renders no code, so no chunk lists it.
 */
const startIds = new Set();

const take = (id) => {
  if (id.startsWith("\0") || startIds.has(id)) return;
  startIds.add(id);
  (imported.get(id) ?? []).forEach(take);
};

[...start].flatMap((chunk) => Object.keys(chunk.modules)).forEach(take);

const own = [...startIds].filter((id) => packageOf(id) === "(app)").map(pathOf);

/**
 * Each package, and the start modules outside it that import one of its modules at the top
 * (ADR 0199 decision 4): the cli takes away the app files it reads, and what is left is
 * another package that brings it.
 */
const staticImporters = new Map();

for (const id of startIds) {
  for (const to of imported.get(id) ?? []) {
    const name = packageOf(to);
    if (to.startsWith("\0") || name === packageOf(id)) continue;
    staticImporters.set(name, (staticImporters.get(name) ?? new Set()).add(pathOf(id)));
  }
}

/**
 * Each chunk past the start code, with the `import()`s that reach it, as JSON text so a
 * `Set` holds each once: a lazy entry's own, and the own of each lazy entry that imports the
 * chunk at the top, at any depth. `from` holds the `import()`, `to` is the module it loads.
 */
const reached = new Map(
  chunks.filter((chunk) => !start.has(chunk)).map((chunk) => [chunk, new Set()]),
);

const reach = (chunk, edges) => {
  const seen = reached.get(chunk);
  if (!seen || edges.every((edge) => seen.has(edge))) return;
  edges.forEach((edge) => seen.add(edge));
  chunk.imports.forEach((name) => reach(named.get(name), edges));
};

for (const [chunk] of reached) {
  const to = chunk.isDynamicEntry ? chunk.facadeModuleId : null;
  const from = (to && importers.get(to)) ?? [];
  reach(
    chunk,
    from.map((id) => JSON.stringify({ from: pathOf(id), to: pathOf(to) })),
  );
}

const lazyPackages = new Map();

for (const [chunk, edges] of reached) {
  for (const [id, { renderedLength }] of Object.entries(chunk.modules)) {
    const name = packageOf(id);
    const one = lazyPackages.get(name) ?? { name, bytes: 0, by: new Set() };
    one.bytes += renderedLength;
    edges.forEach((edge) => one.by.add(edge));
    lazyPackages.set(name, one);
  }
}

const bytes = [...start].reduce((sum, chunk) => sum + size(chunk), 0);
const most = [...packages].sort((a, b) => b[1] - a[1]);

const lazy = [...lazyPackages.values()]
  .sort((a, b) => b.bytes - a.bytes)
  .map(({ name, bytes, by }) => ({ name, bytes, by: [...by].map((edge) => JSON.parse(edge)) }));

const importedBy = Object.fromEntries(
  [...staticImporters].map(([name, paths]) => [name, [...paths]]),
);

console.log(JSON.stringify({ bytes, most, own, importers: importedBy, lazy }));
