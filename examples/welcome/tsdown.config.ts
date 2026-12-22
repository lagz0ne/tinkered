import { defineConfig } from "tsdown";

export default defineConfig({
  entry: ["cmds/server.ts"],
  deps: { neverBundle: ["@tinkered/core", "@tinkered/devtools"] },
  exports: false,
});
