import { defineConfig } from "tsdown";

export default defineConfig({
  entry: ["src/index.ts"],
  deps: {
    // tsdown <0.23 compatibility: resolve external dependency subpaths.
    // Remove to preserve subpath imports as written (the new default).
    // https://tsdown.dev/options/dependencies#deps-resolvedepsubpath
    resolveDepSubpath: true,
    neverBundle: ["@tinkered/core", "zod"],
  },
  dts: { generator: "tsgo" },
  exports: false,
});
