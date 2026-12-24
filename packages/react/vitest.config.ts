import { fileURLToPath } from "node:url";

import { playwright } from "@vitest/browser-playwright";
import { defineConfig } from "vitest/config";

const pageTests = {
  exclude: ["**/node_modules/**", "**/dist/**", "**/.stryker-tmp/**", "**/*.server.test.tsx"],
};

export default defineConfig({
  resolve: {
    tsconfigPaths: true,
    /** Its own `src`, so Stryker's sandbox tests its own mutated copy, not the tree above it. */
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    /** Preserve call history until older tests no longer rely on setup or earlier calls. */
    clearMocks: false,
    /** Skip Stryker's leftover sandbox copies of the tests (gitignored, not ours). */
    exclude: ["**/node_modules/**", "**/dist/**", "**/.stryker-tmp/**"],
    /** A test of something that Preact does not do (ADR 0225). */
    tags: [{ name: "react" }],
    /** A server render has no DOM, so its tests run in Node, apart from the browser tests. */
    projects: [
      {
        extends: true,
        /** Load the heap test driver before any browser test starts, so Vite does not reload it. */
        optimizeDeps: { include: ["vitest/browser"] },
        test: { ...pageTests, name: "browser" },
      },
      {
        extends: true,
        /** The same page tests with Preact in the place of React (ADR 0225). */
        resolve: {
          alias: [
            { find: /^react\/jsx-(dev-)?runtime$/, replacement: "preact/jsx-runtime" },
            { find: "react-dom/client", replacement: "preact/compat/client" },
            { find: "react-dom", replacement: "preact/compat" },
            {
              find: /^react$/,
              replacement: fileURLToPath(new URL("./tests/support/preact.mjs", import.meta.url)),
            },
          ],
        },
        optimizeDeps: {
          include: [
            "vitest/browser",
            "preact/compat",
            "preact/compat/client",
            "preact/jsx-runtime",
            "preact/test-utils",
          ],
        },
        test: { ...pageTests, name: "preact", tags: [{ name: "react", skip: true }] },
      },
      {
        extends: true,
        test: {
          name: "server",
          include: ["tests/**/*.server.test.tsx"],
          environment: "node",
          browser: { enabled: false },
        },
      },
    ],
    browser: {
      locators: {
        /** Keep partial, case-insensitive matching until older locators use exact names. */
        exact: false,
      },
      enabled: true,
      headless: true,
      provider: playwright(),
      instances: [{ browser: "chromium" }],
    },
  },
});
