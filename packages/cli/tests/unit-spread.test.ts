import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterAll, expect, test } from "vite-plus/test";

import { main } from "@/index";

/** This package's folder: an app links its `node_modules`, so it has `tsc`, `vp` and Core. */
const at = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url));

const folders: string[] = [];

afterAll(() => {
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});

const configs = {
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
};

/** Two sinks, the backends a route can write to. */
const sinks = [
  `import { data, resource } from "@tinkered/core";`,
  ``,
  `export type Sink = { ingest: (batch: string) => void };`,
  ``,
  `const local = data<string[]>({ label: "sink.local", initial: [] });`,
  `const remote = data<string[]>({ label: "sink.remote", initial: [] });`,
  ``,
  `export const browser = resource({`,
  `  label: "sink.browser",`,
  `  depends: { to: local.controller },`,
  `  factory: ({ to }): Sink => ({ ingest: (b) => to.update((l) => [...l, b]) }),`,
  `});`,
  `export const thread = resource({`,
  `  label: "sink.thread",`,
  `  depends: { to: remote.controller },`,
  `  factory: ({ to }): Sink => ({ ingest: (b) => to.update((l) => [...l, b]) }),`,
  `});`,
].join("\n");

/** A route made twice: the second is a spread copy of the first, with another sink (#91). */
const copied = [
  `import { capsule, operation } from "@tinkered/core";`,
  ``,
  `import { browser, thread } from "./sinks";`,
  ``,
  `export const route = operation({`,
  `  label: "ops.route",`,
  `  depends: { sink: browser },`,
  `  run: ({ sink }) => sink.ingest("b"),`,
  `});`,
  ``,
  `export const threadRoute = operation({`,
  `  ...route,`,
  `  label: "ops.threadRoute",`,
  `  depends: { ...route.depends, sink: thread },`,
  `});`,
  ``,
  `export const ops = capsule({ label: "ops", exports: { route, threadRoute } });`,
].join("\n");

/** The same need as a Strategy slot: one route, its sink a tag the cmd fills. */
const slotted = [
  `import { capsule, operation, tag, type Data } from "@tinkered/core";`,
  ``,
  `import type { Sink } from "./sinks";`,
  ``,
  `const sink = tag<Data.Built<Sink>>({ label: "ops.sink" });`,
  `const plain = { label: "ops.route" };`,
  ``,
  `export const route = operation({`,
  `  ...plain,`,
  `  depends: { sink: sink.required },`,
  `  run: ({ sink }) => sink.get().ingest("b"),`,
  `});`,
  ``,
  `export const ops = capsule({ label: "ops", config: { sink: sink.required }, exports: { route } });`,
].join("\n");

/** An app with these files, its `tinker.graph` written as the code is. */
function appOf(files: Record<string, string>) {
  const folder = mkdtempSync(join(tmpdir(), "tinker-unit-spread-"));
  folders.push(folder);
  symlinkSync(at("node_modules"), join(folder, "node_modules"));

  mkdirSync(join(folder, "src"));
  for (const [path, text] of Object.entries({ ...configs, ...files })) {
    writeFileSync(join(folder, path), text);
  }
  main(["graph", folder, "--write"], "/");
  return folder;
}

/** The head of each finding: path, line, rule id and what is there. */
const findings = (out: string) => out.split("\n").filter((line) => /^\S+:\d+ /.test(line));

test(
  "a unit with its dependency in a slot, and a plain spread, is no finding",
  { timeout: 60_000 },
  () => {
    const folder = appOf({ "src/sinks.ts": sinks, "src/ops.ts": slotted });

    const { code, out } = main(["check", folder], "/");

    expect(out).toContain("tinker check: OK\n");
    expect(code).toBe(0);
  },
);

test(
  "a unit made from a spread of another unit is one finding, with the slot recipe",
  { timeout: 60_000 },
  () => {
    const folder = appOf({ "src/sinks.ts": sinks, "src/ops.ts": copied });

    const { code, out } = main(["check", folder], "/");

    expect(code).toBe(1);
    expect(findings(out)).toEqual([
      "src/ops.ts:11 tinker/unit-spread `operation` made from a spread of `route`",
    ]);
    expect(out).toContain("  more: tinker skill load @tinkered/core#core/slots\n");
    expect(out).toContain("\ntinker check: graph failed.\n");
  },
);
