import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { afterAll, expect, test } from "vitest";

import { weaveInto } from "@/mutants";
import { sqlChanges } from "@/sql";

const folders: string[] = [];

afterAll(() => {
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});

const modules = fileURLToPath(new URL("../node_modules", import.meta.url));

/** An app of one file, with its faults woven in beside it, asleep. */
function woven(code: string[]) {
  const folder = mkdtempSync(join(tmpdir(), "tinker-logic-"));
  folders.push(folder);
  const [root, box] = [join(folder, "app"), join(folder, "box")];
  mkdirSync(join(root, "src"), { recursive: true });
  symlinkSync(modules, join(root, "node_modules"));
  writeFileSync(join(root, "package.json"), `{ "name": "app", "type": "module" }`);
  writeFileSync(
    join(root, "tsconfig.json"),
    `{ "compilerOptions": { "module": "esnext", "moduleResolution": "bundler", "strict": true }, "include": ["src"] }`,
  );
  writeFileSync(join(root, "src/a.ts"), code.join("\n"));
  const faults = weaveInto(root, box).flatMap(({ mutants }) => mutants);

  /** What `out()` gives with this fault awake, or with none. */
  const run = (awake?: number) => {
    const at = pathToFileURL(join(box, "src/a.ts")).href;
    const { stdout, stderr } = spawnSync(
      process.execPath,
      ["-e", `import(${JSON.stringify(at)}).then(({ out }) => console.log(JSON.stringify(out())))`],
      { encoding: "utf8", env: { ...process.env, TINKER_LOGIC: String(awake ?? -1) } },
    );
    expect(stderr).toBe("");
    return JSON.parse(stdout);
  };
  return { faults, run };
}

test("each fault sleeps until it is named, and then only it runs", () => {
  const { faults, run } = woven([
    `const paid = (sums: number[], least: number) => {`,
    `  let count = 0;`,
    `  for (const sum of sums.filter((each) => each > least)) {`,
    `    count = count + sum;`,
    `  }`,
    `  return count;`,
    `};`,
    `export const out = () => paid([1, 2, 3], 2);`,
  ]);

  expect(run()).toBe(3);
  const ends = faults.map(({ id, now }) => [now, run(id)]);
  expect(ends).toEqual([
    ["no .filter()", 6],
    ["each >= least", 5],
    ["no statement", 0],
    ["count - sum", -3],
  ]);
});

test("a loop's own test, a joined text and code outside a function get no fault", () => {
  const { faults, run } = woven([
    `const top = 1 > 2;`,
    `export const out = () => {`,
    `  let n = 0;`,
    `  while (n < 2) n++;`,
    `  return "n" + n + top;`,
    `};`,
  ]);

  expect(faults).toEqual([]);
  expect(run()).toBe("n2false");
});

const nows = (text: string) => sqlChanges(text).map(({ text }) => text);

test("a condition, a comparison, an outer join and an order each get one fault that still runs", () => {
  expect(
    nows("SELECT a FROM t LEFT JOIN u ON u.id = t.id WHERE a > ${low} AND b = 1 ORDER BY a DESC"),
  ).toEqual([
    "SELECT a FROM t JOIN u ON u.id = t.id WHERE a > ${low} AND b = 1 ORDER BY a DESC",
    "SELECT a FROM t LEFT JOIN u ON u.id = t.id WHERE (a > ${low} OR 1 = 1) AND b = 1 ORDER BY a DESC",
    "SELECT a FROM t LEFT JOIN u ON u.id = t.id WHERE a >= ${low} AND b = 1 ORDER BY a DESC",
    "SELECT a FROM t LEFT JOIN u ON u.id = t.id WHERE a > ${low} AND (b = 1 OR 1 = 1) ORDER BY a DESC",
    "SELECT a FROM t LEFT JOIN u ON u.id = t.id WHERE a > ${low} AND b = 1 ORDER BY a ASC",
  ]);
});

test("the `and` of a range, and a word in a quoted text, are no conditions", () => {
  expect(nows("SELECT a FROM t WHERE a BETWEEN 1 AND 2")).toEqual([
    "SELECT a FROM t WHERE (a BETWEEN 1 AND 2 OR 1 = 1)",
  ]);
  expect(nows("SELECT 'where a > 1 desc' FROM t")).toEqual([]);
});
