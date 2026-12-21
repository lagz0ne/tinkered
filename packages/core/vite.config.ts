import { fileURLToPath } from "node:url";

import { defineConfig } from "vite-plus";

export default defineConfig({
  resolve: {
    tsconfigPaths: true,
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      "@tinkered/core/testing": fileURLToPath(new URL("./src/testing.ts", import.meta.url)),
      /** The backend kit imports Core by its name: here that is this source, so one Core runs. */
      "@tinkered/core": fileURLToPath(new URL("./src/main.ts", import.meta.url)),
    },
  },
  lint: {
    options: {
      typeAware: true,
      typeCheck: true,
    },
  },
  fmt: {},
  test: {
    // Vitest v4 compatibility: preserve mock call history.
    // Remove after tests no longer rely on calls from setup or earlier tests.
    // https://viteplus.dev/guide/vitest-v5#remove-unneeded-compatibility-settings
    // https://vitest.dev/guide/migration/#clearmocks-is-enabled-by-default
    clearMocks: false,
    /**
     * Skip Stryker's leftover sandbox copies of the tests (gitignored, not ours), and the build's
     * guard tests: each packs Core, so they run in the dist lane (`vite.dist.config.ts`).
     */
    exclude: ["**/node_modules/**", "**/dist/**", "**/.stryker-tmp/**", "build/**"],
    server: { deps: { inline: ["vite-plus"] } },
  },
});
