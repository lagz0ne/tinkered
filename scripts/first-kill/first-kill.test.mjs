// node --test scripts/first-kill/first-kill.test.mjs
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";

/** The runner resolves Stryker's Vitest runner from the package it runs in. */
process.chdir(fileURLToPath(new URL("../../packages/react", import.meta.url)));

const { FirstKill } = await import("./runner.mjs");
const { Killers } = await import("./killers.mjs");
const folder = mkdtempSync(join(tmpdir(), "first-kill-"));

before(() => {
  process.chdir(folder);
  mkdirSync(".engine-memo");
});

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

/** Mutant `7` runs when `slow` loads and in the test of `middle`; no other file reaches it. */
const coverageOf = (name) =>
  ({
    slow: { static: { 7: 1 }, perTest: {} },
    middle: { static: {}, perTest: { [`${join(process.cwd(), "middle.test.ts")}#d`]: { 7: 1 } } },
    quick: { static: {}, perTest: {} },
  })[name];

/** A mutant on this line of `src/a.ts`. */
const at = (line, id = "1", replacement = "true") => ({
  activeMutant: { id, mutatorName: "BooleanLiteral", replacement, location: { start: { line } } },
  sandboxFileName: join(process.cwd(), "src/a.ts"),
});

/**
 * A runner whose answer per file is known. It keeps each run: the file, its tests, the limits.
 * A file in `unloaded` fails with that message before it has a test. A run with no mutant passes,
 * but for a test in `needy`, which needs another test before it.
 */
async function setup(answers, unloaded = {}, { needy = [], kills = [] } = {}) {
  const runs = [];
  let files = ["slow", "middle", "quick"].map((name) => ({
    filepath: join(process.cwd(), `${name}.test.ts`),
    meta: { mutantCoverage: coverageOf(name) },
  }));
  const projects = [
    { config: { browser: { enabled: true }, testTimeout: 8000 } },
    { config: { browser: { enabled: false }, testTimeout: 5000 } },
  ];

  const runner = new FirstKill(
    {
      ctx: {
        projects,
        state: { getFiles: () => files },
        given: {},
        provide(name, value) {
          this.given[name] = value;
        },
      },
      dryRun: async () => ({ status: "complete", tests: TESTS }),
      async mutantRun({ testFilter, activeMutant }) {
        if (activeMutant.id === "none") {
          return { status: needy.includes(testFilter[0]) ? "killed" : "survived" };
        }
        const [file] = testFilter[0].split(".");
        runs.push({
          file,
          tests: testFilter.length,
          limits: projects.map((p) => p.config.testTimeout),
        });
        const message = unloaded[file];
        files = [
          { result: message ? { state: "fail", errors: [{ message }] } : { state: "pass" } },
        ];
        if (message) return { status: "survived", nrOfTests: 0 };

        const answer = answers[file] ?? { status: "survived" };
        if (answer instanceof Error) throw answer;
        return { nrOfTests: testFilter.length, ...answer };
      },
    },
    new Killers(kills),
  );

  await runner.dryRun({});
  return { runner, runs, files: () => runs.splice(0).map(({ file }) => file) };
}

const all = { ...at(1), testFilter: TESTS.map(({ id }) => id) };

void test("files run cheapest first, and the first kill ends the mutant", async () => {
  const { runner, files } = await setup({
    middle: { status: "killed", killedBy: ["middle.test.ts#d"] },
  });

  const result = await runner.mutantRun(all);

  assert.deepEqual(result, {
    status: "killed",
    killedBy: ["middle.test.ts#d"],
    nrOfTests: 2,
  });
  assert.deepEqual(files(), ["quick", "middle"]);
});

void test("a file that kills often goes before a cheaper one that never does", async () => {
  const { runner, files } = await setup({ middle: { status: "timeout" } });
  for (let i = 0; i < 4; i++) await runner.mutantRun(all);
  files();

  await runner.mutantRun(all);

  assert.deepEqual(files(), ["middle"]);
});

void test("a mutant survives when the tests of every file pass", async () => {
  const { runner, files } = await setup({});

  assert.deepEqual(await runner.mutantRun(all), { status: "survived", nrOfTests: 4 });
  assert.deepEqual(files(), ["quick", "middle", "slow"]);
});

void test("a static mutant runs all tests of a file that loads it, and in others the tests that reach it", async () => {
  const { runner, runs } = await setup({});

  assert.deepEqual(await runner.mutantRun(at(1, "7")), { status: "survived", nrOfTests: 3 });
  assert.deepEqual(
    runs.map(({ file, tests }) => [file, tests]),
    [
      ["middle", 1],
      ["slow", 2],
    ],
  );
});

const killed = { status: "killed", killedBy: ["slow.test.ts#b"] };

void test("the test that killed the nearest mutant runs first, and alone", async () => {
  const { runner, runs } = await setup({ slow: killed });
  await runner.mutantRun(all);
  runs.splice(0);

  assert.deepEqual(await runner.mutantRun({ ...all, ...at(3) }), { ...killed, nrOfTests: 1 });
  assert.deepEqual(
    runs.map(({ file, tests }) => [file, tests]),
    [["slow", 1]],
  );
});

void test("a kill of an earlier run gives the first test, the nearest line and the same change first", async () => {
  const kill = (line, change, test) => ({ file: "src/a.ts", line, change, test });
  const kills = [
    kill(9, "BooleanLiteral true", "quick.test.ts#c"),
    kill(2, "BooleanLiteral false", "middle.test.ts#d"),
    kill(2, "BooleanLiteral true", "slow.test.ts#a"),
  ];
  const { runner, files } = await setup(
    { quick: { status: "killed", killedBy: ["quick.test.ts#c"] } },
    {},
    { kills },
  );

  assert.equal((await runner.mutantRun({ ...all, ...at(1) })).status, "killed");
  assert.deepEqual(files(), ["slow", "middle", "quick"]);
});

void test("a test that needs another test before it gives no kill alone, and is not asked again", async () => {
  const kills = [{ file: "src/a.ts", line: 1, change: "", test: "slow.test.ts#b" }];
  const { runner, runs } = await setup({ slow: killed }, {}, { kills, needy: ["slow.test.ts#b"] });
  const ran = async () => {
    await runner.mutantRun(all);
    return runs.splice(0).map(({ file, tests }) => `${file} ${tests}`);
  };

  assert.deepEqual(await ran(), ["slow 1", "quick 1", "middle 1", "slow 2"]);
  assert.deepEqual(await ran(), ["quick 1", "middle 1", "slow 2"]);
});

void test("a mutant whose process ended in a hang is a timeout, and runs no test again", async () => {
  const { runner, runs } = await setup({});
  writeFileSync("first-kill-hung-1", "slow.test.ts");

  const result = await runner.mutantRun(all);
  rmSync("first-kill-hung-1");

  assert.deepEqual(result, { status: "timeout", reason: "slow.test.ts did not end" });
  assert.deepEqual(runs, []);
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
  const { runner } = await setup({ quick: new Error("broke"), slow: killed });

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

void test("a file that asks the engine something new runs again with a real engine", async () => {
  const { runner } = await setup({});
  const { ctx } = runner.inner;
  const modes = [];
  runner.inner.mutantRun = async ({ testFilter }) => {
    modes.push([testFilter[0].split(".")[0], ctx.given.engineMemo]);
    if (testFilter[0] !== "middle.test.ts#d" || ctx.given.engineMemo === "off") {
      return { status: "survived", nrOfTests: testFilter.length };
    }
    writeFileSync(`.engine-memo/missed-${process.pid}`, "");
    return { status: "killed", killedBy: testFilter };
  };

  const { status } = await runner.mutantRun(all);

  assert.equal(status, "survived");
  assert.deepEqual(modes, [
    ["quick", "answer"],
    ["middle", "answer"],
    ["middle", "off"],
    ["slow", "answer"],
  ]);
});
