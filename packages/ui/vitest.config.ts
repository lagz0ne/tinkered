import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    tsconfigPaths: true,
    /** Its own `src`, so Stryker's sandbox tests its own mutated copy, not the tree above it. */
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    /** Skip Stryker's leftover sandbox copies of the tests (gitignored, not ours). */
    exclude: ["**/node_modules/**", "**/dist/**", "**/.stryker-tmp/**"],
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
