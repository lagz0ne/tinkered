import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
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

/** An op of five lines, whose body has this many `if`s in a row: that is its complexity. */
const plain = (label: string, ifs: number) =>
  [
    `export const ${label.replace(".", "_")} = operation({`,
    `  label: "${label}",`,
    `  run: (_, { random }) => {`,
    `    ${"if (random.next() > 2) return 1; ".repeat(ifs)}return 0;`,
    `  },`,
    `});`,
  ].join("\n");

/**
 * An op that calls `stock.save` in an `if` in a loop, this many times. The `if` asks for the op's
 * own label, so no two of them have the same code.
 */
const saver = (label: string, times = 1, loop = "for (const x of [1, 2])") =>
  [
    `export const ${label.replace(".", "_")} = operation({`,
    `  label: "${label}",`,
    `  depends: { save },`,
    `  run: ({ save }, { label }) => {`,
    `    ${`${loop} { if (label !== "${label}") save.run(); } `.repeat(times)}`,
    `  },`,
    `});`,
  ].join("\n");

const head = [
  `import { operation } from "@tinkered/core";`,
  ``,
  `const save = operation({ label: "stock.save", run: () => 1 });`,
].join("\n");

/** An app with these ops, its `tinker.graph` written as the code is, and this `tinker.json`. */
function appOf(ops: string[], config: object = {}) {
  const folder = mkdtempSync(join(tmpdir(), "tinker-limits-"));
  folders.push(folder);
  symlinkSync(at("node_modules"), join(folder, "node_modules"));

  mkdirSync(join(folder, "src"));
  const files = {
    ...configs,
    "src/ops.ts": [head, ...ops].join("\n\n"),
    "tinker.json": JSON.stringify(config),
  };
  for (const [path, text] of Object.entries(files)) writeFileSync(join(folder, path), text);

  main(["graph", folder, "--write"], "/");
  return folder;
}

/** An op that calls these ops, by their labels. */
const caller = (label: string, ...called: string[]) => {
  const names = called.map((each) => each.replace(".", "_"));
  return [
    `export const ${label.replace(".", "_")} = operation({`,
    `  label: "${label}",`,
    `  depends: { ${names.join(", ")} },`,
    `  run: (deps) => ${names.map((name) => `deps.${name}.run()`).join(" + ")},`,
    `});`,
  ].join("\n");
};

/** `text.trim` runs a package: work worth doing once. */
const heavy = [
  `import { isIdentifier } from "typescript-api/ast/is";`,
  ``,
  `export const text_trim = operation({`,
  `  label: "text.trim",`,
  `  run: () => String(isIdentifier).length,`,
  `});`,
].join("\n");

/** An address that runs `op`, as this many servers of the app install it. */
const served = (address: string, op: string, servers = 1) => {
  const names = Array.from({ length: servers }, (_, at) => `scope${at}`);
  return [
    `import { createScope, rpc } from "@tinkered/core";`,
    `import { z } from "zod";`,
    ``,
    `const api = rpc({ "${address}": { input: z.void(), output: z.number() } });`,
    ...names.flatMap((name) => [
      `export const ${name} = createScope({`,
      `  capsules: [api({ implement: { "${address}": ${op.replace(".", "_")} } })],`,
      `});`,
    ]),
  ].join("\n");
};

/** What the check prints after its `ran:` line. */
const after = (out: string) => out.split("\n").slice(1);

test(
  "an op over 15 and a part in 3 ops are warnings with a fix each, and the check is OK (ADR 0223)",
  { timeout: 60_000 },
  () => {
    const ops = [
      plain("a.fits", 15),
      plain("a.over", 16),
      ...["b.x", "b.y", "b.z"].map((l) => saver(l)),
    ];
    const folder = appOf(ops);

    const { code, out } = main(["check", folder], "/");

    expect(after(out)).toEqual([
      "warnings: 2 (they do not fail the check)",
      "src/ops.ts:12 tinker/complexity a.over has complexity 16, over 15",
      "  fix: move a part of the run to an operation of its own",
      "src/ops.ts:19 tinker/copy 3 operations have for(if(stock.save)), over 2: b.x, b.y, b.z",
      "  fix: move the shared part to one operation that each of them calls",
      "tinker check: OK",
      "",
    ]);
    expect(code).toBe(0);
  },
);

test(
  "a part in 2 ops, however often each has it, is within the default: no warning line",
  { timeout: 60_000 },
  () => {
    const folder = appOf([saver("b.x", 3), saver("b.y")]);

    const { out } = main(["check", folder], "/");

    expect(after(out)).toEqual(["tinker check: OK", ""]);
  },
);

test(
  "`limits` in tinker.json moves each limit; one not named keeps its default",
  { timeout: 60_000 },
  () => {
    const ops = [plain("a.two", 2), plain("a.one", 1), saver("b.x"), saver("b.y")];

    const low = main(["check", appOf(ops, { limits: { complexity: { max: 2 } } })], "/");
    const copies = main(["check", appOf(ops, { limits: { copies: { max: 1 } } })], "/");

    expect(after(low.out).slice(0, 4)).toEqual([
      "warnings: 2 (they do not fail the check)",
      "src/ops.ts:19 tinker/complexity b.x has complexity 3, over 2",
      "src/ops.ts:27 tinker/complexity b.y has complexity 3, over 2",
      "  fix: move a part of the run to an operation of its own",
    ]);
    expect(after(copies.out).slice(0, 2)).toEqual([
      "warnings: 1 (they do not fail the check)",
      "src/ops.ts:19 tinker/copy 2 operations have for(if(stock.save)), over 1: b.x, b.y",
    ]);
  },
);

test(
  "the text shows the 5 biggest of a rule and 3 names of a copy; `--json` holds every warning",
  { timeout: 60_000 },
  () => {
    const over = [16, 21, 18, 20, 17, 19].map((ifs) => plain(`a.n${ifs}`, ifs));
    const folder = appOf([...over, ...["b.a", "b.b", "b.c", "b.d"].map((l) => saver(l))]);

    const { out } = main(["check", folder], "/");
    const { out: json } = main(["check", folder, "--json"], "/");

    expect(after(out).map((line) => line.replace(/^\S+:\d+ /, ""))).toEqual([
      "warnings: 7 (they do not fail the check)",
      ...[21, 20, 19, 18, 17].map(
        (own) => `tinker/complexity a.n${own} has complexity ${own}, over 15`,
      ),
      "  1 more: `tinker check --json` lists them",
      "  fix: move a part of the run to an operation of its own",
      "tinker/copy 4 operations have for(if(stock.save)), over 2: b.a, b.b, b.c, 1 more",
      "  fix: move the shared part to one operation that each of them calls",
      "tinker check: OK",
      "",
    ]);
    const { kind, warnings } = JSON.parse(json);
    expect(kind).toBe("ok");
    expect(warnings).toHaveLength(7);
    expect(warnings[5]).toEqual({
      path: "src/ops.ts",
      line: 5,
      rule: "tinker/complexity",
      what: "a.n16 has complexity 16, over 15",
    });
  },
);

test(
  "the copy in the most ops is first; 5 warnings of a rule have no `more` line",
  { timeout: 60_000 },
  () => {
    const over = [16, 17, 18, 19, 20].map((ifs) => plain(`a.n${ifs}`, ifs));
    const loops = ["c.a", "c.b", "c.c", "c.d"].map((l) => saver(l, 1, "while (label)"));
    const folder = appOf([...over, ...["b.x", "b.y", "b.z"].map((l) => saver(l)), ...loops]);

    const { out } = main(["check", folder], "/");

    expect(out).not.toContain("--json");
    expect(out.split("\n").filter((line) => line.includes("tinker/copy"))).toEqual([
      expect.stringContaining("4 operations have while(if(stock.save)), over 2: c.a, c.b, c.c, 1"),
      expect.stringContaining("3 operations have for(if(stock.save)), over 2: b.x, b.y, b.z"),
    ]);
  },
);

test(
  "a function in 3 places is a warning at the first, with its fix; in 2 it is none (ADR 0245)",
  { timeout: 60_000 },
  () => {
    const three = appOf(["a.x", "a.y", "a.z"].map((label) => plain(label, 2)));
    const two = appOf(["a.x", "a.y"].map((label) => plain(label, 2)));

    const { code, out } = main(["check", three], "/");

    expect(after(out)).toEqual([
      "warnings: 1 (they do not fail the check)",
      "src/ops.ts:7 tinker/same 3 functions have the same code, over 2: " +
        "src/ops.ts#a_x, src/ops.ts#a_y, src/ops.ts#a_z",
      "  fix: keep one of them, and use it in each place",
      "tinker check: OK",
      "",
    ]);
    expect(code).toBe(0);
    expect(after(main(["check", two], "/").out)).toEqual(["tinker check: OK", ""]);
  },
);

test(
  "`copies` in `limits` is the limit of a function's places too; the biggest function is first",
  { timeout: 60_000 },
  () => {
    const ops = [
      ...["a.x", "a.y"].map((l) => plain(l, 2)),
      ...["b.x", "b.y"].map((l) => plain(l, 3)),
    ];
    const folder = appOf(ops, { limits: { copies: { max: 1 } } });

    const { out } = main(["check", folder], "/");

    expect(out.split("\n").filter((line) => line.includes("tinker/same"))).toEqual([
      expect.stringContaining(
        "2 functions have the same code, over 1: src/ops.ts#b_x, src/ops.ts#b_y",
      ),
      expect.stringContaining(
        "2 functions have the same code, over 1: src/ops.ts#a_x, src/ops.ts#a_y",
      ),
    ]);
  },
);

test(
  "work that 3 ops of one call ask for is a warning at that work; 2 are not (ADR 0223)",
  { timeout: 60_000 },
  () => {
    const calls = [
      heavy,
      caller("m.a", "text.trim"),
      caller("m.b", "text.trim"),
      caller("m.open", "text.trim", "m.a", "m.b"),
      caller("m.two", "m.a", "m.b"),
    ];
    const three = appOf([...calls, served("mail.open", "m.open", 2)]);
    const two = appOf([...calls, served("mail.two", "m.two")]);
    const one = appOf([...calls, served("mail.two", "m.two")], { limits: { repeats: { max: 1 } } });
    const repeats = (folder: string) =>
      main(["check", folder], "/")
        .out.split("\n")
        .filter((line) => line.includes("tinker/repeat"));

    expect(repeats(three)).toEqual([
      "src/ops.ts:7 tinker/repeat a call of mail.open may run text.trim from 3 operations, over 2: m.a, m.b, m.open",
    ]);
    expect(repeats(two)).toEqual([]);
    expect(repeats(one)).toEqual([
      "src/ops.ts:7 tinker/repeat a call of mail.two may run text.trim from 2 operations, over 1: m.a, m.b",
    ]);
  },
);

test.each([
  [{ limits: 15 }],
  [{ limits: { complexity: 15 } }],
  [{ limits: { complexity: { max: "15" } } }],
  [{ limits: { complexity: { max: 1.5 } } }],
  [{ limits: { copies: { max: -1 } } }],
  [{ limits: { copies: { max: 2, min: 1 } } }],
  [{ limits: { copy: { max: 2 } } }],
  [{ limits: { complexity: { max: 15 }, copies: { max: -1 } } }],
])("`limits` of another shape (%j) stops the run with exit 2", (config) => {
  const result = main(["check", appOf([], config)], "/");

  expect(result.code).toBe(2);
  expect(result.err).toContain(
    "tinker.json: `limits` holds `complexity`, `copies` and `repeats`, each { max: <a whole number> }",
  );
});
