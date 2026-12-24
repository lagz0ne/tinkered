// The server build, through `Bun.build`: the server draws pages, so it reads Vite's `?raw` text
// imports too, and the `bun build` CLI takes no plugins.
import { dirname } from "node:path";

import type { BunPlugin } from "bun";

/** Vite's `./x.ts?raw`: the file's text. */
const rawText: BunPlugin = {
  name: "tinker:raw-text",
  setup(build) {
    build.onResolve({ filter: /\?raw$/ }, ({ path, importer }) => ({
      path: Bun.resolveSync(path.slice(0, -"?raw".length), dirname(importer)),
      namespace: "raw",
    }));
    build.onLoad({ filter: /.*/, namespace: "raw" }, async ({ path }) => ({
      contents: await Bun.file(path).text(),
      loader: "text",
    }));
  },
};

/**
 * A route with `ssr: false` is never drawn here, so its page stays out of the binary: the editor
 * and TypeScript alone are 25 MB of bytecode.
 */
const tabOnly: BunPlugin = {
  name: "tinker:tab-only",
  setup(build) {
    build.onLoad({ filter: /\/src\/routes\/[^/]+\.lazy\.tsx$/ }, async ({ path }) => {
      const route = await Bun.file(path.replace(".lazy.tsx", ".tsx")).text();
      if (!route.includes("ssr: false")) return undefined;

      return { contents: "export const Route = undefined;", loader: "js" };
    });
  },
};

/** The tab draws with Preact (`vite.config.ts`), so the server does too: both must draw the same. */
const preact: BunPlugin = {
  name: "tinker:preact",
  setup(build) {
    build.onResolve({ filter: /^react(-dom)?(\/|$)/ }, ({ path }) => ({
      path: Bun.resolveSync(path.replace(/^react(-dom)?/, "preact/compat"), import.meta.dir),
    }));
  },
};

const result = await Bun.build({
  entrypoints: ["cmds/host.ts", "cmds/telemetry-worker.ts"],
  compile: { outfile: "dist/server", autoloadBunfig: false },
  bytecode: true,
  format: "esm",
  minify: true,
  sourcemap: "linked",
  define: { "process.env.NODE_ENV": '"production"' },
  metafile: true,
  plugins: [rawText, tabOnly, preact],
});

if (!result.success) throw new AggregateError(result.logs, "server build failed");
await Bun.write("dist/meta.json", JSON.stringify(result.metafile));
