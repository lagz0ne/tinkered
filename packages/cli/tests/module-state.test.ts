import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterAll, expect, test } from "vite-plus/test";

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

/** The lane's shape (#88): a start hook keeps a session in a module-level `let`. */
const shared = [
  `import { capsule, operation, type Scope } from "@tinkered/core";`,
  ``,
  `let mailSession: Scope.Handle | undefined;`,
  `let sent = 0;`,
  ``,
  `const send = operation({`,
  `  label: "mail.send",`,
  `  run: () => {`,
  `    sent += 1;`,
  `    return mailSession ? sent : 0;`,
  `  },`,
  `});`,
  ``,
  `export const mail = capsule({`,
  `  label: "mail",`,
  `  exports: { send },`,
  `  hooks: {`,
  `    async start({ next, session }) {`,
  `      const done = await next();`,
  `      mailSession = session({}, { role: "worker", explain: "Sends mail" });`,
  `      return done;`,
  `    },`,
  `  },`,
  `});`,
].join("\n");

/** A module-level `let` that no unit writes: a plain module may keep its own state. */
const plain = [
  `import { operation } from "@tinkered/core";`,
  ``,
  `let ready = false;`,
  `ready = true;`,
  ``,
  `export const ping = operation({ label: "ping", run: () => ready });`,
].join("\n");

test("a module-level let that no unit writes is no finding", { timeout: 60_000 }, () => {
  const { code, out } = main(["check", appOf({ "src/ops.ts": plain })], "/");

  expect(findings(out)).toEqual([]);
  expect(code).toBe(0);
});

test(
  "an operation or a hook that writes a module-level let is one finding per write (#88)",
  { timeout: 60_000 },
  () => {
    const { code, out } = main(["check", appOf({ "src/mail.ts": shared })], "/");

    expect(code).toBe(1);
    expect(findings(out)).toEqual([
      "src/mail.ts:9 tinker/module-state `operation` code writes `sent`, a module-level variable",
      "src/mail.ts:20 tinker/module-state `capsule` code writes `mailSession`, a module-level variable",
    ]);
    expect(out).toContain("tinker check: graph failed");
  },
);

/** An app with these files, its `tinker.graph` written as the code is. */
function appOf(files: Record<string, string>) {
  const folder = mkdtempSync(join(tmpdir(), "tinker-module-state-"));
  folders.push(folder);
  symlinkSync(at("node_modules"), join(folder, "node_modules"));

  mkdirSync(join(folder, "src"));
  for (const [path, text] of Object.entries({ ...configs, ...files })) {
    writeFileSync(join(folder, path), text);
  }
  main(["graph", folder, "--write"], "/");
  return folder;
}

/** The head of each finding: path, line, rule id and what is there. */
const findings = (out: string) => out.split("\n").filter((line) => /^\S+:\d+ /.test(line));
