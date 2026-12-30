import { defineConfig } from "tsdown";

import { privateFields } from "./build/private-fields.ts";

const shared = {
  dts: { generator: "tsgo" as const },
  minify: true,
  /** Keep map files for local checks; the published file list omits them. */
  sourcemap: "hidden" as const,
};

export default defineConfig([
  {
    ...shared,
    entry: { index: "src/main.ts", testing: "src/testing.ts" },
    deps: { resolveDepSubpath: true },
    exports: {
      customExports: (all) => ({ ".": all["."], "./linked": "./dist/linked.mjs", ...all }),
    },
    /** Rename Core's private fields (core/size-build); `build/private-fields.ts` says why it is safe. */
    plugins: [privateFields()],
    outputOptions: {
      comments: { annotation: true },
      /** rpc and remoteData get their own chunk, so an app that skips them drops it (ADR 0130). */
      codeSplitting: {
        groups: [
          {
            name: "remote-data",
            test: /src[\\/]remote-data\.ts$/,
            includeDependenciesRecursively: false,
          },
          {
            name: "rpc",
            test: /src[\\/]rpc[\w-]*\.ts$/,
            includeDependenciesRecursively: false,
          },
        ],
      },
    },
  },
  {
    ...shared,
    /** Its own build, on the built Core: it adds no byte to the main entry (ADR 0220). */
    entry: { linked: "src/linked.ts" },
    deps: { neverBundle: ["@tinkered/core"] },
    clean: false,
  },
]);
