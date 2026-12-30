import { defineConfig } from "tsdown";

import { privateFields } from "./build/private-fields.ts";

export default defineConfig({
  entry: { index: "src/main.ts", testing: "src/testing.ts" },
  deps: { resolveDepSubpath: true },
  dts: { generator: "tsgo" },
  exports: true,
  minify: true,
  /** Keep map files for local checks; the published file list omits them. */
  sourcemap: "hidden",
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
});
