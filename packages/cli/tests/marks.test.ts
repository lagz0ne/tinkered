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

/** This package's folder: an app links its `node_modules`, so it has `tsc`, `vp` and Core. */
const at = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url));

const folders: string[] = [];

afterAll(() => {
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});

const configs = {
  "package.json": JSON.stringify({ name: "app", private: true, type: "module" }),
  "tsconfig.json": JSON.stringify({
    extends: at("base/tsconfig.json"),
    compilerOptions: { target: "esnext", module: "esnext", moduleResolution: "bundler" },
    include: ["src"],
  }),
  "vite.config.ts": [
    `import { defineConfig } from "vite-plus";`,
    ``,
    `import { gates } from "${at("src/config.ts")}";`,
    ``,
    `export default defineConfig({`,
    `  lint: {`,
    `    ignorePatterns: ["node_modules/**"],`,
    `    options: { typeAware: true },`,
    `    overrides: [{ files: ["src/**"], rules: gates }],`,
    `  },`,
    `});`,
  ].join("\n"),
};

/** A package from npm, as an app has it: a marker's type, and no code the CLI can read. */
const world = {
  "package.json": JSON.stringify({ name: "@easel/world", version: "1.0.0", types: "index.d.ts" }),
  "index.d.ts": [
    `import type { Tag } from "@tinkered/core";`,
    ``,
    `export type Move = { table: string; from: readonly string[]; to: string };`,
    `export declare const move: Tag.Marker<Move, "operation">;`,
  ].join("\n"),
};

/** The app's own marker, for its cells, and a plain tag. */
const marks = [
  `import { tag } from "@tinkered/core";`,
  ``,
  `export const state = tag<string, "data">({ label: "queue.state", on: ["data"] });`,
  `export const note = tag<string>({ label: "queue.note" });`,
].join("\n");

const ops = (to: string) =>
  [
    `import { move } from "@easel/world";`,
    `import { capsule, data, operation } from "@tinkered/core";`,
    ``,
    `import { note, state } from "./marks";`,
    ``,
    `const requests = data({ label: "queue.requests", initial: 0, tags: [state("waiting")] });`,
    ``,
    `const extend = operation({`,
    `  label: "queue.extend",`,
    `  tags: [move({ table: "queue", from: ["claimed", "asked"], to: "${to}" }), note("plain")],`,
    `  run: () => "kept",`,
    `});`,
    ``,
    `export const queue = capsule({ label: "queue", exports: { extend, requests } });`,
  ].join("\n");

/** One marker twice on a unit, in a list in the list, with each kind of value. */
const kinds = [
  `import { operation, tag } from "@tinkered/core";`,
  ``,
  `type Fact = { count: number; open: boolean; text: string; at: number; late: number };`,
  `const fact = tag<Fact, "operation">({ label: "kinds.fact", on: ["operation"] });`,
  `const late = 1 + 1;`,
  ``,
  `export const op = operation({`,
  `  label: "kinds.op",`,
  `  tags: [`,
  `    [fact({ count: 4, open: false, text: "one", at: 2, late })],`,
  `    fact({ count: 3, open: true, text: "two words", at: late, late }),`,
  `  ],`,
  `  run: () => 1,`,
  `});`,
].join("\n");

/** The shapes of a real move table: an object in an object, a list of objects, a shared guard. */
const nested = [
  `import { operation, tag } from "@tinkered/core";`,
  ``,
  `type Guard = { status?: readonly string[]; live?: boolean; holder?: true };`,
  `type Move = { actor: string; from: Guard | readonly Guard[]; set: Record<string, string> };`,
  `const move = tag<Move, "operation">({ label: "nested.move", on: ["operation"] });`,
  `const holder = { status: ["open"], holder: true } as const;`,
  ``,
  `export const edit = operation({`,
  `  label: "nested.edit",`,
  `  tags: [`,
  `    move({`,
  `      actor: "viewer",`,
  `      from: [{ status: ["open", "asking"], live: false }, { status: ["person"] }],`,
  `      set: { status: "open", tries: "zero" } as const,`,
  `    }),`,
  `  ],`,
  `  run: () => 1,`,
  `});`,
  ``,
  `export const extend = operation({`,
  `  label: "nested.extend",`,
  `  tags: [move({ actor: "agent", from: holder, set: {} })],`,
  `  run: () => 1,`,
  `});`,
].join("\n");

/**
 * An app with these files. Its `node_modules` is this package's, with `@easel/world` beside, but
 * with no `.vite-temp`: the lint would walk into it, and see the short-lived files of other tests.
 */
function appOf(files: Record<string, string>) {
  const folder = mkdtempSync(join(tmpdir(), "tinker-marks-"));
  folders.push(folder);

  mkdirSync(join(folder, "node_modules/@easel/world"), { recursive: true });
  for (const name of readdirSync(at("node_modules"))) {
    if (name === ".vite-temp") continue;
    symlinkSync(at(`node_modules/${name}`), join(folder, "node_modules", name));
  }
  for (const [path, text] of Object.entries(world)) {
    writeFileSync(join(folder, "node_modules/@easel/world", path), text);
  }

  mkdirSync(join(folder, "src"));
  for (const [path, text] of Object.entries({ ...configs, ...files })) {
    writeFileSync(join(folder, path), text);
  }
  return folder;
}

/** The head of each finding: path, line, rule id and what is there. */
const findings = (out: string) => out.split("\n").filter((line) => /^\S+:\d+ /.test(line));

test(
  "a marker on a unit is a mark line, named by where the marker is declared",
  { timeout: 60_000 },
  () => {
    const folder = appOf({ "src/marks.ts": marks, "src/ops.ts": ops("kept") });

    const { out } = main(["graph", folder], "/");

    expect(out.split("\n").filter((line) => line.startsWith("mark "))).toEqual([
      "mark queue.extend @easel/world#move table{queue} from{claimed,asked} to{kept}",
      "mark queue.requests src/marks.ts#state value{waiting}",
    ]);
  },
);

test("a mark line says each literal as written, and `?` for a value the code does not say", () => {
  const folder = appOf({ "src/kinds.ts": kinds });

  const { out } = main(["graph", folder], "/");

  expect(out.split("\n").filter((line) => line.startsWith("mark "))).toEqual([
    'mark kinds.op src/kinds.ts#fact count{3} open{true} text{"two words"} at{?} late{?}',
    "mark kinds.op src/kinds.ts#fact count{4} open{false} text{one} at{2} late{?}",
  ]);
});

test("a value inside a value is one part for each literal, named by its path", () => {
  const folder = appOf({ "src/nested.ts": nested });

  const { out } = main(["graph", folder], "/");

  expect(out.split("\n").filter((line) => line.startsWith("mark "))).toEqual([
    "mark nested.edit src/nested.ts#move actor{viewer} from.0.status{open,asking} " +
      "from.0.live{false} from.1.status{person} set.status{open} set.tries{zero}",
    "mark nested.extend src/nested.ts#move actor{agent} from{?} set{}",
  ]);
});

test(
  "a marker's value that differs from tinker.graph is a finding at the unit and at the file",
  { timeout: 60_000 },
  () => {
    const folder = appOf({ "src/marks.ts": marks, "src/ops.ts": ops("kept") });
    main(["graph", folder, "--write"], "/");
    const filed = readFileSync(join(folder, "tinker.graph"), "utf8").split("\n");
    writeFileSync(join(folder, "src/ops.ts"), ops("lost"));

    const { code, out } = main(["check", folder], "/");

    const was = "mark queue.extend @easel/world#move table{queue} from{claimed,asked} to{kept}";
    const now = "mark queue.extend @easel/world#move table{queue} from{claimed,asked} to{lost}";
    expect(code).toBe(1);
    expect(findings(out)).toEqual([
      `src/ops.ts:8 tinker/graph ${now}: not in tinker.graph`,
      `tinker.graph:${filed.indexOf(was) + 1} tinker/graph ${was}: in tinker.graph, not in the code`,
    ]);
  },
);
