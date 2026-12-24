import { readdirSync, readFileSync } from "node:fs";
import { basename, dirname, join, relative } from "node:path";

import { createScope } from "@tinkered/core";
import type { Plugin } from "vite-plus";

import type { compile } from "@/play/compile";
import type { wasm } from "@/play/state";

/** The files under a folder as Play's tabs, named by their path in it. */
const tabsIn = (folder: string) =>
  readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((file) => file.isFile())
    .map((file) => join(file.parentPath, file.name))
    .map((path) => ({ name: relative(folder, path), content: readFileSync(path, "utf8") }));

/**
 * A Vite plugin: `import code from "./starter/main.tsx?bundle"` gives the project compiled, by the
 * operation that compiles it in the page. The entry is the first tab. The rest are the files
 * beside it, or of `src/` for an entry in `cmds/`. `vite.config.ts` hands over the two units: Node
 * loads that file too, and does not know `@/`.
 */
export function starterBundle(play: { compile: typeof compile; wasm: typeof wasm }): Plugin {
  return {
    name: "tinker:starter-bundle",
    enforce: "pre",
    async load(id) {
      if (!id.endsWith("?bundle")) return null;

      const path = id.slice(0, -"?bundle".length);
      const folder = dirname(path);
      const tabs = tabsIn(basename(folder) === "cmds" ? join(folder, "../src") : folder);
      const first = { name: basename(path), content: readFileSync(path, "utf8") };
      const input = [first, ...tabs.filter((tab) => tab.name !== first.name)];

      const scope = createScope({ tags: [play.wasm(null)] });
      try {
        const out = await scope.run(play.compile, { input });
        if (!out.ok) throw new Error(`${path}: ${out.message}`);
        return `export default ${JSON.stringify(out.code)};`;
      } finally {
        await scope.close();
      }
    },
  };
}
