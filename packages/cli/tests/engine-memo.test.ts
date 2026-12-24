import childProcess from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { API } from "typescript-api/sync";
import { afterAll, beforeAll, expect, test } from "vitest";

import { main } from "@/index";

import { engineMemo, missedFile } from "./engine-memo";

const folders: string[] = [];
const { spawn } = childProcess;

/** The engines that started. */
let engines = 0;

const at = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url));

function folder() {
  const path = mkdtempSync(join(tmpdir(), "engine-memo-"));
  folders.push(path);
  return path;
}

const filesOf = (label: string) => ({
  "package.json": JSON.stringify({ name: "app", private: true, type: "module" }),
  "tsconfig.json": JSON.stringify({ extends: at("base/tsconfig.json"), include: ["src"] }),
  "src/one.ts": `
    import { operation } from "@tinkered/core";
    export const ${label} = operation({ label: "${label}", run: () => "é" });
  `,
});

/** An app with one operation, in a new folder each time. */
function appOf(label: string) {
  const app = folder();
  mkdirSync(join(app, "src"));
  symlinkSync(at("node_modules"), join(app, "node_modules"));

  for (const [path, text] of Object.entries(filesOf(label))) writeFileSync(join(app, path), text);
  return app;
}

const graphOf = (app: string) => main(["graph", app], "/").out;

const store = folder();

beforeAll(() => {
  Object.assign(childProcess, {
    spawn: (...call: Parameters<typeof spawn>) => {
      engines += 1;
      return spawn(...call);
    },
  });
});

afterAll(() => {
  for (const path of folders) rmSync(path, { recursive: true, force: true });
});

test("an app with the same files gets the kept answers, and no engine starts", async () => {
  await engineMemo(store, "keep");
  const real = graphOf(appOf("sent"));
  await engineMemo(store, "answer");
  engines = 0;

  const kept = graphOf(appOf("sent"));

  expect(real).toContain("sent ");
  expect(kept).toBe(real);
  expect(engines).toBe(0);
  expect(existsSync(missedFile(store))).toBe(false);
});

test("an app with other files gets an engine", async () => {
  await engineMemo(store, "answer");
  engines = 0;

  expect(graphOf(appOf("left"))).toContain("left ");
  expect(engines).toBe(1);
});

test("a request that no kept run has at its place leaves its sign", async () => {
  await engineMemo(store, "keep");
  graphOf(appOf("sent"));
  await engineMemo(store, "answer");

  const api = new API({ cwd: appOf("sent") });

  expect(() => api.createSnapshot({})).toThrow("no kept run");
  expect(existsSync(missedFile(store))).toBe(true);
});
