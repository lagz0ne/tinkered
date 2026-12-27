import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterAll, expect, test } from "vitest";

import { main } from "@/index";

const folders: string[] = [];

afterAll(() => {
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});

function folder() {
  const path = mkdtempSync(join(tmpdir(), "engine-requests-"));
  folders.push(path);
  return path;
}

const at = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url));

/** Operations that use names, imports, members, calls and `{ name }` of other files. */
const files = {
  "package.json": JSON.stringify({ name: "app", private: true, type: "module" }),
  "tsconfig.json": JSON.stringify({ extends: at("base/tsconfig.json"), include: ["src"] }),
  "src/store.ts": `
    import { atom } from "@tinkered/core";
    export const names = atom<string[]>({ label: "names", value: [] });
    export const sizes = { small: 1, large: 2 };
    export { names as others };
  `,
  "lib/limits.ts": `
    export const more = (size: number) => ({ size, twice: size * 2 });
    export const least = more(1).twice;
  `,
  "src/rules.ts": `
    import { more } from "../lib/limits";
    import { sizes } from "./store";
    const { small } = sizes;
    class Limits extends Map<string, number> {
      most = Math.max(small, more(sizes.large).twice);
    }
    export const rule = { small, most: new Limits().most };
    export const fits = (name: string) => name.length < rule.most;
  `,
  "src/ops.ts": `
    import { operation } from "@tinkered/core";
    import { names, others, sizes } from "./store";
    import { more } from "../lib/limits";
    import { fits, rule } from "./rules";
    export const add = operation({
      label: "names.add",
      deps: { names },
      run: ({ names }, { input }: { input: string }) => {
        if (!fits(input)) return { kind: "long", most: rule.most } as const;
        names.update((all) => [...all, input]);
        const { size } = more(rule.most);
        return { kind: "added", size, small: sizes.small } as const;
      },
    });
    export const count = operation({
      label: "names.count",
      deps: { others },
      run: ({ others }) => others.get().length,
    });
  `,
};

/** What the graph asks the engine, by the count that the engine's API writes on its close. */
function requestsOfGraph(more: Record<string, string> = {}) {
  const [app, dumps] = [folder(), folder()];
  for (const name of ["src", "lib"]) mkdirSync(join(app, name));
  symlinkSync(at("node_modules"), join(app, "node_modules"));
  for (const [path, text] of Object.entries({ ...files, ...more })) {
    writeFileSync(join(app, path), text);
  }

  process.env.TS_API_TIMING_DIR = dumps;
  main(["graph", app], "/");
  delete process.env.TS_API_TIMING_DIR;

  const [dump = ""] = readdirSync(dumps);
  return JSON.parse(readFileSync(join(dumps, dump), "utf8")).timing.totals.requestCount;
}

/** Each request is a round trip, so more of them make each `tinker graph` slower (ADR 0190). */
test("the graph asks the engine for the names and types of files in batches", () => {
  expect(requestsOfGraph()).toBe(46);
});

/** The state lines need who changes each object. With no statement they have nothing to say. */
test("an app with no statement is not read for the state lines", () => {
  const changed = `
    const totals = { all: 0 };
    export const count = (sizes: { all: number }) => { totals.all = 1; sizes.all = 2; };
  `;

  expect(requestsOfGraph({ "src/totals.ts": changed })).toBe(49);
});
