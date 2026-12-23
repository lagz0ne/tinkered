// node --test scripts/warm-mutation/warm.test.mjs (Bun on the PATH)
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before, test } from "node:test";

import { WarmRunner } from "./runner.mjs";

/** The switch that Stryker writes around a mutated expression. */
const either = (id, mutated, original) =>
  `(stryMutAct_9fa48("${id}") ? ${mutated} : (stryCov_9fa48("${id}"), ${original}))`;

const FILES = {
  "package.json": "{}",
  "src/main.ts": `
    export const label = ${either(0, '""', '"core"')};
    export const add = (a: number, b: number) => ${either(1, "a - b", "a + b")};
    export const later = (run: () => void) => setTimeout(run, ${either(2, "7_200_000", "3_600_000")});
    export const same = (a: number) => ${either(3, "a * 1", "a")};
    export function count(to: number) {
      let at = 0;
      while (at < to) at = ${either(4, "at", "at + 1")};
      return at;
    }
    let open = 0;
    export const unit = () => {
      open++;
      ${either(5, "0", "open--")};
      return {};
    };
    export const isOpen = () => open > 0;
    export function spin(to: number) {
      let at = 0;
      const step = ${either(6, "0", "1")};
      while (at < to) at += step;
      return at;
    }
    export const never = () => ${either(7, "1", "2")};
  `,
  "src/late.ts": `export const late = ${either(8, '"mutated"', '"late"')};`,
  "tests/a.test.ts": `
    import { expect, test } from "vitest";
    import { add, count, label, later, same, spin, unit } from "@/main";
    const made = unit();
    test("adds", () => { expect(add(1, 2)).toBe(3); expect(made).toEqual({}); });
    test("waits an hour", async () => {
      const start = Date.now();
      await new Promise<void>((done) => later(done));
      expect(Date.now() - start).toBe(3_600_000);
    }, 4_000_000);
    test("keeps a number", () => { expect(same(4)).toBe(4); });
    test("counts", () => { expect(count(3)).toBe(3); });
    test("spins", () => { expect(spin(3)).toBe(3); });
    test("has a label", () => { expect(label.length).toBeGreaterThan(-1); });
  `,
  "tests/b.test.ts": `
    import { expect, test } from "vitest";
    import { isOpen } from "@/main";
    let first = false;
    test("comes first in its file", () => { first = true; });
    test("needs the test before it", () => { expect(first).toBe(true); });
    test("sees no open unit", () => { expect(isOpen()).toBe(false); });
  `,
  "tests/c.test.ts": `
    import { expect, test } from "vitest";
    test("loads a module late", async () => { expect((await import("@/late")).late).toBe("late"); });
  `,
};

const root = mkdtempSync(join(tmpdir(), "warm-"));
const runner = new WarmRunner({ warm: { alias: { "@/": "src/" } } }, root);
let dry;

before(async () => {
  for (const [path, text] of Object.entries(FILES)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  dry = await runner.dryRun();
});

after(() => {
  runner.dispose();
  rmSync(root, { recursive: true });
});

const testsOf = (id) =>
  dry.tests.filter((test) => dry.mutantCoverage.perTest[test.id][id]).map((test) => test.id);

/** Runs one mutant as Stryker does: with the tests that reach it, or with all when it is static. */
function run(id, options = {}) {
  const isStatic = dry.mutantCoverage.static[id] !== undefined;
  return runner.mutantRun({
    activeMutant: { id: String(id) },
    sandboxFileName: join(root, id === 8 ? "src/late.ts" : "src/main.ts"),
    testFilter: isStatic ? undefined : testsOf(id),
    ...options,
  });
}

test("the dry run is green, in no real time", () => {
  assert.equal(dry.status, "complete");
  assert.equal(dry.tests.length, 10);
  assert.deepEqual(
    dry.tests.filter((test) => test.status !== 0),
    [],
  );
  assert.ok(dry.tests.every((test) => test.timeSpentMs < 1000));
});

test("a mutant that runs at load is static; one that no test runs has no hits", () => {
  assert.deepEqual(Object.keys(dry.mutantCoverage.static), ["0", "5", "8"]);
  assert.deepEqual(testsOf(1), ["tests/a.test.ts adds"]);
  assert.deepEqual(testsOf(7), []);
});

test("a wrong result kills the mutant, and names the test", async () => {
  const result = await run(1);
  assert.equal(result.status, "killed");
  assert.deepEqual(result.killedBy, ["tests/a.test.ts adds"]);
});

test("a mutant in a long wait dies at once", async () => {
  const start = performance.now();
  assert.equal((await run(2)).status, "killed");
  assert.ok(performance.now() - start < 1000);
});

test("an equal mutant survives, also a static one", async () => {
  assert.equal((await run(3)).status, "survived");
  assert.equal((await run(0)).status, "survived");
});

test("a loop with no end is a timeout: by its hits, or by its silence", async () => {
  assert.equal((await run(4, { hitLimit: 300 })).status, "timeout");
  const hung = await run(6);
  assert.deepEqual(hung, { status: "timeout", reason: "A test hung" });
  assert.equal((await run(1)).status, "killed");
});

test("state that a file's load leaves in Core reaches the tests of other files", async () => {
  const result = await run(5);
  assert.equal(result.status, "killed");
  assert.deepEqual(result.killedBy, ["tests/b.test.ts sees no open unit"]);
});

test("the next mutant gets a new Core", async () => {
  await run(5);
  assert.equal((await run(0)).status, "survived");
});

test("a late import is part of Core", async () => {
  assert.equal((await run(8)).status, "killed");
});
