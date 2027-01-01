import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterAll, expect, test } from "vitest";

import { main } from "@/index";

/** This package's folder: an app links its `node_modules`, so it has `tsc`, `vp` and Core. */
const at = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url));

const folders: string[] = [];

afterAll(() => {
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});

const configs = {
  "package.json": JSON.stringify({
    name: "app",
    private: true,
    type: "module",
    dependencies: { "@easel/world": "1.0.0" },
    intent: { skills: ["@easel/*"] },
  }),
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

/** A package from npm: a marker's type, and a skill with the fix of its own rule. */
const world = {
  "package.json": JSON.stringify({
    name: "@easel/world",
    version: "1.0.0",
    types: "index.d.ts",
    keywords: ["tanstack-intent"],
    repository: { type: "git", url: "git+https://github.com/easel/world.git" },
  }),
  "index.d.ts": [
    `import type { Tag } from "@tinkered/core";`,
    ``,
    `export type Move = { table: string; to: string };`,
    `export declare const move: Tag.Marker<Move, "operation">;`,
  ].join("\n"),
  "skills/world/SKILL.md": [
    "---",
    "name: world",
    "description: Use when a check prints world/step.",
    "---",
    "",
    "## Common mistakes",
    "",
    "### HIGH: a move to a state the table lacks [world/step]",
    "",
    "Right: name a state of the table in `to`.",
    "",
  ].join("\n"),
};

/**
 * The package's command, as npm links it into `.bin`. It reads only `tinker.graph`. Each run
 * adds its name to `ran.txt`, so a test sees which stages ran.
 */
const command = (name: string) =>
  [
    `#!/usr/bin/env node`,
    `const { appendFileSync, readFileSync } = require("node:fs");`,
    ``,
    `appendFileSync("ran.txt", "${name}\\n");`,
    `const lines = readFileSync("tinker.graph", "utf8").split("\\n");`,
    `const lost = lines.flatMap((line, index) =>`,
    `  /^mark \\S+ @easel\\/world#move .*to\\{lost\\}/.test(line)`,
    `    ? [\`tinker.graph:\${index + 1} world/step \\\`\${line.split(" ")[1]}\\\` moves to \\\`lost\\\`\`]`,
    `    : [],`,
    `);`,
    `console.log("table queue: read");`,
    `console.log(lost.join("\\n"));`,
    `process.exit(lost.length ? 1 : 0);`,
  ].join("\n");

/** A command that fails and prints these lines. */
const broken = (lines: readonly string[]) =>
  [
    `#!/usr/bin/env node`,
    `console.log(${JSON.stringify(lines.join("\n"))});`,
    `process.exit(3);`,
  ].join("\n");

const ops = (to: string) =>
  [
    `import { move } from "@easel/world";`,
    `import { capsule, operation } from "@tinkered/core";`,
    ``,
    `const extend = operation({`,
    `  label: "queue.extend",`,
    `  tags: [move({ table: "queue", to: "${to}" })],`,
    `  run: () => "kept",`,
    `});`,
    ``,
    `export const queue = capsule({ label: "queue", exports: { extend } });`,
  ].join("\n");

/** An app's own files, then the commands that its `node_modules/.bin` holds, by name. */
type App = { files: Record<string, string>; bins?: Record<string, string> };

/** The app's `node_modules`: this package's, with `@easel/world` and its commands beside. */
function modulesOf(folder: string, bins: Record<string, string>) {
  mkdirSync(join(folder, "node_modules/.bin"), { recursive: true });
  for (const name of readdirSync(at("node_modules"))) {
    if (name === ".bin" || name === ".vite-temp") continue;
    symlinkSync(at(`node_modules/${name}`), join(folder, "node_modules", name));
  }
  for (const name of readdirSync(at("node_modules/.bin"))) {
    symlinkSync(at(`node_modules/.bin/${name}`), join(folder, "node_modules/.bin", name));
  }
  for (const [name, text] of Object.entries(bins)) {
    writeFileSync(join(folder, "node_modules/.bin", name), text);
    chmodSync(join(folder, "node_modules/.bin", name), 0o755);
  }
}

/** An app whose `tinker.graph` is written, so each of Tinker's own stages is clean. */
function appOf({ files, bins = {} }: App) {
  const folder = mkdtempSync(join(tmpdir(), "tinker-outside-"));
  folders.push(folder);
  modulesOf(folder, bins);

  const packaged = Object.entries(world).map(
    ([path, text]) => [`node_modules/@easel/world/${path}`, text] as const,
  );
  for (const [path, text] of [...Object.entries({ ...configs, ...files }), ...packaged]) {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), text);
  }
  main(["graph", folder, "--write"], "/");
  return folder;
}

const stages = (names: unknown) => JSON.stringify({ stages: names });

const ranIn = (folder: string) =>
  existsSync(join(folder, "ran.txt")) ? readFileSync(join(folder, "ran.txt"), "utf8") : "";

test(
  "each stage that tinker.json names runs after Tinker's own, in the order of the list",
  { timeout: 60_000 },
  () => {
    const folder = appOf({
      files: { "src/ops.ts": ops("kept"), "tinker.json": stages(["easel-world", "easel-two"]) },
      bins: { "easel-world": command("easel-world"), "easel-two": command("easel-two") },
    });

    const { code, out } = main(["check", folder], "/");

    const [ran = "", last] = out.split("\n").slice(-3);
    expect(ran).toMatch(
      /^ran: bun check, .*graph \(1 operation, 0 views, 1 mark\), easel-world, easel-two$/,
    );
    expect(last).toBe("tinker check: OK");
    expect(code).toBe(0);
    expect(ranIn(folder)).toBe("easel-world\neasel-two\n");
  },
);

test(
  "a stage's finding fails the check by the stage's name, with the fix of its skill, and no later stage runs",
  { timeout: 60_000 },
  () => {
    const folder = appOf({
      files: { "src/ops.ts": ops("lost"), "tinker.json": stages(["easel-world", "easel-two"]) },
      bins: { "easel-world": command("easel-world"), "easel-two": command("easel-two") },
    });

    expect(main(["check", folder], "/")).toEqual({
      code: 1,
      out: [
        "tinker.graph:4 world/step `queue.extend` moves to `lost`",
        "  Right: name a state of the table in `to`.",
        "  more: tinker skill load @easel/world#world",
        "",
        "ran: bun check, lint, rules (1 files), graph (1 operation, 0 views, 1 mark), easel-world (1 finding)",
        "skipped: easel-two",
        "tinker check: easel-world failed.",
        "Next: fix each finding, then run `tinker check` again.",
        "",
      ].join("\n"),
      err: "",
    });
    expect(ranIn(folder)).toBe("easel-world\n");
  },
);

test(
  "no stage from outside runs when one of Tinker's own stages fails",
  { timeout: 60_000 },
  () => {
    const folder = appOf({
      files: { "src/ops.ts": ops("kept"), "tinker.json": stages(["easel-world"]) },
      bins: { "easel-world": command("easel-world") },
    });
    writeFileSync(join(folder, "src/ops.ts"), ops("lost"));

    const { code, out } = main(["check", folder], "/");

    expect(out).toContain("\ntinker check: graph failed.\n");
    expect(code).toBe(1);
    expect(ranIn(folder)).toBe("");
  },
);

test(
  "a stage that fails and names no finding of its own stops the run with all it said",
  { timeout: 60_000 },
  () => {
    const said = ["cannot read the table", "src/ops.ts:4 tinker/plain not a rule of this stage"];
    const folder = appOf({
      files: { "src/ops.ts": ops("kept"), "tinker.json": stages(["easel-world"]) },
      bins: { "easel-world": broken(said) },
    });

    expect(main(["check", folder], "/")).toEqual({
      code: 2,
      out: "",
      err: `tinker check: easel-world failed and named no file:\n${said.join("\n")}\n`,
    });
  },
);

test(
  "a stage with no command in node_modules/.bin stops the run, by name",
  { timeout: 60_000 },
  () => {
    const folder = appOf({
      files: { "src/ops.ts": ops("kept"), "tinker.json": stages(["easel-world"]) },
    });

    expect(main(["check", folder], "/")).toEqual({
      code: 2,
      out: "",
      err: "tinker check: no easel-world: `stages` in tinker.json names it; add its package\n",
    });
  },
);

test("`stages` is a list of command names: no path, no flag, no shell line", () => {
  const bad = "tinker.json: `stages` is a list of command names, such as `easel-world`\n";

  for (const names of ["easel-world", ["bin/easel-world"], ["easel-world --fast"], [""], [1]]) {
    const folder = mkdtempSync(join(tmpdir(), "tinker-outside-"));
    folders.push(folder);
    writeFileSync(join(folder, "tinker.json"), stages(names));

    expect(main(["check", folder], "/")).toEqual({ code: 2, out: "", err: bad });
  }
});

test(
  "--no-tests stops after the graph: the tests and each stage from outside are skipped, and it is no OK (#104)",
  { timeout: 60_000 },
  () => {
    const folder = appOf({
      files: {
        "src/ops.ts": ops("kept"),
        "tinker.json": JSON.stringify({ tests: "echo tests >> ran.txt", stages: ["easel-world"] }),
      },
      bins: { "easel-world": command("easel-world") },
    });

    const { code, out } = main(["check", folder, "--no-tests"], "/");

    const [ran = "", skipped, last] = out.split("\n").slice(-5);
    expect(ran).toMatch(/^ran: bun check, .*graph \(1 operation, 0 views, 1 mark\)$/);
    expect(skipped).toBe("skipped: tests, exits, effects, easel-world (--no-tests)");
    expect(last).toBe("tinker check: stopped before the tests (--no-tests). This is no OK.");
    expect(out).not.toContain("tinker check: OK");
    expect(code).toBe(0);
    expect(ranIn(folder)).toBe("");
  },
);

test(
  "--no-tests still fails on a finding of the rules, with its fix (#104)",
  { timeout: 60_000 },
  () => {
    const folder = appOf({
      files: {
        "src/ops.ts": `${ops("kept")}\nexport function shout() {}\n`,
        "tinker.json": JSON.stringify({ tests: "echo tests >> ran.txt" }),
      },
    });

    const { code, out } = main(["check", folder, "--no-tests"], "/");

    expect(out).toContain("tinker/plain");
    expect(out).toContain("tinker check: rules failed");
    expect(code).toBe(1);
    expect(ranIn(folder)).toBe("");
  },
);
