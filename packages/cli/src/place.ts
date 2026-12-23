import { relative } from "node:path";

import type { Symbol as TsSymbol } from "typescript-api/sync";

import { once } from "./typed";

/**
 * The package of a file under `node_modules`: `@easel/world`, or `zod`. The graph asks it of the
 * file of each name in the code, and those are few files.
 */
export const packageOf = once(
  (file: string) =>
    /[/\\]node_modules[/\\]((?:@[^/\\]+[/\\])?[^/\\]+)[/\\](?!.*[/\\]node_modules[/\\])/.exec(
      file,
    )?.[1],
);

/** A package's name, or a file's path from the app's root. */
const whereOf = (root: string, file: string) =>
  (packageOf(file) ?? relative(root, file)).replaceAll("\\", "/");

/**
 * Where a symbol is declared, and its name there: `@easel/world#move` for one of a package,
 * `src/marks.ts#state` for one of the app. It names what has no label in the code: a marker, a
 * bare `rpc` or `remoteData` const.
 */
export function placeOf(root: string, symbol: TsSymbol | undefined) {
  const [declared] = symbol?.declarations ?? [];
  return symbol && declared && `${whereOf(root, declared.path)}#${symbol.name}`;
}

/** Where a package declares a symbol, and its name there. None for a symbol of the app's code. */
export function packagePlace(symbol: TsSymbol | undefined) {
  const [declared] = symbol?.declarations ?? [];
  const shipped = declared && packageOf(declared.path);
  return symbol && shipped && `${shipped}#${symbol.name}`;
}
