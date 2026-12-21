import { fileURLToPath } from "node:url";

import { defineConfig } from "vite-plus";

export default defineConfig({
  resolve: {
    tsconfigPaths: true,
    /** Its own `src`, so Stryker's sandbox tests its own mutated copy, not the tree above it. */
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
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
