import { defineConfig } from "tsdown";

export default defineConfig({
  entry: {
    index: "src/index.ts",
    cli: "src/cli.ts",
    config: "src/config.ts",
    test: "src/test.ts",
    bundle: "src/bundle.ts",
    "dev-page": "src/dev-page.ts",
    vite: "src/vite.ts",
    mutants: "src/mutants-cli.ts",
    "lint-run": "src/lint-run.ts",
  },
  dts: { generator: "tsgo" },
  exports: false,
});
