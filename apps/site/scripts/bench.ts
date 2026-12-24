import { rm } from "node:fs/promises";

import react from "@vitejs/plugin-react";
import { build } from "vite-plus";

import { benchVersions } from "./bench-versions";

/**
 * Before `vp build` and `vp dev`: builds the benchmark's page (`cmds/bench.html`) into public/, as
 * `vendor.ts` builds the preview's modules. It is a build of its own, because the site's build gives
 * Preact to each `react` import, and the benchmark needs React.
 */
const site = new URL("../", import.meta.url).pathname;

await rm(`${site}public/assets/bench`, { recursive: true, force: true });

await build({
  configFile: false,
  logLevel: "warn",
  root: `${site}cmds`,
  plugins: [react()],
  define: { __BENCH_VERSIONS__: JSON.stringify(benchVersions) },
  resolve: { alias: { "~": `${site}tinker`, "@": `${site}src` } },
  publicDir: false,
  build: {
    outDir: `${site}public`,
    emptyOutDir: false,
    assetsDir: "assets/bench",
    // For `scripts/check-fast-code.mjs`. The binary does not take the maps (`embed-client.ts`).
    sourcemap: "hidden",
    rollupOptions: { input: `${site}cmds/bench.html` },
  },
});

console.log("bench: built with React");
