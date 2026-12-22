import { defineConfig } from "tsdown";

export default defineConfig({
  entry: ["main.ts"],
  deps: { neverBundle: ["@tinkered/core"] },
  exports: false,
});
