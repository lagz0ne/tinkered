// Reads the package as CommonJS text. Only the runner loads this: the
// TypeScript compiler in the worker's heap would slow each forced garbage
// collection of a test.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import ts from "typescript-api";

const OPTIONS = {
  module: ts.ModuleKind.CommonJS,
  target: ts.ScriptTarget.ES2024,
  esModuleInterop: true,
  isolatedModules: true,
  useDefineForClassFields: true,
};

const files = (dir) =>
  readdirSync(dir, { recursive: true })
    .filter((name) => name.endsWith(".ts") && !name.endsWith(".d.ts"))
    .map((name) => join(dir, name))
    .sort();

function transpile(fileName) {
  const text = readFileSync(fileName, "utf8")
    .replaceAll("import.meta.url", "__metaUrl")
    .replaceAll("import.meta.dirname", "__dirname");
  return ts.transpileModule(text, { fileName, compilerOptions: OPTIONS }).outputText;
}

/** Every module of `src` and `tests`, as CommonJS text, by path. */
export function readPackage(root) {
  const paths = [...files(join(root, "src")), ...files(join(root, "tests"))];
  return paths.map((path) => [path, transpile(path)]);
}
