import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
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
  "tinker.json": "{}",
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

/**
 * An op whose `run` makes a key of three numbers, the first times `by`: the label is no part of
 * it. The `run` has 75 tokens on 7 lines: over the least size of a copy that fails (ADR 0247).
 */
const keyed = (label: string, by = 2) =>
  [
    `export const ${label.replace(".", "_")} = operation({`,
    `  label: "${label}",`,
    `  run: (_, { random }) => {`,
    `    const first = random.next() * ${by};`,
    `    const second = random.next() + first;`,
    `    const parts = [first, second, first + second].map((n) => n * 2);`,
    `    if (parts.length > 2) return parts.join("/");`,
    `    return parts.join("-");`,
    `  },`,
    `});`,
  ].join("\n");

/**
 * A function of 43 tokens before its `last` line, on 8 lines: `(a: number) => {` has 7 tokens,
 * each `const` line 7, and `}` is one.
 */
const sized = (last: string, head = "(a: number) => {") =>
  [head, ...[1, 2, 3, 4, 5].map((n) => `  const b${n} = a + ${n};`), `  ${last}`, "}"].join("\n");

/** The out of `tinker graph --write` after this function goes into two places of a clean app. */
function copied(one: string, other = one) {
  const folder = appOf(["export const z = 1;"]);
  put(folder, [`export const a = ${one};`, `export const b = ${other};`]);
  return main(["graph", folder, "--write"], "/").out;
}

/** The app's `src/ops.ts` with these ops. */
function put(folder: string, ops: string[]) {
  const head = `import { operation } from "@tinkered/core";`;
  writeFileSync(join(folder, "src/ops.ts"), [head, ...ops].join("\n\n"));
}

/** An app with these ops, and its `tinker.graph` written as the code is. */
function appOf(ops: string[]) {
  const folder = mkdtempSync(join(tmpdir(), "tinker-new-copy-"));
  folders.push(folder);
  symlinkSync(at("node_modules"), join(folder, "node_modules"));

  mkdirSync(join(folder, "src"));
  for (const [path, text] of Object.entries(configs)) writeFileSync(join(folder, path), text);
  put(folder, ops);

  main(["graph", folder, "--write"], "/");
  return folder;
}

/** The places of each same line of the app's `tinker.graph`. */
const filed = (folder: string) =>
  readFileSync(join(folder, "tinker.graph"), "utf8")
    .split("\n")
    .filter((line) => line.startsWith("same "))
    .map((line) => line.split(" ").slice(2).join(" "));

test(
  "a third copy of a function that tinker.graph has twice fails the check, and is not written",
  { timeout: 120_000 },
  () => {
    const folder = appOf([keyed("a.key"), keyed("b.key")]);
    put(folder, [keyed("a.key"), keyed("b.key"), keyed("c.key")]);

    const wrote = main(["check", folder, "--write"], "/");
    const { code, out } = main(["check", folder], "/");

    expect(wrote.code).toBe(1);
    expect(filed(folder)).toEqual(["src/ops.ts#a_key src/ops.ts#b_key"]);
    expect(code).toBe(1);
    expect(out.split("\n").slice(0, 2)).toEqual([
      "src/ops.ts:27 tinker/same a new copy: src/ops.ts#c_key has the code of src/ops.ts#a_key and src/ops.ts#b_key",
      "  help: keep one of them, and use it in each place",
    ]);
  },
);

test("a first copy of a function fails the check at its first place", { timeout: 120_000 }, () => {
  const folder = appOf([keyed("a.key")]);
  put(folder, [keyed("a.key"), keyed("b.key")]);
  main(["check", folder, "--write"], "/");

  const { code, out } = main(["check", folder], "/");

  expect(code).toBe(1);
  expect(out.split("\n")[0]).toBe(
    "src/ops.ts:5 tinker/same a new copy: src/ops.ts#a_key has the code of src/ops.ts#b_key",
  );
  expect(filed(folder)).toEqual([]);
});

test(
  "the finding is at the place that the file's line does not have, by the name of the code",
  { timeout: 120_000 },
  () => {
    const others = [keyed("p.key", 3), keyed("q.key", 3), keyed("r.key", 5), keyed("s.key", 5)];
    const folder = appOf([keyed("a.key"), keyed("b.key"), ...others]);
    put(folder, [keyed("a.key"), keyed("c.key"), keyed("d.key"), ...others]);
    main(["check", folder, "--write"], "/");

    const { out } = main(["check", folder], "/");

    expect(out.split("\n")[0]).toBe(
      "src/ops.ts:16 tinker/same a new copy: src/ops.ts#c_key has the code of src/ops.ts#a_key and src/ops.ts#d_key",
    );
  },
);

test("a new copy beside a copy that the file has is a new copy", () => {
  const folder = appOf([keyed("p.key", 3), keyed("q.key", 3), keyed("a.key")]);
  put(folder, [keyed("p.key", 3), keyed("q.key", 3), keyed("a.key"), keyed("b.key")]);

  const { out } = main(["graph", folder, "--write"], "/");

  expect(out).toContain("not written: 1 new copy");
  expect(filed(folder)).toEqual(["src/ops.ts#p_key src/ops.ts#q_key"]);
});

test("one edit of every copy, and one more place, is a new copy: the old line stays", () => {
  const folder = appOf([keyed("a.key"), keyed("b.key")]);
  put(folder, [keyed("a.key", 3), keyed("b.key", 3), keyed("c.key", 3)]);

  const { out } = main(["graph", folder, "--write"], "/");

  expect(out).toContain("not written: 1 new copy");
  expect(filed(folder)).toEqual(["src/ops.ts#a_key src/ops.ts#b_key"]);
});

test("`tinker graph --write` leaves a new copy out, and says so", () => {
  const folder = appOf([keyed("a.key"), keyed("b.key")]);
  put(folder, [keyed("a.key"), keyed("b.key"), keyed("c.key"), keyed("d.key")]);

  const { code, out } = main(["graph", folder, "--write"], "/");

  expect(out.split("\n")[1]).toBe("not written: 1 new copy; `tinker check` names each");
  expect(filed(folder)).toEqual(["src/ops.ts#a_key src/ops.ts#b_key"]);
  expect(code).toBe(0);
});

test("one edit of every copy is no new copy: the line has its new code", () => {
  const folder = appOf([keyed("a.key"), keyed("b.key")]);
  const before = readFileSync(join(folder, "tinker.graph"), "utf8");
  put(folder, [keyed("a.key", 3), keyed("b.key", 3)]);

  const { out } = main(["graph", folder, "--write"], "/");

  expect(out).not.toContain("not written");
  expect(filed(folder)).toEqual(["src/ops.ts#a_key src/ops.ts#b_key"]);
  expect(readFileSync(join(folder, "tinker.graph"), "utf8")).not.toBe(before);
});

test("a copy whose holder has a new name is no new copy", () => {
  const folder = appOf([keyed("a.key"), keyed("b.key")]);
  put(folder, [keyed("a.key"), keyed("z.key")]);

  const { out } = main(["graph", folder, "--write"], "/");

  expect(out).not.toContain("not written");
  expect(filed(folder)).toEqual(["src/ops.ts#a_key src/ops.ts#z_key"]);
});

test("a copy in one more place, under a holder that has one already, is a new copy", () => {
  const fn = sized("return a - 1 - 2;");
  const folder = appOf([`export const a = ${fn};`, `export const b = [${fn}];`]);
  put(folder, [`export const a = ${fn};`, `export const b = [${fn}, ${fn}];`]);

  const { out } = main(["graph", folder, "--write"], "/");

  expect(out).toContain("not written: 1 new copy");
  expect(filed(folder)).toEqual(["src/ops.ts#a src/ops.ts#b"]);
});

test("a copy with one place less is known, and the line loses the place", () => {
  const folder = appOf([keyed("a.key"), keyed("b.key"), keyed("c.key")]);
  put(folder, [keyed("a.key"), keyed("c.key")]);

  const { out } = main(["graph", folder, "--write"], "/");

  expect(out).not.toContain("not written");
  expect(filed(folder)).toEqual(["src/ops.ts#a_key src/ops.ts#c_key"]);
});

test("a tinker.graph from before the same lines takes each of them at its first write", () => {
  const folder = appOf([keyed("a.key")]);
  writeFileSync(join(folder, "tinker.graph"), "# tinker.graph 6\n");
  put(folder, [keyed("a.key"), keyed("b.key")]);

  const { out } = main(["graph", folder, "--write"], "/");

  expect(out).not.toContain("not written");
  expect(filed(folder)).toEqual(["src/ops.ts#a_key src/ops.ts#b_key"]);
});

test("an op with the label `same` is no same line of the file", () => {
  const same = keyed("same").replace("same = operation", "same_op = operation");
  const folder = appOf([same]);
  put(folder, [same, keyed("b.key"), keyed("c.key")]);

  const { out } = main(["graph", folder, "--write"], "/");

  expect(out).toContain("not written: 1 new copy");
});

test("a new copy of 50 tokens fails, and one of 48 is a fact that the file takes (ADR 0247)", () => {
  const at = copied(sized("return a - 1 - 2;"));
  const under = copied(sized("return a - 1;"));

  expect(at).toContain("not written: 1 new copy");
  expect(under).not.toContain("not written");
});

test("a new copy of 50 tokens or more fails from 5 lines, and not with 4", () => {
  const long = "const b = [a, a, a, a, a, a, a, a, a, a, a, a, a, a, a, a, a, a, a].length;";
  const four = copied(`(a: number) => {\n  ${long}\n  return b;\n}`);
  const five = copied(`(a: number) => {\n  ${long}\n  const c = b;\n  return c;\n}`);

  expect(four).not.toContain("not written");
  expect(five).toContain("not written: 1 new copy");
});

test("a comment is no token, and `//` in a text starts no comment", () => {
  const noted = copied(sized("return -a - 1; // a note"));
  const text = copied(sized('return "//" + a - 1;'));
  const block = copied(sized("return -a - 1; /* a note */"));

  expect(noted).not.toContain("not written");
  expect(block).not.toContain("not written");
  expect(text).toContain("not written: 1 new copy");
});

test("the size of a copy is the size of its smallest place", () => {
  const small = sized("return a - 1;");
  const typed = sized("return a - 1;", "(a: number): number => {");

  const long = "const b = [a, a, a, a, a, a, a, a, a, a, a, a, a, a, a, a, a, a, a].length;";
  const five = `(a: number) => {\n  ${long}\n\n  return b;\n}`;

  expect(copied(typed)).toContain("not written: 1 new copy");
  expect(copied(small, typed)).not.toContain("not written");
  expect(copied(five)).toContain("not written: 1 new copy");
  expect(copied(five, five.replace("\n\n", "\n"))).not.toContain("not written");
});

test.each([
  ["a template", "return `a ${a} b` + a - 1"],
  ["a template with a backtick in it", "return `a \\` b` + a - 1"],
  ["a text in single quotes", "return 'a b c' + a - 1"],
  ["a text in double quotes", 'return "a b c" + a - 1'],
  ["a text with a quote in it", 'return "a \\" b" + a - 1'],
  ["`!=`", "return -a != 1;"],
  ["`===`", "return -a === 1;"],
  ["`<=`", "return -a <= 1;"],
  ["`=>`", "return () => a;"],
  ["`...`", "return ![...a]"],
  ["`?.` and `??`", "return a?.b ?? 1"],
  ["`&&` and `||`", "return a && a || 1"],
])("%s is one token: a copy of 49 tokens with it is a fact", (_, last) => {
  expect(copied(sized(last))).not.toContain("not written");
});
