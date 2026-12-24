import { mkdir, rm } from "node:fs/promises";

import type { VendorUrls } from "./vendor-urls";

/**
 * Before `vp build` and `vp dev`: writes the modules the play preview loads through its import
 * map into public/assets/vendor, and the in-browser compiler beside them. Vite copies public/
 * into dist/client, so the binary serves them as it serves the page.
 * - Each name has a hash of its content, as Vite's own assets have: a browser and the CDN keep the
 *   file, and an edit in Play asks the server for nothing.
 * - One React and one Core for the user's code, @tinkered/react and devtools: both stay bare.
 * - React is CommonJS: each entry names its exports, so `import { useState }` works.
 */
const site = new URL("../", import.meta.url).pathname;
const folder = "/assets/vendor";
const out = `${site}public${folder}`;
const entries = `${site}node_modules/.cache/vendor`;

await rm(out, { recursive: true, force: true });
await mkdir(entries, { recursive: true });

/** `import M from spec; export default M; export const { a, b } = M;` for a CommonJS module. */
const named = async (spec: string) => {
  const keys = Object.keys(await import(spec)).filter(
    (k) => k !== "default" && k !== "__esModule" && /^[A-Za-z_$][\w$]*$/.test(k),
  );
  return `import M from "${spec}"; export default M; export const { ${keys.join(", ")} } = M;`;
};

const modules = [
  { name: "core", from: "export * from '@tinkered/core';", external: [] },
  {
    name: "tinker-react",
    from: "export * from '@tinkered/react';",
    external: ["react", "@tinkered/core"],
  },
  {
    name: "devtools",
    from: "export * from '@tinkered/devtools';",
    external: ["@tinkered/core"],
  },
  { name: "zod", from: "export * from 'zod';", external: [] },
  { name: "zod-mini", from: "export * from 'zod/mini';", external: [] },
  { name: "react", from: await named("react"), external: [] },
  { name: "react-jsx-runtime", from: await named("react/jsx-runtime"), external: [] },
  { name: "react-dom", from: await named("react-dom"), external: ["react"] },
  {
    name: "react-dom-client",
    from: await named("react-dom/client"),
    external: ["react", "react-dom"],
  },
];

const urls: Record<string, string> = {};

/** Writes one file under its hashed name. */
const keep = async (name: string, ext: string, bytes: ArrayBuffer) => {
  urls[name] = `${folder}/${name}-${Bun.hash(bytes).toString(36)}.${ext}`;
  await Bun.write(`${site}public${urls[name]}`, bytes);
};

for (const { name, from, external } of modules) {
  // Only the exact name stays bare: Bun's own `external` would keep `react-dom/client` out too.
  const bare: Bun.BunPlugin = {
    name: "bare",
    setup: (build) => {
      build.onResolve({ filter: /^[@\w]/ }, (args) =>
        external.includes(args.path) ? { path: args.path, external: true } : undefined,
      );
    },
  };
  const entry = `${entries}/${name}.js`;
  await Bun.write(entry, from);
  const built = await Bun.build({
    entrypoints: [entry],
    format: "esm",
    target: "browser",
    plugins: [bare],
    minify: true,
    define: { "process.env.NODE_ENV": '"production"' },
  });
  const [file] = built.outputs;
  if (!built.success || !file) throw new AggregateError(built.logs, `vendor ${name} failed`);

  await keep(name, "js", await file.arrayBuffer());
}

// The wasm binary must be the version of the esbuild-wasm the page bundles, or esbuild refuses
// to start ("Host version X does not match binary version Y").
const wasm = Bun.file(Bun.resolveSync("esbuild-wasm/esbuild.wasm", site));
const host = (await import("esbuild-wasm/package.json")).version as string;

const embedded = Buffer.from(await wasm.arrayBuffer())
  .toString("latin1")
  .match(/0\.\d+\.\d+/)?.[0];

if (embedded !== host) throw new Error(`esbuild.wasm is ${embedded}, esbuild-wasm is ${host}`);
// `.bin`, because Cloudflare keeps files by their extension and `.wasm` is not on its list. The
// server still says `application/wasm`, so the browser compiles it while it loads.
await keep("esbuild", "bin", await wasm.arrayBuffer());
await Bun.write(`${entries}/urls.json`, JSON.stringify(urls satisfies VendorUrls, null, 2));

console.log(`vendor: ${modules.length} modules and esbuild.wasm ${host}`);
