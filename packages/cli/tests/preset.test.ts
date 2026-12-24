import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterAll, expect, test } from "vitest";

import { presetOverrides } from "@/preset";

const home = fileURLToPath(new URL("..", import.meta.url));
const root = mkdtempSync(join(home, "node_modules", ".preset-"));

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

/** The rules that the real lint breaks in one file of an app. */
const broken = (path: string, code: string) => {
  const app = mkdtempSync(join(root, "app-"));
  const at = join(app, path);

  mkdirSync(join(at, ".."), { recursive: true });
  writeFileSync(at, code);

  // The rules that need types or Tinker's own plugin have their tests in the apps.
  const parts = presetOverrides({}).map(({ files, rules }) => ({
    files,
    rules: Object.fromEntries(
      Object.entries(rules).filter(([rule]) => !/^(tinker|typescript)\//.test(rule)),
    ),
  }));

  writeFileSync(
    join(app, "lint.json"),
    JSON.stringify({
      plugins: ["eslint", "oxc", "import", "react", "node", "vitest"],
      categories: { correctness: "off" },
      overrides: parts,
    }),
  );

  const { stdout } = spawnSync(
    join(home, "node_modules", ".bin", "vp"),
    ["lint", "-c", join(app, "lint.json"), "--no-ignore", "--format", "json", at],
    { cwd: app, encoding: "utf8" },
  );

  return [...stdout.matchAll(/"code":\s*"([^"]+)"/g)].map(([, code]) => code);
};

test("a name unused by mistake is told, and `_` says it is on purpose", () => {
  expect(broken("src/a.ts", "export const f = (left: string) => 1;\n")).toEqual([
    "eslint(no-unused-vars)",
  ]);
  expect(broken("src/a.ts", "export const f = (_: string) => 1;\n")).toEqual([]);
});

test("an expect that tests nothing is told, and one with a message is not", () => {
  const program = (line: string) =>
    `import { expect, test } from "vitest";\ntest("a", () => {\n  ${line}\n});\n`;

  expect(broken("tests/a.test.ts", program("expect(1);"))).toEqual(["vitest(valid-expect)"]);
  expect(broken("tests/a.test.ts", program('expect(1, "one").toBe(1);'))).toEqual([]);
});
