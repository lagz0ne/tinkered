import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { test } from "node:test";
import { createScope, data } from "../../../packages/core/dist/index.mjs";

const probe = (file) =>
  execFileSync(process.execPath, ["--expose-gc", resolve(import.meta.dirname, file)], {
    encoding: "utf8",
    env: { ...process.env, NODE_ENV: "production" },
  })
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
const views = probe("views.mjs");
const [{ entry, miss, poll }] = probe("memory.mjs");
void test("a stopped keyed entry with an end frees its last value", async () => {
  const r = entry;
  assert.equal(r.cleanups, 128);
  assert.equal(r.open, 0);
});
void test("misses on a populated cell share the empty answer", async () => {
  assert.equal(miss.open, 1);
});
void test("wide writes reach the matching filter on set and delete", async () => {
  const scope = createScope();
  const items = scope.controller(data({ mode: "keyed", key: (row) => row }));
  const key = Object.fromEntries(Array.from({ length: 64 }, (_, i) => ["f" + i, i]));
  const seen = [];
  items.where({ f63: 63 }).watch((rows) => seen.push(rows.length));
  items.set(key);
  items.delete(key);
  await scope.close();
  assert.deepEqual(seen, [1, 0]);
});
void test("a stalled load keeps bounded links across later polls", async () => {
  const { steps, stopped, released, finished } = poll;
  assert.ok(finished.links <= 1, JSON.stringify(finished));
  assert.ok(steps[0].found > 0);
  assert.ok(stopped.links <= 2, JSON.stringify(stopped));
  assert.equal(steps[0].found, steps[1].found);
  assert.equal(stopped.found, steps[1].found);
  assert.equal(released.found, 0);
});
void test("suspended and committed views release all old values", () => {
  for (const r of views) {
    assert.equal(r.view, r.mode === "mounted" ? "committed" : "waiting");
    assert.equal(r.open, 0, JSON.stringify(r));
    assert.equal(r.settled, 0);
  }
});
