import { extname, join } from "node:path";

import type { BunPlugin, Loader } from "bun";

import type { Build } from "./build";

/** The parts of a plan that say what the code gets that its files do not hold. */
type Joined = Pick<Build.Plan, "root" | "servers" | "opened">;

/** A source file's loader: its extension, as `.tsx`. */
const loaderOf = (path: string) => extname(path).slice(1) as Loader;

/** Text as a pattern that is that text alone. */
const literal = (text: string) => text.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);

/**
 * What a Tinker app gets when Bun loads it (ADR 0220). The app's code stays as it is:
 *
 * - a file that serves the rpc takes `createScope` from `dist/linked.ts`;
 * - `@tinkered/bun/pages` holds the page's files;
 * - a file whose private operations are linked exports them, inside the bundle alone.
 */
export function tinkerPlugin(
  { root, servers, opened }: Joined,
  read: (path: string) => string,
): BunPlugin {
  const from = new Set(servers.map((path) => join(root, path)));
  const files = new Map(Object.entries(opened).map(([path, names]) => [join(root, path), names]));
  const pages = join(root, "dist/pages.ts");
  return {
    name: "tinker",
    setup(build) {
      build.onResolve({ filter: /^@tinkered\/core$/ }, ({ importer }) =>
        from.has(importer) ? { path: join(root, "dist/linked.ts") } : undefined,
      );
      build.onResolve({ filter: /^@tinkered\/bun\/pages$/ }, ({ importer }) =>
        importer === pages ? undefined : { path: pages },
      );

      if (!files.size) return;
      const filter = new RegExp(`(?:${[...files.keys()].map(literal).join("|")})$`);
      build.onLoad({ filter }, ({ path }) => ({
        loader: loaderOf(path),
        contents: `${read(path)}\nexport { ${files.get(path)?.join(", ")} };\n`,
      }));
    },
  };
}
