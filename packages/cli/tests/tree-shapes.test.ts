import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterAll, expect, test } from "vitest";

import { main } from "@/index";

/** This package's folder: an app links its `node_modules`, with TypeScript and Core. */
const at = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url));

const folder = mkdtempSync(join(tmpdir(), "tinker-tree-"));

afterAll(() => rmSync(folder, { recursive: true, force: true }));

/** The code of an op's `run`, and the parts of its graph line for its tree, points and depth. */
const shapes: [name: string, body: string, line: string][] = [
  [
    "a for loop's head stands before it, its body in it",
    "for (let i = a ? 1 : 0; i < (n ?? 1); i += b || 2) { if (c) n = 1; }",
    "tree{?: ?? || for(if)} own{5} depth{2}",
  ],
  [
    "a case holds the nodes of its test, then those of its code",
    "switch (true) { case a && b: if (c) n = 1; break; default: n = b ? 1 : 2; }",
    "tree{switch(case(&& if) case(?:))} own{6} depth{2}",
  ],
  [
    "a finally stands as it is, after the catch",
    "try { n = a ? 1 : 2; } catch { if (b) n = 1; } finally { for (;;) n = 1; }",
    "tree{?: catch(if) for} own{5} depth{2}",
  ],
  [
    "a try with no catch adds nothing",
    "try { n = a ? 1 : 2; } finally { if (b) n = 1; }",
    "tree{?: if} own{2} depth{1}",
  ],
  [
    "a run of one logical operator is one node, across parens",
    "n = a && (b && c) ? 1 : 2; return a || b && c || a;",
    "tree{&& ?: || && ||} own{5} depth{1}",
  ],
  [
    "an operand's nodes go in the run of the operator before it",
    "return (a ? 1 : 2) && ([1].map((x) => x) && b) || (() => (c ? 1 : 2));",
    "tree{&&(?: .map) ||(fn(?:))} own{5} depth{2}",
  ],
  [
    "a value in a cast, a satisfies, a `!`, parens or a freeze keeps its taker",
    "list.map(((x: number) => (x ? 1 : 2)) as Mapper); list.filter(((x: number) => x > 1) satisfies Mapper); list.some(((x: number) => x > 1)!); list.every(Object.freeze((x: number) => x > 1));",
    "tree{.map(?:) .filter .some .every} own{2} depth{2}",
  ],
  [
    "a function that no name takes is `fn`",
    `list["map"]((x) => (x ? 1 : 2)); const own = () => { if (a) n = 1; }; own();`,
    "tree{fn(?:) fn(if)} own{4} depth{2}",
  ],
  [
    "only a jump to a label is a node",
    "out: for (const x of list) { while (a) { if (x) break; if (b) continue; if (c) break out; continue out; } }",
    "tree{for(while(if if if(break) continue))} own{14} depth{3}",
  ],
];

const ops = shapes.map(
  ([, body], index) => `export const op${index} = operation({
  label: "op${index}",
  input: z.object({ a: z.boolean(), b: z.boolean(), c: z.boolean() }),
  run: (_, { input: { a, b, c } }) => {
    let n = 0;
    ${body}
    return n;
  },
});`,
);

const files = {
  "tsconfig.json": JSON.stringify({ extends: at("base/tsconfig.json"), include: ["src"] }),
  "src/ops.ts": `import { operation } from "@tinkered/core";
import { z } from "zod";
type Mapper = (x: number) => unknown;
const list = [1, 2];
${ops.join("\n")}
`,
};

mkdirSync(join(folder, "src"));
symlinkSync(at("node_modules"), join(folder, "node_modules"));

for (const [path, text] of Object.entries(files)) writeFileSync(join(folder, path), text);

/** Each op's `tree{…} own{…} depth{…}`, by its label. */
const trees = new Map(
  main(["graph", folder], "/")
    .out.split("\n")
    .map((line) => [line.split(" ")[0], /tree\{.*\} own\{\d+\} depth\{\d+\}/.exec(line)?.[0]]),
);

test.each(shapes.map(([name, , line], index) => [name, `op${index}`, line]))(
  "%s",
  (_name, label, line) => {
    expect(trees.get(label)).toBe(line);
  },
);
