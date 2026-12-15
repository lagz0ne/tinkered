import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/** Read the installed package, including each alias and each linked workspace package. */
function installed(name: string): string {
  const file = new URL(`../node_modules/${name}/package.json`, import.meta.url);
  const { version } = JSON.parse(readFileSync(file, "utf8"));
  assert(typeof version === "string" && version, `Missing version for ${name}`);
  return version;
}

export const benchVersions = {
  tinker: installed("@tinkered/react"),
  core: installed("@tinkered/core"),
  react: installed("react"),
  reactDom: installed("react-dom"),
  zustand: installed("zustand"),
  jotai: installed("jotai"),
  legend2: installed("legend2"),
  legend3: installed("legend3"),
  preact: installed("@preact/signals-react"),
};
