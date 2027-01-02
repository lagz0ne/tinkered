import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterAll, expect, test } from "vitest";

import { main } from "@/index";

/** This package's folder: an app links its `node_modules`, so it has the types. */
const at = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url));

const folders: string[] = [];

afterAll(() => {
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});

/** The same lines of the graph of an app with these files under `src/`. */
function sameOf(files: Record<string, string>) {
  const folder = mkdtempSync(join(tmpdir(), "tinker-same-"));
  folders.push(folder);
  symlinkSync(at("node_modules"), join(folder, "node_modules"));
  const config = {
    extends: at("base/tsconfig.json"),
    compilerOptions: { target: "esnext", module: "esnext", moduleResolution: "bundler" },
    include: ["src"],
  };
  const all = { "tsconfig.json": JSON.stringify(config), ...files };
  for (const [path, text] of Object.entries(all)) {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), text);
  }

  const { out } = main(["graph", folder], "/");
  return out.split("\n").filter((line) => line.startsWith("same "));
}

/** A function that makes the key of a thing, with these names for its own variables. */
const keyOf = (name: string, one: string, part: string) =>
  `export const ${name} = (${one}: { project: string; slug: string }) =>\n` +
  `  [${one}.project, ${one}.slug].map((${part}) => ${part}.trim()).join("/");\n`;

/** A function with this body, over `a`, `b` and `list`: each of the tests gives two of them. */
const over = (body: string) =>
  `export const f = (a: number, b: number, list: { n: number; m?: number }[]) => {\n` +
  `  ${body}\n  return list.map((one) => one.n + a).filter((n) => n > b);\n};\n`;

/** A class with two private fields, open for one more member. */
const fields = "class K { #p = a; #q = b;";

/** A pattern that gives the key `n` this name, then the start of a line that reads it. */
const named = (name: string) => `const [{ n: ${name} }] = list; const x`;

test("a function in two files, with other names for its own variables, is one same line", () => {
  const lines = sameOf({
    "src/a.ts": keyOf("keyOf", "one", "part"),
    "src/b.ts": keyOf("idOf", "mission", "text"),
  });

  expect(lines).toEqual([expect.stringMatching(/^same \S{8} src\/a\.ts#keyOf src\/b\.ts#idOf$/)]);
});

test("the line has no part that an edit above the function changes", () => {
  const first = sameOf({
    "src/a.ts": keyOf("keyOf", "one", "part"),
    "src/b.ts": keyOf("idOf", "one", "part"),
  });

  const moved = sameOf({
    "src/a.ts": `export const above = 1;\n\n${keyOf("keyOf", "one", "part")}`,
    "src/b.ts": keyOf("idOf", "one", "part"),
  });

  expect(moved).toEqual(first);
});

test.each([
  ["an operator", "const x = a + b;", "const x = a - b;"],
  ["an operator before a name", "const x = -a;", "const x = +a;"],
  ["a step up or down", "let x = a; x++;", "let x = a; x--;"],
  ["a text", 'const x = "left";', 'const x = "right";'],
  ["a number", "const x = a * 2;", "const x = a * 3;"],
  ["a template's text", "const x = `${a}:${b}`;", "const x = `${a}/${b}`;"],
  ["a key", "const x = list[0]?.n;", "const x = list[0]?.m;"],
  ["a short key", "const x = { a };", "const x = { b: a };"],
  ["the key of a short form", "const m = a; const x = { m };", "const k = a; const x = { k };"],
  ["a `?.`", "const x = list.at(0)?.n;", "const x = list.at(0).n;"],
  ["which name is read", "const x = a;", "const x = b;"],
  ["a `for` part", "for (let i = a; ; ) break;", "for (let i; i < a; ) break;"],
  ["the place of a `for` part", "for (; a < b; ) break;", "for (; ; a < b) break;"],
  ["an `await`", "const x = Promise.resolve(a);", "const x = await Promise.resolve(a);"],
  ["a name of the language", "const x = Number(a);", "const x = String(a);"],
  [
    "a short key in a pattern",
    "const [{ n }] = list; const x = n;",
    "const [{ m }] = list; const x = m;",
  ],
  ["a private field", `${fields} p() { return this.#p; } }`, `${fields} p() { return this.#q; } }`],
  ["what a class extends", "class K extends Date {}", "class K extends Error {}"],
])("two functions that differ in %s are no same line", (_, one, other) => {
  const lines = sameOf({
    "src/a.ts": over(one).replace("const f = (", "const f = async ("),
    "src/b.ts": over(other).replace("const f = (", "const f = async ("),
  });

  expect(lines).toEqual([]);
});

test.each([
  ["parens", "const x = a + b;", "const x = (a + b);"],
  ["a type", "const x = a + b;", "const x: number = (a as number) + b!;"],
  ["`satisfies`", "const x = a + b;", "const x = (a satisfies number) + b;"],
  ["what a class `implements`", "class K {}", "class K implements Date {}"],
  ["`let` for `const`", "const x = a + b;", "let x = a + b;"],
  ["the name a pattern gives", `${named("first")} = first;`, `${named("other")} = other;`],
  [
    "the names of a list pattern",
    "const [top] = list; const x = top;",
    "const [one] = list; const x = one;",
  ],
])("two functions that differ only in %s are one same line", (_, one, other) => {
  const lines = sameOf({ "src/a.ts": over(one), "src/b.ts": over(other) });

  expect(lines).toHaveLength(1);
});

test("a type parameter is no part of the code", () => {
  const typed = over("const x = a + b;").replace("(a: number", "<T extends number>(a: T");

  const lines = sameOf({ "src/a.ts": over("const x = a + b;"), "src/b.ts": typed });

  expect(lines).toHaveLength(1);
});

test("a function's own name is no part of its code, and a call of itself is the same call", () => {
  const down = (name: string) =>
    `export function ${name}(n: number, all: number[]): number[] {\n` +
    `  return n <= 0 ? all : ${name}(n - 1, [...all, n * 2]);\n}\n`;
  const method = (name: string) =>
    `export class Box {\n  ${name}(n: number, all: number[]) {\n` +
    `    return all.filter((one) => one > n).map((one) => one * n + 1);\n  }\n}\n`;

  const lines = sameOf({
    "src/a.ts": down("countDown") + method("above"),
    "src/b.ts": down("fill") + method("over"),
  });

  expect(lines.map((line) => line.split(" ").slice(2).join(" ")).sort()).toEqual([
    "src/a.ts#Box src/b.ts#Box",
    "src/a.ts#countDown src/b.ts#fill",
  ]);
});

test("a function that no top declaration holds has its file as its place", () => {
  const body = keyOf("x", "one", "part").replace("export const x =", "export default");

  const lines = sameOf({ "src/a.ts": body, "src/b.ts": body });

  expect(lines).toEqual([expect.stringMatching(/^same \S{8} src\/a\.ts src\/b\.ts$/)]);
});

test("a function of 15 nodes is a line, and one of 14 is none", () => {
  const key = 'export const key = (one: { a: string; b: string }) => one.a + "/" + one.b;\n';
  const sort = "export const byAt = (a: { at: number }, b: { at: number }) => a.at - b.at;\n";

  const lines = sameOf({ "src/a.ts": key + sort, "src/b.ts": key + sort });

  expect(lines).toEqual([expect.stringMatching(/ src\/a\.ts#key src\/b\.ts#key$/)]);
});

test("a name from outside is the same thing only by the same import", () => {
  const body =
    'export const pathOf = (dir: string, name: string) => join(dir, name.trim(), "x").toLowerCase();\n';
  const own = 'const join = (...parts: string[]) => parts.join("+");\n';

  const imported = sameOf({
    "src/a.ts": `import { join } from "node:path";\n${body}`,
    "src/deep/b.ts": `import { join } from "node:path";\n${body}`,
  });
  const other = sameOf({
    "src/a.ts": `import { join } from "node:path";\n${body}`,
    "src/b.ts": `import { join } from "node:path/posix";\n${body}`,
  });
  const local = sameOf({ "src/a.ts": `${own}${body}`, "src/b.ts": `${own}${body}` });
  const near = sameOf({
    "src/a.ts": `import { join } from "./join";\n${body}`,
    "src/deep/b.ts": `import { join as joined } from "../join";\n${body.replaceAll("join(", "joined(")}`,
    "src/join.ts": "export const join = (...parts: string[]) => parts[0];\n",
  });

  const whole = (form: string) =>
    `import ${form} from "node:path";\n${body.replace("join(", "path.join(")}`;
  const spaces = sameOf({ "src/a.ts": whole("* as path"), "src/b.ts": whole("* as path") });
  const mixed = sameOf({ "src/a.ts": whole("* as path"), "src/b.ts": whole("path") });
  const apart = sameOf({
    "src/a.ts": whole("* as path"),
    "src/b.ts": whole("* as path").replace('"node:path"', '"node:path/posix"'),
  });
  const hidden = sameOf({
    "src/a.ts": `import { join } from "node:path";\n${keyOf("keyOf", "one", "part")}`,
    "src/b.ts": `import { join } from "node:path";\n${keyOf("idOf", "join", "part")}`,
  });

  expect(imported).toHaveLength(1);
  expect(spaces).toHaveLength(1);
  expect(mixed).toEqual([]);
  expect(apart).toEqual([]);
  expect(hidden).toHaveLength(1);
  expect(other).toEqual([]);
  expect(local).toEqual([]);
  expect(near).toEqual([expect.stringContaining("src/a.ts#pathOf src/deep/b.ts#pathOf")]);
});

test("a name that a function around gives is an input: its spelling does not count", () => {
  const find = (name: string, list: string, id: string) =>
    `export const ${name} = (${list}: { to: string; kind: string }[], ${id}: string) =>\n` +
    `  ${list}.some((link) => link.kind === "why" && link.to === ${id});\n`;

  const lines = sameOf({
    "src/a.ts": find("a", "links", "id"),
    "src/b.ts": find("b", "all", "key"),
  });

  expect(lines).toEqual([expect.stringMatching(/ src\/a\.ts#a src\/b\.ts#b$/)]);
});

test("a copy inside a bigger copy does not show, and a find by one field is no line", () => {
  const rows = "(all: { id: string; at: number }[], id: string) =>";
  const found = `export const found = ${rows} all.find((one) => one.id === id);\n`;
  const count = `export const count = ${rows} all.filter((one) => one.id === id).length;\n`;
  const late = `${rows} all.filter((one) => one.id !== id && one.at > 0 && one.at < 9)`;

  const lines = sameOf({
    "src/a.ts": `export const lateOf = ${late}.length;\n${found}`,
    "src/b.ts": `export const newOf = ${late}.length;\n${count}`,
  });

  expect(lines).toEqual([expect.stringMatching(/ src\/a\.ts#lateOf src\/b\.ts#newOf$/)]);
});

test("a function that ends where the copy around it ends does not show", () => {
  const late = (name: string) =>
    `export const ${name} = (low: number) => (all: { id: string; at: number }[], id: string) =>\n` +
    "  all.filter((one) => one.id !== id && one.at > low && one.at < 9).length;\n";

  const lines = sameOf({ "src/a.ts": late("lateOf"), "src/b.ts": late("newOf") });

  expect(lines).toEqual([expect.stringMatching(/ src\/a\.ts#lateOf src\/b\.ts#newOf$/)]);
});

test("a part of two bigger copies shows when no one copy holds all its places (Baxter)", () => {
  const rows = "(all: { id: string; at: number }[], id: string) =>";
  const late = `${rows} all.filter((one) => one.id !== id && one.at > 0 && one.at < 9)`;
  const file = (name: string, end: string) => `export const ${name} = ${late}${end};\n`;

  const lines = sameOf({
    "src/a.ts": file("a", ".length"),
    "src/b.ts": file("b", ".length"),
    "src/c.ts": file("c", ".at(0)"),
    "src/d.ts": file("d", ".at(0)"),
  });

  expect(lines.map((line) => line.split(" ").slice(2).join(" ")).sort()).toEqual([
    "src/a.ts#a src/b.ts#b",
    "src/a.ts#a src/b.ts#b src/c.ts#c src/d.ts#d",
    "src/c.ts#c src/d.ts#d",
  ]);
});

test("a function three times in one file is one line that names its holder three times", () => {
  const thrice = ["a", "b", "c"].map((name) => keyOf(name, "one", "part")).join("\n");

  const lines = sameOf({ "src/a.ts": thrice });

  expect(lines).toEqual([
    expect.stringMatching(/^same \S{8} src\/a\.ts#a src\/a\.ts#b src\/a\.ts#c$/),
  ]);
});
