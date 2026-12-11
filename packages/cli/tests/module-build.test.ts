import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { build } from "vite-plus";
import { afterAll, expect, test } from "vite-plus/test";

const folders: string[] = [];

afterAll(() => {
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});

/**
 * Exports of `zod/mini`: one the lazy module below names, one no lazy module names. A
 * constructor name is a string, so minifying keeps it in any build that keeps the export.
 */
const named = "ZodMiniObject";
const unnamed = "ZodMiniEmail";

/**
 * Build a lazy module of `zod/mini` with this factory, as an app's page build does, and answer
 * the code of every chunk. The app sits in this package's `node_modules`, so `zod/mini` and
 * Core resolve as they do for an app.
 */
async function built(factory: string) {
  const folder = mkdtempSync(
    fileURLToPath(new URL("../node_modules/.tinker-module-", import.meta.url)),
  );
  folders.push(folder);
  writeFileSync(
    join(folder, "main.ts"),
    [
      `import { resource } from "@tinkered/core";`,
      `const zodMini = resource({ label: "module:zod/mini", factory: ${factory} });`,
      `Object.assign(globalThis, { zodMini });`,
    ].join("\n"),
  );

  const out = await build({
    root: folder,
    logLevel: "silent",
    build: { write: false, minify: true, rollupOptions: { input: join(folder, "main.ts") } },
  });
  const outputs = (Array.isArray(out) ? out : [out]).flatMap((one) =>
    "output" in one ? one.output : [],
  );
  return outputs.map((item) => (item.type === "chunk" ? item.code : "")).join("\n");
}

test("a lazy module that takes names keeps no export it did not name (ADR 0198)", async () => {
  const code = await built(
    `async () => { const { object, string } = await import("zod/mini"); return { object, string }; }`,
  );

  expect(code).toContain(named);
  expect(code).not.toContain(unnamed);
});

/** When this fails, the bundler now shakes the whole module handed on: read ADR 0198 again. */
test("a lazy module that hands on the whole module keeps every export", async () => {
  const code = await built(`() => import("zod/mini")`);

  expect(code).toContain(unnamed);
});
