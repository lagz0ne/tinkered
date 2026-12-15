import { fileURLToPath } from "node:url";

import { defineConfig } from "vite-plus";

export default defineConfig({
  resolve: {
    tsconfigPaths: true,
    /** Its own `src`, so Stryker's sandbox tests its own mutated copy, not the tree above it. */
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  pack: {
    entry: {
      index: "src/index.ts",
      client: "src/client.ts",
      sql: "src/sql.ts",
      sqlite: "src/sqlite.ts",
    },
    deps: { resolveDepSubpath: true, neverBundle: ["bun", "bun:sqlite", /^drizzle-orm/] },
    dts: { generator: "tsgo" },
    exports: true,
  },
  lint: { options: { typeAware: true, typeCheck: true } },
  fmt: {},
  test: {
    /** Skip Stryker's leftover sandbox copies of the tests (gitignored, not ours). */
    exclude: ["**/node_modules/**", "**/dist/**", "**/.stryker-tmp/**"],
    server: { deps: { inline: ["vite-plus"] } },
    /** A busy box runs a test many times slower, and Vitest's 5 s default then fails it. */
    testTimeout: 20_000,
  },
});
