import { defineConfig } from "tsdown";

export default defineConfig({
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
});
