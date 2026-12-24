import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { expect, test } from "vitest";

import { main } from "@/index";

/** This package's folder: an app links its `node_modules`, with Core and zod. */
const at = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url));

/** The operations and hooks that the forms name. */
const ops = [
  `import { capsule, operation, tag, transport } from "@tinkered/core";`,
  `import { z } from "zod";`,
  ``,
  `const word = z.string();`,
  `export const add = operation({ label: "add", input: word, run: (_, { input }) => input });`,
  `const { start } = transport.hook;`,
  `export const zed = operation({ label: "zed", input: start, run: () => undefined });`,
  `export const ann = operation({ label: "ann", input: start, run: () => undefined });`,
  `export const own = operation({ label: "own", input: start, run: () => undefined });`,
  `export const list = [zed];`,
  `export const times = { failed: 2 };`,
  `export const count = 3;`,
  `export const shared = { onStart: [own] };`,
  `export const yes: boolean = list.length > 0;`,
  `export const pick = () => add;`,
  `export const all = { ask: add };`,
  `export const fixed = { ask: add } as const;`,
  `export const wide = { ...all };`,
  `export const wrapped = { ask: { run: add, onError: [own] } };`,
  `export const store = capsule({`,
  `  label: "store",`,
  `  config: { dir: tag({ label: "store.dir", default: "" }) },`,
  `  exports: { add, ask: add, none: count },`,
  `});`,
  `export const filled = store({ dir: "data" });`,
  `export const maker = () => store({ dir: "made" });`,
].join("\n");

/**
 * The options that install a capsule with the one address `ask`, and what its line says: `runs`,
 * then each hook list, then `retry`, with a `/` between them.
 */
const forms = {
  plain: ["{ implement: { ask: add } }", "add/////"],
  otherName: ["{ implement: { add } }", ""],
  ofConst: ["{ implement: all }", "add/////"],
  ofFixed: ["{ implement: fixed }", "add/////"],
  ofSpread: ["{ implement: wide }", "add/////"],
  ofSpreadHere: ["{ implement: { ...all } }", "add/////"],
  ofWrapped: ["{ implement: wrapped }", "add///own//"],
  inPlace: [
    `{ implement: { ask: operation({ label: "here", input: z.string(), run: (_, { input }) => input }) } }`,
    "here/////",
  ],
  picked: ["{ implement: { ask: pick() } }", "?/?/?/?/?/?"],
  ofCapsule: ["{ implement: { ask: store.add } }", "add/////"],
  ofFilled: ["{ implement: { ask: filled.add } }", "add/////"],
  ofFilledKey: ["{ implement: { ask: filled.ask }, onStart: [zed] }", "add/zed////"],
  ofFilledHere: ["{ implement: { ask: here.ask } }", "add/////"],
  ofFilledRun: ["{ implement: { ask: { run: filled.ask, onStart: [own] } } }", "add/own////"],
  ofMaker: ["{ implement: { ask: made.ask } }", "?/?/?/?/?/?"],
  ofFilledOther: ["{ implement: { ask: filled.none } }", "?/?/?/?/?/?"],
  notAnOperation: ["{ implement: { ask: count } }", "?/?/?/?/?/?"],
  eachList: [
    "{ implement: all, onStart: [zed], onSuccess: [ann], onError: [own], onFinish: [zed, ann] }",
    "add/zed/ann/own/zed,ann/",
  ],
  inOrder: ["{ implement: all, onStart: [zed, ann, zed] }", "add/zed,ann,zed////"],
  emptyList: ["{ implement: all, onStart: [] }", "add/////"],
  listOfConst: ["{ implement: all, onStart: list }", "add/?////"],
  listOfOther: ["{ implement: all, onStart: [pick(), zed] }", "add/?,zed////"],
  listShort: ["{ implement: all, onStart }", "add/zed////"],
  listNamed: ["{ implement: all, onStart: onStart, onError: onStart }", "add/zed//zed//"],
  listOfPlace: ["{ implement: all, onStart: later }", "add/?////"],
  listGrows: ["{ implement: all, onStart: grown }", "add/?////"],
  listGiven: ["{ implement: all, onStart: given }", "add/?////"],
  listShared: ["{ implement: all, onStart: open }", "add/?////"],
  listAsKey: ["{ implement: all, onStart: worded }", "add/zed////"],
  listInBox: ["{ implement: all, onStart: boxed }", "add/?////"],
  retried: ["{ implement: all, retry: { link: 1, failed: 2 } }", "add/////failed=2,link=1"],
  retriedByConst: ["{ implement: all, retry: times }", "add/////?"],
  retriedByCount: ["{ implement: all, retry: { failed: count } }", "add/////failed=?"],
  retriedShort: ["{ implement: all, retry: { failed } }", "add/////failed=?"],
  retriedBySpread: ["{ implement: all, retry: { ...times, link: 1 } }", "add/////?,link=1"],
  spreadBefore: ["{ ...shared, implement: all }", "add/?/?/?/?/?"],
  spreadThenList: ["{ ...shared, implement: all, onStart: [zed] }", "add/zed/?/?/?/?"],
  entry: ["{ implement: { ask: { run: add } }, onStart: [zed] }", "add/zed////"],
  entryAfter: [
    "{ implement: { ask: { run: add, onStart: [own], onSuccess: [own], onError: [own], onFinish: [own] } }, onStart: [zed], onSuccess: [zed], onError: [zed], onFinish: [zed] }",
    "add/zed,own/zed,own/zed,own/zed,own/",
  ],
  entryRetry: [
    "{ implement: { ask: { run: add, retry: { failed: 5 } } }, retry: { failed: 2, link: 1 } }",
    "add/////failed=5",
  ],
  entryRetryOf: ["{ implement: { ask: { run: add } }, retry: { failed: 2 } }", "add/////failed=2"],
  entryInherits: [
    "{ implement: { ask: { run: add, inherit: true } }, onStart: [zed] }",
    "add/zed////",
  ],
  entryAlone: [
    "{ implement: { ask: { run: add, inherit: false, onStart: [own] } }, onStart: [zed], onSuccess: [zed], onError: [zed], onFinish: [zed], retry: { failed: 2 } }",
    "add/own////",
  ],
  entryMaybe: [
    "{ implement: { ask: { run: add, inherit: yes, onStart: [own] } }, onStart: [zed] }",
    "add/?,own/?/?/?/?",
  ],
  entryShort: ["{ implement: { ask: { run: add, inherit } } }", "add/?/?/?/?/?"],
  entrySpread: ["{ implement: { ask: { run: add, ...shared } } }", "?/?,?/?,?/?,?/?,?/?"],
  entrySpreadFirst: ["{ implement: { ask: { ...shared, run: add } } }", "add/?,?/?,?/?,?/?,?/?"],
  entryNone: ["{ implement: { ask: { onStart: [own] } } }", "?/own////"],
  entryInPlace: [
    `{ implement: { ask: { run: operation({ label: "deep", input: z.string(), run: (_, { input }) => input }) } } }`,
    "deep/////",
  ],
} as const;

const names = Object.keys(forms);

/** Calls that serve nothing: a client's side, and functions that are no rpc capsule. */
const others = [
  `export const client = createScope({ capsules: [api.plain({ remote: { url: "/" } })] });`,
  `const install = (options: { implement: object }) => options;`,
  `install({ implement: { "not.rpc": ops.add } });`,
  `const labelled = Object.assign(install, { addresses: 1, contracts: 1 });`,
  `labelled({ implement: { "not.all": ops.add } });`,
  `api.plain(...[{ implement: ops.all }]);`,
].join("\n");

const files = {
  "package.json": JSON.stringify({ name: "app", private: true, type: "module" }),
  "tsconfig.json": JSON.stringify({
    extends: at("base/tsconfig.json"),
    compilerOptions: { target: "esnext", module: "esnext", moduleResolution: "bundler" },
    include: ["src", "cmds"],
  }),
  "src/ops.ts": ops,
  "src/api.ts": [
    `import { rpc } from "@tinkered/core";`,
    `import { z } from "zod";`,
    ``,
    `const word = { input: z.string(), output: z.string() };`,
    ...names.map((name) => `export const ${name} = rpc({ ask: word }, { label: "${name}" });`),
  ].join("\n"),
  "cmds/other.ts": [
    `import { createScope } from "@tinkered/core";`,
    ``,
    `import * as api from "../src/api";`,
    `import * as ops from "../src/ops";`,
    ``,
    others,
  ].join("\n"),
  ...Object.fromEntries(
    Object.entries(forms).map(([name, [options]]) => [
      `cmds/${name}.ts`,
      [
        `import { operation } from "@tinkered/core";`,
        `import { z } from "zod";`,
        ``,
        `import * as api from "../src/api";`,
        `import { add, all, ann, count, fixed, list, own, pick } from "../src/ops";`,
        `import { filled, maker, shared, store, times } from "../src/ops";`,
        `import { wide, wrapped, yes, zed } from "../src/ops";`,
        ``,
        `const [failed, inherit, later] = [count, yes, list];`,
        `const onStart = [zed];`,
        `const grown = [zed];`,
        `grown.push(ann);`,
        `const given = [zed];`,
        `Object.assign(given, [ann]);`,
        `export const open = [zed];`,
        `const worded = [zed];`,
        `export const words = { worded: 1 }.worded;`,
        `const boxed = [zed];`,
        `export const box = { items: boxed };`,
        `const here = store({ dir: "here" });`,
        `const made = maker();`,
        ``,
        `export const capsule = api.${name}(${options});`,
      ].join("\n"),
    ]),
  ),
};

/** The serve lines of the app of forms. Each test reads its own app. */
function serveLines() {
  const folder = mkdtempSync(join(tmpdir(), "tinker-serve-forms-"));
  symlinkSync(at("node_modules"), join(folder, "node_modules"));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), text);
  }

  const { out } = main(["graph", folder], "/");
  rmSync(folder, { recursive: true });
  return out.split("\n").filter((line) => line.startsWith("serve "));
}

test(
  "a serve line says what the options say, and `?` for what they do not",
  { timeout: 60_000 },
  () => {
    const lines = serveLines().filter((line) => line.includes("#ask "));

    const said = names.map((name) => {
      const line = lines.find((each) => each.startsWith(`serve cmds/${name}.ts#ask `)) ?? "";
      return [name, [...line.matchAll(/\{([^}]*)\}/g)].map(([, part]) => part).join("/")];
    });
    expect(said).toEqual(Object.entries(forms).map(([name, [, parts]]) => [name, parts]));
  },
);

test(
  "only a call that runs the addresses of an rpc capsule has a serve line",
  { timeout: 60_000 },
  () => {
    const lines = serveLines().filter((line) => line.startsWith("serve cmds/other.ts"));

    expect(lines).toEqual([]);
  },
);
