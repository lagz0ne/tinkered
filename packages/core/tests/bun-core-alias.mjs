import { plugin } from "bun";

/**
 * The backend kit imports Core by its name: here that is this source, so one Core runs (as the
 * Vitest alias did). Only Core's own `bun test` loads this; a package that runs the kit keeps its
 * built Core.
 */
plugin({
  name: "core-by-name",
  setup(build) {
    build.onResolve({ filter: /^@tinkered\/core$/ }, () => ({
      path: new URL("../src/main.ts", import.meta.url).pathname,
    }));
  },
});
