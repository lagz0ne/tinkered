import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

/** A built file in `dist`, by name. */
const built = (file: string) => fileURLToPath(new URL(`./dist/${file}`, import.meta.url));

/**
 * The build's lane (core/size-build): Core's tests against the built files, not the source, and
 * the guard tests in `build/`. The build renames private fields, so only this lane sees the code
 * users run. Run `tsdown` first. It runs on Node: the guard reads types through the TypeScript 7
 * API, which needs Node.
 */
export default defineConfig({
  resolve: {
    alias: {
      "@/index": built("index.mjs"),
      "@/main": built("index.mjs"),
      "@/linked": built("linked.mjs"),
      /** An internal module with no built file of its own: its unit tests read the source. */
      "@/rpc-shape": fileURLToPath(new URL("./src/rpc-shape.ts", import.meta.url)),
      "@tinkered/core/testing": built("testing.mjs"),
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  test: {
    // Vitest v4 compatibility: preserve mock call history.
    clearMocks: false,
    exclude: ["**/node_modules/**", "**/dist/**", "**/.stryker-tmp/**"],
  },
});
