import { spawnSync } from "node:child_process";
import { globSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";

import type { Check } from "./check";
import { configName, configOf } from "./config";
import { raise } from "./errors";
import { unitsOf } from "./graph";
import { linkingOf } from "./linked";
import type { Linking } from "./linked";
import { inNodeModules, withTypes } from "./typed";

export declare namespace Build {
  /** How a build ended: what it made, or why it stopped. */
  type Result = { ok: boolean; out: string; err: string };
  /** What the bundler gets, as JSON on its stdin: it runs on Bun, in its own process. */
  type Plan = {
    root: string;
    server: readonly string[];
    plugins: readonly string[];
    aot: boolean;
    tsconfig?: string;
    servers: readonly string[];
    opened: Readonly<Record<string, readonly string[]>>;
  };
}

/** The bundler's own file, beside this one: `.mjs` in the package, `.ts` in its source. */
const bundler = fileURLToPath(new URL(`./bundle${extname(import.meta.url)}`, import.meta.url));

/** `dist/pages.ts`: each file of the page, inside the binary, under its URL path. */
function pagesText(root: string) {
  const files = globSync("dist/client/**/*", { cwd: root, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name).slice(join(root, "dist/client").length))
    .map((path) => path.replaceAll("\\", "/"))
    .sort();
  return [
    `// Written by \`tinker build\` (ADR 0220): the page's files, inside the binary.`,
    `import { pagesOf } from "@tinkered/bun/pages";`,
    ``,
    ...files.map(
      (path, at) =>
        `import f${at} from ${JSON.stringify(`./client${path}`)} with { type: "file" };`,
    ),
    ``,
    `export const pages = pagesOf({`,
    ...files.map((path, at) => `  ${JSON.stringify(path)}: f${at},`),
    `});`,
    ``,
  ].join("\n");
}

/**
 * Runs a tool with its output shown as it comes: whether it ended well. A test may start a build:
 * `VITEST` is that run's own word, and would turn `tinker()` off.
 */
function runs(root: string, bin: string, args: readonly string[], input?: string) {
  const { status, error } = spawnSync(bin, args, {
    cwd: root,
    input,
    stdio: [input === undefined ? "ignore" : "pipe", "inherit", "inherit"],
    env: { ...process.env, NODE_ENV: "production", VITEST: undefined },
  });
  if (error) raise("MissingTool", { tool: bin, reason: error.message });
  return status === 0;
}

/**
 * The app's `vp`: the file in its package, not the one in `node_modules/.bin`, which pnpm makes a
 * shell script for Node. The page is made on Bun, as the rest of the app.
 */
const vpOf = (root: string) =>
  inNodeModules(root, "vite-plus/bin/vp") ??
  raise("MissingTool", { tool: "vp", reason: "`build.page` needs it; add vite-plus" });

/** One line per half, then what the graph put in, and what it left in full. */
function summary({ routes, keeps, left }: Linking.Of, { page }: { page?: string }) {
  const lines = [
    ...(page ? [`page    dist/client, inside the server`] : []),
    `server  dist/server`,
    `short   ${routes} calls in one run, ${keeps} answers kept: dist/linked.ts`,
    ...(left.length ? [`full    ${left.length} more, each with its reason: dist/linked.ts`] : []),
  ];
  return `${lines.join("\n")}\n`;
}

/**
 * `dist/tsconfig.json`: the app's own, with no content mapper. Bun checks the types before it makes
 * machine code, and in that check it starts no mapper: it stops with TS18068 (Bun 1.5.0). The app's
 * Bun plugins read those files, and `tinker check` checks their types.
 */
function unmapped(root: string) {
  if (!configOf(root).runExternalCode) return undefined;

  const path = join(root, "dist/tsconfig.json");
  writeFileSync(path, `${JSON.stringify({ extends: "../tsconfig.json", contentMappers: [] })}\n`);
  return path;
}

/** The `build` of `tinker.json`, for the command that needs it. */
export function buildOf(
  root: string,
  command: "build" | "dev",
): NonNullable<Check.Config["build"]> {
  const { build } = configOf(root);
  if (build?.server[0]) return build;
  const reason = `\`tinker ${command}\` needs \`"build": { "server": ["cmds/host.ts"] }\``;
  return raise("BadConfig", { path: configName, reason });
}

/**
 * Makes `dist/` (ADR 0220). The graph is read each time, so a shortcut is never stale. The files
 * the build writes stay in `dist/`, to read.
 * It reads the whole app new, with no fact of an earlier run (ADR 0224): a wrong fact here would
 * be a wrong answer in production.
 *
 * @throws `BadConfig` when `tinker.json` names no server.
 * @throws `MissingTool` when the app has no `vp`, or the machine no `bun`.
 */
export function buildApp(root: string): Build.Result {
  const build = buildOf(root, "build");
  const dist = join(root, "dist");
  const failed = (half: string) => ({ ok: false, out: "", err: `tinker build: ${half} failed.\n` });
  rmSync(dist, { recursive: true, force: true });
  mkdirSync(dist, { recursive: true });
  if (build.page && !runs(root, "bun", ["--bun", vpOf(root), "build"])) return failed("the page");

  const linking = linkingOf(withTypes(root, unitsOf));
  writeFileSync(join(dist, "linked.ts"), linking.text);
  writeFileSync(join(dist, "pages.ts"), pagesText(root));
  const plan: Build.Plan = {
    root,
    server: build.server,
    plugins: build.plugins ?? [],
    aot: build.aot ?? false,
    tsconfig: build.aot ? unmapped(root) : undefined,
    servers: linking.servers,
    opened: linking.opened,
  };
  if (!runs(root, "bun", [bundler], JSON.stringify(plan))) return failed("the server");
  return { ok: true, out: summary(linking, build), err: "" };
}
