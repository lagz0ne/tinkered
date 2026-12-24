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
     * No notice, and no fetch of npm, unless a test passes its own `self` to `main`. As in a CI run,
     * the graph leaves no facts in the `node_modules` that the test apps share.
     */
    env: { NO_UPDATE_NOTIFIER: "1", CI: "1" },
    /**
     * The mutation lanes set `TOOL_MEMO`: they keep the answers of lint, tsc and the TypeScript
     * engine (ADR 0170 d22, d31).
     */
    setupFiles: process.env.TOOL_MEMO ? ["./tests/tool-memo.ts", "./tests/engine-memo.ts"] : [],
  },
});
