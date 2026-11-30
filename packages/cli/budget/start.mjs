import { resolve } from "node:path";
import { gzipSync } from "node:zlib";

import { build } from "vite-plus";

/**
 * The start size of one entry (ADR 0183): `tinker check` runs this file in the app's folder,
 * with the app root and the entry from it. It builds the entry with the app's own Vite config
 * and writes no file. It prints one JSON line: the bytes of the start code, and each package's
 * raw bytes in it, biggest first. A page counts gzip, a cmd its minified bytes. `vite-plus` is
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

const built = await build({
  ...(page ? {} : { root, ssr: { noExternal: true, target: "node" } }),
  logLevel: "silent",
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

const bytes = [...start].reduce((sum, chunk) => sum + size(chunk), 0);
const most = [...packages].sort((a, b) => b[1] - a[1]);
console.log(JSON.stringify({ bytes, most }));
