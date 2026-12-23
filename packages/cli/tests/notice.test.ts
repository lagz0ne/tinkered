import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterAll, expect, test } from "vitest";

import { main } from "@/index";

/** This package's folder: an app links its `node_modules`, with `tsc`, `vp` and Core. */
const at = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url));

const folders: string[] = [];

afterAll(() => {
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});

/** An app whose check is clean once its graph is written: one op, the lint gates. */
const files = {
  "package.json": JSON.stringify({ name: "app", private: true, type: "module" }),
  "tsconfig.json": JSON.stringify({
    extends: at("base/tsconfig.json"),
    compilerOptions: { target: "esnext", module: "esnext", moduleResolution: "bundler" },
    include: ["src"],
  }),
  "vite.config.ts": [
    `import { defineConfig } from "vite-plus";`,
    ``,
    `import { gates } from "${at("src/config.ts")}";`,
    ``,
    `export default defineConfig({`,
    `  lint: {`,
    `    ignorePatterns: ["node_modules/**"],`,
    `    options: { typeAware: true },`,
    `    overrides: [{ files: ["src/**"], rules: gates }],`,
    `  },`,
    `});`,
  ].join("\n"),
  "src/ops.ts": [
    `import { operation } from "@tinkered/core";`,
    ``,
    `export const ping = operation({ label: "ping", run: () => "pong" });`,
    ``,
  ].join("\n"),
};

/** The app, with its `tinker.graph` written by a run with no notice. */
const app = mkdtempSync(join(tmpdir(), "tinker-notice-app-"));
folders.push(app);
symlinkSync(at("node_modules"), join(app, "node_modules"));

for (const [path, text] of Object.entries(files)) {
  mkdirSync(dirname(join(app, path)), { recursive: true });
  writeFileSync(join(app, path), text);
}

main(["graph", app, "--write"], "/");

/** What `tinker graph` prints with no notice. */
const plain = main(["graph", app], "/").out;

/** The registry's answer: npm's latest is 0.39.0. */
const registry = `data:application/json,${encodeURIComponent(JSON.stringify({ version: "0.39.0" }))}`;

const now = Date.UTC(2026, 11, 2);

/** A cache folder (`XDG_CACHE_HOME`) whose `tinker/latest.json` holds this text, or no file. */
function cacheHome(text?: string) {
  const home = mkdtempSync(join(tmpdir(), "tinker-notice-cache-"));
  folders.push(home);
  if (text === undefined) return home;

  mkdirSync(join(home, "tinker"));
  writeFileSync(join(home, "tinker", "latest.json"), text);
  return home;
}

/** A run of the 0.37.0 CLI that reads its cache from `home`. */
const selfAt = (home: string, env: Record<string, string> = {}) => ({
  version: "0.37.0",
  env: { XDG_CACHE_HOME: home, ...env },
  registry,
  now,
});

const newer = JSON.stringify({ version: "0.38.0", checkedAt: now });

const notice =
  "tinker 0.38.0 is out; this is 0.37.0.\n" +
  "Run: tinker upgrade (notes: https://github.com/lagz0ne/tinkered/releases/tag/v0.38.0)\n";

test(
  "a cached newer version prints two lines above the last block; tinker check: OK stays last",
  { timeout: 120_000 },
  () => {
    const home = cacheHome(newer);

    const { code, out } = main(["check", app], "/", selfAt(home));

    expect(out).toMatch(
      /^tinker 0\.38\.0 is out; this is 0\.37\.0\.\nRun: tinker upgrade .*\n\nran: /,
    );
    expect(out.startsWith(`${notice}\n`)).toBe(true);
    expect(out.endsWith("\ntinker check: OK\n")).toBe(true);
    expect(code).toBe(0);
  },
);

test("a cache that names this version prints no notice", { timeout: 60_000 }, () => {
  const home = cacheHome(JSON.stringify({ version: "0.37.0", checkedAt: now }));

  const { out } = main(["graph", app], "/", selfAt(home));

  expect(out).toBe(plain);
});

test("CI or NO_UPDATE_NOTIFIER turns the notice off", { timeout: 60_000 }, () => {
  const home = cacheHome(newer);

  const ci = main(["graph", app], "/", selfAt(home, { CI: "1" }));
  const asked = main(["graph", app], "/", selfAt(home, { NO_UPDATE_NOTIFIER: "1" }));

  expect([ci.out, asked.out]).toEqual([plain, plain]);
  expect([ci.fetch, asked.fetch]).toEqual([undefined, undefined]);
});

test("--json output has no notice", { timeout: 60_000 }, () => {
  const home = cacheHome(newer);

  const { out } = main(["pins", app, "--json"], "/", selfAt(home));

  expect(out).toBe('{"kind":"untested"}\n');
});

test("a bad cache prints no notice", { timeout: 60_000 }, async () => {
  const home = cacheHome("{ not json");

  const { out, fetch } = main(["graph", app], "/", selfAt(home));
  await fetch?.done;

  expect(out).toBe(plain);
});

test(
  "a cache older than a day starts a fetch that writes npm's latest version",
  { timeout: 60_000 },
  async () => {
    const home = cacheHome(JSON.stringify({ version: "0.38.0", checkedAt: now - 2 * 86_400_000 }));

    const { fetch } = main(["graph", app], "/", selfAt(home));
    expect(fetch).toEqual({ done: expect.any(Promise), drop: expect.any(Function) });
    await fetch?.done;

    expect(JSON.parse(readFileSync(join(home, "tinker", "latest.json"), "utf8"))).toEqual({
      version: "0.39.0",
      checkedAt: now,
    });
  },
);

test("a failed fetch writes no cache and prints nothing", { timeout: 60_000 }, async () => {
  const home = cacheHome();

  const { out, fetch } = main(["graph", app], "/", {
    ...selfAt(home),
    registry: "http://127.0.0.1:9/latest",
  });
  await fetch?.done;

  expect(out).toBe(plain);
  expect(existsSync(join(home, "tinker", "latest.json"))).toBe(false);
});

test("a help call or a wrong call prints no notice and starts no fetch", () => {
  const home = cacheHome(JSON.stringify({ version: "0.38.0", checkedAt: now - 2 * 86_400_000 }));
  const calls = [
    ["check", "--help"],
    ["help", "pins"],
    ["pins", app, "--since"],
    ["graph", "-x"],
  ];

  const results = calls.map((argv) => main(argv, "/", selfAt(home)));

  expect(results.map(({ fetch }) => fetch)).toEqual([undefined, undefined, undefined, undefined]);
  expect(results.filter(({ out, err }) => `${out}${err}`.includes(" is out;"))).toEqual([]);
  expect(results.map(({ code }) => code)).toEqual([0, 0, 2, 2]);
});
