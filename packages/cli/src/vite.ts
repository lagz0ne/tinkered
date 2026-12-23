import { dirname, join, relative } from "node:path";

import type { Plugin, UserConfig } from "vite-plus";

import { configName, configOf } from "./config";
import { ports } from "./dev-ports";
import { raise } from "./errors";
import { testCode } from "./test-code";

/**
 * Server code, by the name an import gives it or the file it resolves to (ADR 0160 decision 3).
 * `@tinkered/bun/client` is the one entry of `@tinkered/bun` a page may import.
 */
const serverCode = [
  /\.server\./,
  /^(?:bun|node):/,
  /^@tinkered\/entry(?:\/|$)/,
  /^@tinkered\/bun(?!\/client$)(?:\/|$)/,
];

/**
 * The page guard (ADR 0160): the page build stops at an import of server code, however deep
 * the re-export that reaches it. It runs only where the page is built, the client environment,
 * so a server build is not touched. `import type` is erased before any import resolves, so a
 * page may still take types from a server file.
 */
export function pageGuard(): Plugin {
  return {
    name: "tinker:page-guard",
    enforce: "pre",
    applyToEnvironment: (environment) => environment.config.consumer === "client",
    async resolveId(source, importer, options) {
      if (!importer) return null;
      const resolved = await this.resolve(source, importer, options);

      const isServer = (code: RegExp) =>
        code.test(source) || (resolved !== null && code.test(resolved.id));
      if (serverCode.some(isServer)) {
        const from = relative(this.environment.config.root, importer).replaceAll("\\", "/");
        this.error(`page imports server code "${source}" from ${from}`);
      }
      return resolved;
    },
  };
}

/** The page's settings: where it is, its names for folders, its output, and its server in dev. */
function settings(app: string, page: string, paths: readonly string[]) {
  const target = `http://127.0.0.1:${process.env.API_PORT ?? ports.server}`;
  return {
    root: join(app, dirname(page)),
    // `~/` and `@/`, as the app's tsconfig.json has them.
    resolve: { tsconfigPaths: true },
    build: { outDir: join(app, "dist/client"), emptyOutDir: true },
    server: {
      port: Number(process.env.DEV_PORT ?? ports.page),
      strictPort: true,
      proxy: Object.fromEntries(paths.map((path) => [path, { target, ws: true }])),
    },
  } satisfies UserConfig;
}

const isGroup = (value: unknown): value is object => typeof value === "object" && value !== null;

/** The settings the app did not give: Vite lets a plugin win, and here the app does. */
const lacking = (own: object, shared: object): object =>
  Object.fromEntries(
    Object.entries(shared).flatMap(([name, value]): [string, unknown][] => {
      const given: unknown = Reflect.get(own, name);
      if (given === undefined) return [[name, value]];
      return isGroup(given) && isGroup(value) ? [[name, lacking(given, value)]] : [];
    }),
  );

/** Stops a page build that holds test code. */
const noTests = (app: string): Plugin => ({
  name: "tinker:no-tests",
  generateBundle(_, bundle) {
    for (const chunk of Object.values(bundle)) {
      const ids = chunk.type === "chunk" ? chunk.moduleIds : [];
      const found = ids.find((id) => testCode.some((code) => code.test(id)));
      if (found) this.error(`test code in the page: ${relative(app, found)}`);
    }
  },
});

export declare namespace Page {
  /** `server` are the paths the app's server answers; in dev the page sends them there. */
  type Options = { readonly server?: readonly string[] };
}

/**
 * The page's half of a Tinker app (ADR 0220), for the `plugins` of its `vite.config.ts`: the
 * settings each app shares, and what a page may not hold. `build.page` in `tinker.json` says where
 * the page is. An app's own setting goes in its config, and wins.
 *
 * It does nothing in a Vitest run: a browser test may run the server in the page.
 *
 * @throws `BadConfig` when `tinker.json` names no page.
 */
export function tinker({ server = [] }: Page.Options = {}): Plugin[] {
  if (process.env.VITEST) return [];

  const app = process.cwd();
  const { build } = configOf(app);
  const reason = '`tinker()` needs `"build": { "page": "cmds/index.html" }`';
  const page = build?.page ?? raise("BadConfig", { path: configName, reason });
  const shared: Plugin = {
    name: "tinker:page",
    config: (own) => lacking(own, settings(app, page, server)),
  };
  return [pageGuard(), shared, noTests(app)];
}
