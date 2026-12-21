import { defineConfig } from "tsdown";

export default defineConfig({
  entry: ["src/index.ts", "src/main.ts"],
  banner: ({ fileName }) => (fileName === "main.mjs" ? "#!/usr/bin/env node" : undefined),
  deps: {
    resolveDepSubpath: true,
    neverBundle: ["@tinkered/core", "zod", "yaml", "ai"],
  },
  dts: {
    generator: "tsgo",
  },
  exports: false,
});
