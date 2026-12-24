import { fileURLToPath } from "node:url";

import { tanstackRouter } from "@tanstack/router-plugin/vite";
import { gates } from "@tinkered/cli/config";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite-plus";
import { playwright } from "vite-plus/test/browser-playwright";

import { benchVersions } from "./scripts/bench-versions";
import { clientMeta } from "./scripts/client-meta";
import { starterBundle } from "./scripts/starter-bundle";
import { textImport } from "./scripts/text-import";
import { vendorUrls } from "./scripts/vendor-urls";
import { compile } from "./src/play/compile";
import { wasm } from "./src/play/state";

const at = (path: string) => fileURLToPath(new URL(path, import.meta.url));

const define = {
  __BENCH_VERSIONS__: JSON.stringify(benchVersions),
  __VENDOR_URLS__: JSON.stringify(vendorUrls),
};

/**
 * `@pkg` reaches the workspace packages' sources: the playground shows them read only.
 * `@examples` reaches the repo's examples: the StackBlitz button sends one as a project.
 * `@repo` reaches the repo root: the home shows parts of its README.
 */
const alias = {
  "~": at("tinker"),
  "@": at("src"),
  "@pkg": at("../../packages"),
  "@examples": at("../../examples"),
  "@repo": at("../.."),
};

/**
 * The page draws with Preact (ADR 0225). The code and its types keep React's names. The browser
 * tests get the same alias, so they test what we ship; the server's build has it in
 * `scripts/build-server.ts`.
 */
const page = { ...alias, react: "preact/compat", "react-dom": "preact/compat" };

/**
 * Each file in `src/routes` is a route. The plugin writes `src/routeTree.gen.ts` from them, and puts
 * each route's component in a file of its own that loads with the route.
 */
const routes = tanstackRouter({
  target: "react",
  autoCodeSplitting: true,
  routesDirectory: at("src/routes"),
  generatedRouteTree: at("src/routeTree.gen.ts"),
  // Its default header has a comment that turns off every lint rule; `lint` below names the file.
  routeTreeFileHeader: ["// Written by TanStack's router plugin from src/routes. Do not edit."],
  quoteStyle: "double",
  semicolons: true,
});

/** The Bun server in dev (`bun --hot cmds/api.ts`): Vite answers the page, Bun the rest. */
const api = `http://127.0.0.1:${process.env.API_PORT ?? 3001}`;

/** One group of tests in a real Chromium; `names` says what `react` is there. */
const browserTests = (name: string, names: Record<string, string>, include: string[]) => ({
  extends: false as const,
  plugins: [react()],
  define,
  resolve: { alias: names },
  // Found up front, so a first run does not reload the page mid-test.
  optimizeDeps: {
    include: [
      "@tinkered/core/testing",
      "@tinkered/react",
      "@preact/signals-react",
      "@preact/signals-react/runtime",
      "jotai/react",
      "jotai/vanilla",
      "legend2",
      "legend2/react",
      "legend3",
      "legend3/react",
      "zustand",
      "react-dom/client",
      "@tanstack/react-router",
      "vite-plus/test/browser",
    ],
  },
  test: {
    name,
    root: at("."),
    include,
    browser: {
      enabled: true,
      headless: true,
      provider: playwright(),
      instances: [{ browser: "chromium" as const }],
    },
  },
});

export default defineConfig({
  // The browser half: the page and its modules, with React Fast Refresh. Bun runs the server.
  root: at("cmds"),
  plugins: [routes, react(), clientMeta(at(".")), textImport(), starterBundle({ compile, wasm })],
  define,
  resolve: { alias: page },
  // public/ holds the play preview's modules and its compiler (scripts/vendor.ts writes them).
  publicDir: at("public"),
  build: {
    outDir: at("dist/client"),
    emptyOutDir: true,
    // Two pages: the site, and one frame of the shared sea (`/sea.html`, shown twice by `/live`).
    rollupOptions: { input: { index: at("cmds/index.html"), sea: at("cmds/sea.html") } },
  },
  server: {
    port: Number(process.env.DEV_PORT ?? 5173),
    strictPort: true,
    proxy: { "/rpc": { target: api, ws: true }, "/api": api, "/llms": api },
  },
  test: {
    root: at("."),
    projects: [
      {
        // The server half and the scripts, on the Bun runtime (`bun --bun vp test`).
        // It does not take the page's config: that has Preact, and the packages here import React.
        extends: false,
        plugins: [textImport(), starterBundle({ compile, wasm })],
        define,
        resolve: { alias },
        test: {
          name: "server",
          root: at("."),
          include: ["tests/**/*.test.ts"],
          exclude: ["tests/browser/**", "**/node_modules/**", "tests/.gen-*/**"],
          /** A busy box runs a test many times slower, and Vitest's 5 s default then fails it. */
          testTimeout: 20_000,
        },
      },
      // The page's modules, in a real Chromium.
      browserTests("browser", page, ["tests/browser/**/!(bench*).test.tsx"]),
      // The benchmark's page has React itself, as `scripts/bench.ts` builds it.
      browserTests("bench", alias, ["tests/browser/bench*.test.tsx"]),
    ],
  },
  // Markdown fences keep the line breaks we wrote.
  fmt: {
    ignorePatterns: ["src/routeTree.gen.ts"],
    embeddedLanguageFormatting: "off",
    sortImports: {
      customGroups: [{ groupName: "base", elementNamePattern: ["~/**"] }],
      groups: [
        "builtin",
        "external",
        "base",
        "internal",
        ["parent", "sibling", "index"],
        "style",
        "unknown",
      ],
    },
  },
  lint: {
    ignorePatterns: ["src/routeTree.gen.ts"],
    plugins: ["eslint", "typescript", "unicorn", "oxc", "import"],
    jsPlugins: [
      { name: "vite-plus", specifier: "vite-plus/oxlint-plugin" },
      { name: "tinker", specifier: "@tinkered/cli/lint" },
    ],
    rules: {
      "vite-plus/prefer-vite-plus-imports": "error",
      complexity: ["error", { max: 8 }],
      // A capsule root answers each call with a promise (Core ADR 0128): await it.
      "typescript/no-floating-promises": "error",
      "tinker/blank-lines": "error",
      "tinker/body-steps": "error",
      curly: ["error", "multi-line"],
      "import/no-relative-parent-imports": "error",
      // Misreads Vite's `?raw` text imports as missing default exports.
      "import/default": "off",
    },
    // Type errors come from `bun run typecheck` (tsc), so the linter does not type check.
    options: { typeAware: true, typeCheck: false },
    overrides: [
      // Tinker's gates (ADR 0156), on the code that writers copy.
      { files: ["src/**"], rules: gates },
      // Not yet: the bench drives other libraries through their own types, and the starter
      // still casts its inputs (TODO.md cli/apps, site starter).
      {
        files: ["src/bench/**", "src/play/starter/**"],
        rules: Object.fromEntries(Object.keys(gates).map((name) => [name, "off"])),
      },
      // Plain Node scripts have no tsconfig, so `@/` cannot reach them.
      {
        files: ["**/*.mjs", "**/*.js", "**/*.cjs"],
        rules: { "import/no-relative-parent-imports": "off" },
      },
    ],
  },
});
