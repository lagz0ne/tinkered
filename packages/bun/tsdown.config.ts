import { defineConfig } from "tsdown";

export default defineConfig({
  entry: {
    index: "src/index.ts",
    client: "src/client.ts",
    pages: "src/pages.ts",
    sql: "src/sql.ts",
    sqlite: "src/sqlite.ts",
  },
  deps: { resolveDepSubpath: true, neverBundle: ["bun", "bun:sqlite", /^drizzle-orm/] },
  dts: { generator: "tsgo" },
  exports: true,
});
