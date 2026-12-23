import { createRequire } from "node:module";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const ofPackage = createRequire(join(process.cwd(), "package.json"));

/**
 * Stryker's own Vitest runner, of the package whose mutants run. It is a file of its own: Core's
 * build reads each script that may load Core for the names it must not rename.
 */
export const { strykerPlugins, strykerValidationSchema } = await import(
  pathToFileURL(ofPackage.resolve("@stryker-mutator/vitest-runner"))
);
