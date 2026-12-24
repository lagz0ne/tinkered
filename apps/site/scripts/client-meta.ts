import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import type { Plugin } from "vite-plus";

import { vendorUrls } from "./vendor-urls";

type Chunk = { fileName: string; isEntry: boolean; imports: string[]; moduleIds: string[] };

/** What the ocean, the project `/play` opens, imports: the preview asks for these as it starts. */
const preview = [
  "react",
  "react-jsx-runtime",
  "react-dom",
  "react-dom-client",
  "core",
  "tinker-react",
  "zod-mini",
].flatMap((name) => vendorUrls[name] ?? []);

/** These files, and each file that loads with them. */
function withImports(chunks: Map<string, Chunk>, from: string[]) {
  const seen = new Set(from);
  for (const name of seen) for (const next of chunks.get(name)?.imports ?? []) seen.add(next);
  return seen;
}

/**
 * By route id: the files a route's page needs beyond the start code. The router plugin puts the
 * page in a module `<the route's file>?tsr-split=component`; a `.lazy.tsx` route is a file of its
 * own as it is.
 */
function routeFiles(chunks: Map<string, Chunk>) {
  const entries = [...chunks.values()].filter((chunk) => chunk.isEntry);
  const start = withImports(
    chunks,
    entries.map((chunk) => chunk.fileName),
  );
  const routes: Record<string, string[]> = {};
  for (const { fileName, moduleIds } of chunks.values()) {
    const late = [...withImports(chunks, [fileName])].filter((name) => !start.has(name));

    for (const id of moduleIds.filter((path) => /\?tsr-split=|\.lazy\.tsx$/.test(path))) {
      const code = readFileSync(id.replace(/\?.*/, ""), "utf8");
      const route = /create(?:Lazy)?FileRoute\(\s*"([^"]+)"/.exec(code)?.[1];
      if (route) routes[route] = late.map((name) => `/${name}`);
    }
  }

  return routes;
}

/**
 * A Vite plugin: after the client build, writes `dist/client-meta.json` in the shape of a Bun
 * metafile (`inputs`, each with its `imports`), so `check:client`, `check:routes` and
 * `check:tests` read the bundler's own module list. `routes` is each route's own files: the
 * server names them in the page it draws. Paths are from the repo root, as Bun writes them.
 * It writes with `node:fs`, not `Bun.write`: `tinker check`'s budget build runs this config under
 * Node (ADR 0190).
 */
export function clientMeta(root: string): Plugin {
  const base = root.replace(/\/$/, "");
  const local = (id: string) => (id.startsWith(`${base}/`) ? id.slice(base.length + 1) : id);

  return {
    name: "tinker:client-meta",
    apply: "build",
    generateBundle(_, bundle) {
      const outs = Object.values(bundle).flatMap((out) => (out.type === "chunk" ? [out] : []));
      const chunks = new Map(outs.map((out) => [out.fileName, out]));

      const inputs = Object.fromEntries(
        outs
          .flatMap((out) => out.moduleIds)
          .map((id) => {
            const info = this.getModuleInfo(id);
            const now = (info?.importedIds ?? []).map((path) => ({
              path: local(path),
              kind: "import-statement",
            }));
            const later = (info?.dynamicallyImportedIds ?? []).map((path) => ({
              path: local(path),
              kind: "dynamic-import",
            }));
            return [local(id), { imports: [...now, ...later] }];
          }),
      );

      // Beside dist/client, not in it: the binary embeds dist/client, and this list is no page file.
      mkdirSync(join(base, "dist"), { recursive: true });
      const routes = routeFiles(chunks);
      if (routes["/play"]) routes["/play"].push(...preview);
      const meta = { inputs, routes };
      writeFileSync(join(base, "dist/client-meta.json"), JSON.stringify(meta, null, 2));
    },
  };
}
