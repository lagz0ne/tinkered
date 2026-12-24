import { spawnSync } from "node:child_process";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { loadConfigFromFile } from "vite-plus";

// The lint run of `tinker check`: the app's own config with the preset over it. It stands beside
// the app's vite.config for a moment, as globs count from there.
const [vp = "vp", overrides = "[]"] = process.argv.slice(2);
const root = process.cwd();
const loaded = await loadConfigFromFile({ command: "serve", mode: "test" }, undefined, root);
const at = join(root, `.tinker-lint-${process.pid}.json`);
const specifier = fileURLToPath(new URL("../lint/index.mjs", import.meta.url));

const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const plugins = ["eslint", "typescript", "unicorn", "oxc", "import", "react", "node", "vitest"];
const lint = { ...loaded?.config.lint };

const others = listOf(lint.jsPlugins).filter(
  (each) => !JSON.stringify(each).includes("@tinkered/cli/lint"),
);

const config = {
  ...lint,
  plugins: [...new Set([...listOf(lint.plugins), ...plugins])],
  jsPlugins: [...others, { name: "tinker", specifier }],
  options: { ...lint.options, typeAware: true, typeCheck: false },
  // With no pattern of the app's own, the lint would walk into its packages.
  ignorePatterns: [...listOf(lint.ignorePatterns), "**/node_modules/**"],
  overrides: [...listOf(lint.overrides), ...JSON.parse(overrides)],
};

writeFileSync(at, JSON.stringify(config));

try {
  const done = spawnSync(vp, ["lint", "-c", at, "--format", "json"], {
    cwd: root,
    stdio: "inherit",
  });
  process.exitCode = done.status ?? 1;
} finally {
  rmSync(at, { force: true });
}
