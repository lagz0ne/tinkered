import { operation, resource } from "@tinkered/core";
import type { Plugin } from "esbuild-wasm";
import { z } from "zod/mini";

import { entry, wasm } from "./state";

// The compiler. The page runs it after an edit; the build runs it once for each starter
// (`scripts/starter-bundle.ts`), so a visitor's first result needs no compiler.

/** esbuild-wasm, loaded on first use: the play chunk carries it, the site's first page does not. */
export const esbuild = resource({
  label: "play.esbuild",
  factory: async () => {
    const { build, initialize } = await import("esbuild-wasm");
    return { build, initialize };
  },
});

/** esbuild, started. The browser starts it from the wasm file; Bun needs no start. */
export const started = resource({
  label: "play.esbuild.started",
  depends: { esbuild, wasm: wasm.required },
  factory: async ({ esbuild, wasm }) => {
    if (wasm !== null) await esbuild.initialize({ wasmURL: wasm });
    return true;
  },
});

/** What a compile gives: the bundle, or esbuild's words. A broken file is a value, not a throw. */
export type Compiled = { ok: true; code: string } | { ok: false; message: string };

/** Loads the compiler (3.6 MB) and starts it, before an edit needs it. */
export const loadCompiler = operation({
  label: "play.compiler.load",
  depends: { started },
  run: async () => true,
});

/**
 * The esbuild plugin that reads the tabs: a relative or `@/` import finds a tab, with or without its
 * extension or `/index`; a bare import stays for the preview's import map.
 */
export const tabs = operation({
  label: "play.tabs",
  input: z.array(z.object({ name: z.string(), content: z.string() })),
  run: (_, { input }): Plugin => {
    const byName = new Map(input.map((f) => [f.name, f.content]));
    return {
      name: "tabs",
      setup: (build) => {
        build.onResolve({ filter: /.*/ }, (args) => {
          if (args.kind === "entry-point") return { path: args.path, namespace: "tabs" };

          const own = args.path.startsWith("@/");
          if (!own && !args.path.startsWith(".")) return { path: args.path, external: true };

          // `@/x` is from the project's root; `./x` and `../x` are from the importing tab's folder.
          const from = own ? "file:///" : new URL(".", `file:///${args.importer}`).href;
          const base = new URL(own ? args.path.slice(2) : args.path, from).pathname.slice(1);
          const found = ["", ".tsx", ".ts", ".jsx", ".js", "/index.ts", "/index.tsx"]
            .map((ext) => base + ext)
            .find((n) => byName.has(n));
          return found
            ? { path: found, namespace: "tabs" }
            : { errors: [{ text: `No tab named "${args.path}"` }] };
        });
        build.onLoad({ filter: /.*/, namespace: "tabs" }, (args) => ({
          contents: byName.get(args.path) ?? "",
          loader: args.path.endsWith(".ts") ? "ts" : "tsx",
        }));
      },
    };
  },
});

/** Bundles the tabs from the first one into one ES module. */
export const compile = operation({
  label: "play.compile",
  input: z.array(z.object({ name: z.string(), content: z.string() })),
  depends: { esbuild, started, tabs: tabs.controller },
  run: async ({ esbuild, tabs }, { input }): Promise<Compiled> => {
    try {
      const result = await esbuild.build({
        entryPoints: [input[0]?.name ?? entry],
        bundle: true,
        write: false,
        format: "esm",
        platform: "browser",
        target: "es2022",
        jsx: "automatic",
        logLevel: "silent",
        plugins: [tabs.run({ input })],
      });
      const [out] = result.outputFiles;
      return out ? { ok: true, code: out.text } : { ok: false, message: "esbuild wrote no file" };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return { ok: false, message: message.replace(/^.*?ERROR:\s*/s, "") };
    }
  },
});
