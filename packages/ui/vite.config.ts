import { fileURLToPath } from "node:url";

import { defineConfig } from "vite-plus";

export default defineConfig({
  resolve: {
    tsconfigPaths: true,
    /** Its own `src`, so Stryker's sandbox tests its own mutated copy, not the tree above it. */
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  pack: {
    /** One entry for each part of a ui component (ADR 0200 2). */
    entry: {
      notes: "src/notes.ts",
      "notes/server": "src/notes.server.ts",
      index: "src/index.ts",
      view: "src/view.tsx",
      contract: "src/contract.ts",
      inspect: "src/inspect.ts",
      testing: "src/testing.ts",
    },
    deps: { resolveDepSubpath: true },
    dts: { generator: "tsgo" },
    /** The stylesheet ships as written: no build step, no layer (ADR 0200 8). */
    copy: [{ from: "src/style.css", to: "dist" }],
    exports: {
      customExports(exports) {
        exports["./style.css"] = "./dist/style.css";
        return exports;
      },
    },
  },
  lint: {
    options: { typeAware: true, typeCheck: true },
    /** The gates `tinker check` needs at error before it can say OK. */
    rules: {
      "typescript/switch-exhaustiveness-check": [
        "error",
        { considerDefaultExhaustiveForUnions: false, allowDefaultCaseForExhaustiveSwitch: false },
      ],
      "typescript/consistent-type-assertions": ["error", { assertionStyle: "never" }],
      "typescript/no-non-null-assertion": "error",
      "typescript/no-explicit-any": "error",
    },
  },
  fmt: {},
  test: {
    /** Skip Stryker's leftover sandbox copies of the tests (gitignored, not ours). */
    exclude: ["**/node_modules/**", "**/dist/**", "**/.stryker-tmp/**"],
    server: { deps: { inline: ["vite-plus"] } },
    /**
     * A test imports the view by its package name, as an app does, but runs its own source: no
     * `dist` needed, and Stryker's sandbox tests its mutated copy. Exact, so no other path moves.
     */
    alias: [
      {
        find: /^@tinkered\/ui\/view$/,
        replacement: fileURLToPath(new URL("./src/view.tsx", import.meta.url)),
      },
    ],
  },
});
