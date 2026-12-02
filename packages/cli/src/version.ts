import { readFileSync } from "node:fs";

/** A version as the packages write it: three numbers, `0.36.12`. */
const versionShape = /^(\d+)\.(\d+)\.(\d+)$/;

/** Whether a text is a version as the packages write it. */
export const isVersion = (text: string) => versionShape.test(text);

/** The three numbers of a version; none for another shape, which sorts first. */
const partsOf = (version: string) => versionShape.exec(version)?.slice(1).map(Number) ?? [];

/** Which version comes first: below 0 when `a` does, 0 when both are one version. */
export function compared(a: string, b: string) {
  const left = partsOf(a);
  const right = partsOf(b);
  const at = left.findIndex((part, index) => part !== right[index]);
  return at === -1 ? left.length - right.length : (left[at] ?? 0) - (right[at] ?? 0);
}

/** The CLI's own version: what its `package.json` says. */
export function cliVersion(): string {
  const text = readFileSync(new URL("../package.json", import.meta.url), "utf8");
  const { version } = JSON.parse(text) as { version: string };
  return version;
}
