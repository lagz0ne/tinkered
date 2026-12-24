import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import type { BunPlugin } from "bun";

import type { Build } from "./build";
import { tinkerPlugin } from "./bun-plugin";
import { testCode } from "./test-code";

// The server half of `tinker build` (ADR 0220). It is its own program: `Bun.build` runs on Bun
// alone, and the CLI may run on Node. The plan comes on stdin.

/** The app's own Bun plugins: the default export of each file `build.plugins` names. */
async function pluginsOf({ root, plugins }: Build.Plan) {
  const loaded = plugins.map(async (path): Promise<BunPlugin> => {
    const { default: plugin } = await import(pathToFileURL(join(root, path)).href);
    return plugin;
  });
  return Promise.all(loaded);
}

/** Makes `dist/server`; the messages to print when it could not. */
async function bundle(plan: Build.Plan): Promise<string[]> {
  const { root, server } = plan;
  const made = await Bun.build({
    entrypoints: server.map((path) => join(root, path)),
    // The binary runs in any folder: a `bunfig.toml` there is for `bun`, not for it.
    compile: { outfile: join(root, "dist/server"), autoloadBunfig: false },
    format: "esm",
    bytecode: true,
    minify: true,
    sourcemap: "linked",
    metafile: true,
    define: { "process.env.NODE_ENV": '"production"' },
    plugins: [tinkerPlugin(plan, (path) => readFileSync(path, "utf8")), ...(await pluginsOf(plan))],
    throw: false,
  });
  if (!made.success) return made.logs.map(String);

  const inputs = Object.keys(made.metafile?.inputs ?? {});
  writeFileSync(join(root, "dist/meta.json"), JSON.stringify(made.metafile, null, 2));
  return inputs
    .filter((path) => testCode.some((code) => code.test(path)))
    .map((path) => `test code in the server: ${path}`);
}

const plan: Build.Plan = JSON.parse(readFileSync(0, "utf8"));
const faults = await bundle(plan);
for (const fault of faults) console.error(fault);
process.exit(faults.length ? 1 : 0);
