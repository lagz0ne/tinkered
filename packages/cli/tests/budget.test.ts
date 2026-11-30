import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterAll, expect, test } from "vite-plus/test";

import { main } from "@/index";

/** This package's `node_modules`: an app links it, so it has `vp` and `zod`. */
const modules = fileURLToPath(new URL("../node_modules", import.meta.url));

const folders: string[] = [];

afterAll(() => {
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});

/** A page with no tsconfig and no lint config: only Tinker's own stages run. */
function appOf(files: Record<string, string>) {
  const folder = mkdtempSync(join(tmpdir(), "tinker-budget-"));
  folders.push(folder);
  symlinkSync(modules, join(folder, "node_modules"));

  const all = {
    "package.json": JSON.stringify({ name: "app", private: true, type: "module" }),
    "cmds/index.html": `<script type="module" src="./main.js"></script>`,
    ...files,
  };
  for (const [path, text] of Object.entries(all)) {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), text);
  }
  return folder;
}

/** 24 KB that gzip cannot fold: the same seed gives the same text. */
const heavy = (() => {
  let seed = 7;
  const words = Array.from({ length: 3000 }, () => {
    seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
    return seed.toString(16).padStart(8, "0");
  });
  return `export const heavy = ${JSON.stringify(words.join(""))};\n`;
})();

const limited = (entry: string, limit: string) =>
  JSON.stringify({ budgets: { [entry]: { limit, reason: "a test" } } });

const ranOf = (out: string) => out.split("\n").find((line) => line.startsWith("ran:"));

test(
  "a page under the default 170 KB names its start size on the ran line",
  { timeout: 60_000 },
  () => {
    const folder = appOf({ "cmds/main.js": `document.body.append("hi");\n` });

    const { out } = main(["check", folder], "/");

    expect(ranOf(out)).toMatch(/^ran: rules \(0 files\), budget \(cmds\/index\.html 0\.\d KB\)$/);
  },
);

test(
  "a page over its limit fails the budget stage with its size and its biggest package",
  { timeout: 60_000 },
  () => {
    const folder = appOf({
      "tinker.json": limited("cmds/index.html", "10 KB"),
      "cmds/main.js": `import { heavy } from "./heavy.js";\ndocument.body.append(heavy);\n`,
      "cmds/heavy.js": heavy,
    });

    const { code, out } = main(["check", folder], "/");

    expect(code).toBe(1);
    expect(out.split("\n")[0]).toMatch(
      /^cmds\/index\.html:1 tinker\/budget start \d+\.\d KB gzip, over 10 KB; most \(raw\): \(app\) \d+\.\d KB$/,
    );
    expect(out).toContain("\ntinker check: budget failed.\n");
  },
);

test("a chunk that only an import() reaches is not start code", { timeout: 60_000 }, () => {
  const folder = appOf({
    "tinker.json": limited("cmds/index.html", "10 KB"),
    "cmds/main.js": `document.onclick = () => import("./heavy.js").then(({ heavy }) => heavy);\n`,
    "cmds/heavy.js": heavy,
  });

  const { out } = main(["check", folder], "/");

  expect(ranOf(out)).toMatch(/budget \(cmds\/index\.html \d\.\d KB\)$/);
});

test("a listed cmd counts each package it bundles, minified", { timeout: 60_000 }, () => {
  const folder = appOf({
    "tinker.json": limited("cmds/tool.ts", "1 KB"),
    "cmds/main.js": `document.body.append("hi");\n`,
    "cmds/tool.ts": `import { z } from "zod";\nconsole.log(z.string().parse(process.argv[2]));\n`,
  });

  const { code, out } = main(["check", folder], "/");

  expect(code).toBe(1);
  expect(out.split("\n")[0]).toMatch(
    /^cmds\/tool\.ts:1 tinker\/budget start \d+\.\d KB min, over 1 KB; most \(raw\): zod /,
  );
});

test("a budget for a file that is not there, or a limit not in KB, is a bad config", () => {
  const missing = appOf({ "tinker.json": limited("cmds/gone.ts", "10 KB") });
  const unit = appOf({ "tinker.json": limited("cmds/index.html", "170kb") });

  const gone = main(["check", missing], "/");
  const bad = main(["check", unit], "/");

  expect(gone).toEqual({
    code: 2,
    out: "",
    err: "tinker.json: budgets names cmds/gone.ts, which is not there\n",
  });
  expect(bad.code).toBe(2);
  expect(bad.err).toMatch(/^tinker\.json: `budgets` maps/);
});
