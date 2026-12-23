// node --test scripts/first-kill/first-kill.test.mjs
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";

/** The runner resolves Stryker's Vitest runner from the package it runs in. */
process.chdir(fileURLToPath(new URL("../../packages/react", import.meta.url)));

const { FirstKill } = await import("./runner.mjs");
const folder = mkdtempSync(join(tmpdir(), "first-kill-"));

before(() => process.chdir(folder));

after(() => {
  process.chdir(tmpdir());
  rmSync(folder, { recursive: true, force: true });
});

const TESTS = [
  { id: "slow.test.ts#a", timeSpentMs: 900 },
  { id: "slow.test.ts#b", timeSpentMs: 100 },
  { id: "quick.test.ts#c", timeSpentMs: 10 },
  { id: "middle.test.ts#d", timeSpentMs: 200 },
];

/**
 * A runner whose answer per file is known. It keeps each run: the file, its tests, the limits.
 * A file in `unloaded` fails with that message before it has a test.
 */
async function setup(answers, unloaded = {}) {
  const runs = [];
  let files = [];
  const projects = [
    { config: { browser: { enabled: true }, testTimeout: 8000 } },
    { config: { browser: { enabled: false }, testTimeout: 5000 } },
  ];

  const runner = new FirstKill({
    ctx: { projects, state: { getFiles: () => files } },
    dryRun: async () => ({ status: "complete", tests: TESTS }),
    async mutantRun({ testFilter }) {
      const [file] = testFilter[0].split(".");
      runs.push({
        file,
        tests: testFilter.length,
        limits: projects.map((p) => p.config.testTimeout),
      });
      const message = unloaded[file];
      files = [{ result: message ? { state: "fail", errors: [{ message }] } : { state: "pass" } }];
      if (message) return { status: "survived", nrOfTests: 0 };

      const answer = answers[file] ?? { status: "survived" };
      if (answer instanceof Error) throw answer;
      return { nrOfTests: testFilter.length, ...answer };
    },
  });

  await runner.dryRun({});
  return { runner, runs, files: () => runs.splice(0).map(({ file }) => file) };
}

const all = { testFilter: TESTS.map(({ id }) => id) };

void test("files run cheapest first, and the first kill ends the mutant", async () => {
  const { runner, files } = await setup({ middle: { status: "killed", killedBy: ["d"] } });

  const result = await runner.mutantRun(all);

  assert.deepEqual(result, { status: "killed", killedBy: ["d"], nrOfTests: 2 });
  assert.deepEqual(files(), ["quick", "middle"]);
});

void test("a file that kills often goes before a cheaper one that never does", async () => {
  const { runner, files } = await setup({ middle: { status: "timeout" } });
  for (let i = 0; i < 4; i++) await runner.mutantRun(all);
  files();

  await runner.mutantRun(all);

  assert.deepEqual(files(), ["middle"]);
});

void test("a mutant survives when the tests of every file pass; a static one runs them all", async () => {
  const { runner, files } = await setup({});

  assert.deepEqual(await runner.mutantRun({}), { status: "survived", nrOfTests: 4 });
  assert.deepEqual(files(), ["quick", "middle", "slow"]);
});

void test("a file that no longer loads is a kill, as `vitest run` fails on it", async () => {
  const { runner, files } = await setup({}, { middle: "no export" });

  assert.deepEqual(await runner.mutantRun(all), {
    status: "killed",
    killedBy: ["middle.test.ts#d"],
    failureMessage: "no export",
    nrOfTests: 1,
  });
  assert.deepEqual(files(), ["quick", "middle"]);
});

void test("a file that breaks does not hide a kill in another file", async () => {
  const { runner } = await setup({ quick: new Error("broke"), slow: { status: "killed" } });

  assert.equal((await runner.mutantRun(all)).status, "killed");
});

void test("with no kill, the break reaches Stryker as its own runner gives it", async () => {
  const thrown = await setup({ quick: new Error("broke") });
  const told = await setup({ quick: { status: "error", errorMessage: "broke" } });

  await assert.rejects(thrown.runner.mutantRun(all), /broke/);
  assert.equal((await told.runner.mutantRun(all)).status, "error");
});

void test("a browser test waits 3 s and 3 times its own time; a Node test keeps its limit", async () => {
  const { runner, runs } = await setup({});

  await runner.mutantRun(all);

  assert.deepEqual(
    runs.map(({ limits }) => limits),
    [
      [3030, 5000],
      [3600, 5000],
      [5700, 5000],
    ],
  );
});
