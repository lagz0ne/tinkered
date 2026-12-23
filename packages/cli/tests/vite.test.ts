import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { build, resolveConfig } from "vite-plus";
import type { UserConfig } from "vite-plus";
import { afterAll, expect, test, vi } from "vitest";

import { pageGuard, tinker } from "@/vite";

const folders: string[] = [];

afterAll(() => {
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});

/** A page app: `index.html` loads `src/main.ts`, and these files sit beside it. */
function pageOf(files: Record<string, string>) {
  const folder = mkdtempSync(join(tmpdir(), "tinker-guard-"));
  folders.push(folder);
  const all = { "index.html": '<script type="module" src="./src/main.ts"></script>\n', ...files };
  for (const [path, text] of Object.entries(all)) {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), text);
  }

  return folder;
}

/**
 * Build the app with the guard: the page, or the server when `ssr` names its entry. Answer the
 * build error text, or undefined when it builds.
 */
async function buildPage(files: Record<string, string>, ssr?: string) {
  try {
    const root = pageOf(files);
    await build({ root, logLevel: "silent", plugins: [pageGuard()], build: { ssr } });
    return undefined;
  } catch (error) {
    return String(error);
  }
}

const server = `import { readFileSync } from "node:fs";\nexport const read = () => readFileSync("x");\n`;

test("a server file reached through a two-hop barrel stops the build at the barrel", async () => {
  const error = await buildPage({
    "src/main.ts": `import { read } from "./todo";\nconsole.log(read);\n`,
    "src/todo/index.ts": `export * from "./barrel";\n`,
    "src/todo/barrel.ts": `export * from "./db.server";\n`,
    "src/todo/db.server.ts": server,
  });

  expect(error).toContain(`page imports server code "./db.server" from src/todo/barrel.ts`);
});

test("a server build is not guarded: it may import server code", async () => {
  const error = await buildPage(
    {
      "src/main.ts": `import { read } from "./db.server";\nconsole.log(read);\n`,
      "src/db.server.ts": server,
    },
    "src/main.ts",
  );

  expect(error).toBeUndefined();
});

test("a runtime or backend package name stops the build", async () => {
  const names = [
    "node:fs",
    "bun:sqlite",
    "@tinkered/entry",
    "@tinkered/entry/server",
    "@tinkered/bun",
    "@tinkered/bun/sql",
  ];

  const errors = await Promise.all(
    names.map((name) =>
      buildPage({ "src/main.ts": `import * as m from "${name}";\nconsole.log(m);\n` }),
    ),
  );

  expect(errors.map((error) => error?.match(/page imports server code "[^"]+"/)?.[0])).toEqual(
    names.map((name) => `page imports server code "${name}"`),
  );
});

test("the client entry of @tinkered/bun builds", async () => {
  const error = await buildPage({
    "src/main.ts": `import { connect } from "@tinkered/bun/client";\nconsole.log(connect);\n`,
    "node_modules/@tinkered/bun/package.json": JSON.stringify({
      name: "@tinkered/bun",
      type: "module",
      exports: { "./client": "./client.js", "./sql": "./sql.js" },
    }),
    "node_modules/@tinkered/bun/client.js": `export const connect = () => "page";\n`,
  });

  expect(error).toBeUndefined();
});

test("a page that takes only types from a server file builds", async () => {
  const error = await buildPage({
    "src/main.ts": `import type { Row } from "./db.server";\nconst row: Row = { id: 1 };\nconsole.log(row);\n`,
    "src/db.server.ts": `${server}export type Row = { id: number };\n`,
  });

  expect(error).toBeUndefined();
});

/**
 * Runs `ask` as a Vite command does: in the app's folder, not in a Vitest run. A worker has no
 * folder of its own, so the test says which one it is.
 */
async function inApp<T>(app: string, env: Record<string, string>, ask: () => Promise<T> | T) {
  const before = { ...process.env };
  const cwd = vi.spyOn(process, "cwd").mockReturnValue(app);
  process.env = { ...before, VITEST: "", ...env };
  try {
    return await ask();
  } finally {
    cwd.mockRestore();
    process.env = before;
  }
}

const pageApp = (files: Record<string, string> = {}) =>
  realpathSync(
    pageOf({
      "tinker.json": JSON.stringify({ build: { page: "cmds/index.html", server: ["cmds/x.ts"] } }),
      "tsconfig.json": JSON.stringify({ compilerOptions: { paths: { "@/*": ["./src/*"] } } }),
      "cmds/index.html": '<script type="module" src="./page.ts"></script>\n',
      "cmds/page.ts": `import { now } from "@/clock";\nconsole.log(now);\n`,
      "src/clock.ts": `export const now = 1;\n`,
      ...files,
    }),
  );

test("tinker() gives a page its shared settings; the app's own win, one by one", async () => {
  const app = pageApp();
  const settings = (own: UserConfig, env = {}) =>
    inApp(app, env, () =>
      resolveConfig({ ...own, plugins: [tinker({ server: ["/rpc"] })] }, "serve"),
    );

  const shared = await settings({});
  expect(shared.root).toBe(join(app, "cmds"));
  expect(shared.resolve.tsconfigPaths).toBe(true);
  expect(shared.build).toMatchObject({ outDir: join(app, "dist/client"), emptyOutDir: true });
  expect(shared.server).toMatchObject({
    port: 5173,
    strictPort: true,
    proxy: { "/rpc": { target: "http://127.0.0.1:3001", ws: true } },
  });

  const own = await settings(
    { server: { strictPort: false }, build: { outDir: "out" } },
    { DEV_PORT: "81", API_PORT: "82" },
  );
  expect(own.build).toMatchObject({ outDir: "out", emptyOutDir: true });
  expect(own.server).toMatchObject({
    port: 81,
    strictPort: false,
    proxy: { "/rpc": { target: "http://127.0.0.1:82" } },
  });
});

test("tinker() builds the page, and stops one that holds server code or test code", async () => {
  const errorOf = (files: Record<string, string>) => {
    const app = pageApp(files);
    return inApp(app, {}, async () => {
      try {
        await build({ logLevel: "silent", plugins: [tinker()] });
        return existsSync(join(app, "dist/client/index.html")) ? "built" : "no page";
      } catch (error) {
        return String(error);
      }
    });
  };

  expect(await errorOf({})).toBe("built");
  expect(
    await errorOf({
      "cmds/page.ts": `import { now } from "@/clock.testing";\nconsole.log(now);\n`,
      "src/clock.testing.ts": `export const now = () => performance.now();\n`,
    }),
  ).toContain("test code in the page: src/clock.testing.ts");
  expect(
    await errorOf({
      "src/clock.ts": `export { now } from "./db.server";\n`,
      "src/db.server.ts": `export const now = 1;\n`,
    }),
  ).toContain(`page imports server code "./db.server" from ../src/clock.ts`);
});

test("tinker() does nothing in a Vitest run, and needs a page in tinker.json", async () => {
  const app = pageApp({ "tinker.json": "{}" });

  expect(await inApp(app, { VITEST: "true" }, () => tinker())).toEqual([]);
  await expect(inApp(app, {}, () => tinker())).rejects.toThrow(
    '`tinker()` needs `"build": { "page": "cmds/index.html" }`',
  );
});
