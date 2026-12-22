import { defineConfig } from "tsdown";

export default defineConfig({
  deps: { resolveDepSubpath: true },
  dts: {
    generator: "tsgo",
  },
  exports: true,
});
