import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { test } from "node:test";
import * as core from "../../../packages/core/dist/index.mjs";
import { empty, late } from "./keyed.mjs";
import { exercise, invalid } from "./remote.mjs";
import { previous } from "./watch.mjs";

void test("last stop drops all previous values", async () => {
  const result = await previous(core, 256, "stop");
  assert.equal(result.open, 0);
});
void test("empty filters keep at most one shared answer", async () => {
  const result = await empty(2048, "distinct");
  assert.ok(result.distinct <= 1, JSON.stringify(result));
});
void test("closing a session ends its part and timer", async () => {
  const result = await exercise("lost");
  assert.equal(result.steps.at(-1).loads, 1);
  assert.equal(result.end, 0);
});
void test("a pending source cannot build an abandoned key", async () => {
  const result = await late(128, "leave");
  assert.equal(result.before.builds, 0);
  assert.equal((await late(128, "stay")).before.builds, 1);
});
void test("reconnects leave one stream listener", async () => {
  const result = await exercise("reopen");
  assert.ok(result.steps.at(-1).loads >= 33);
  assert.equal(result.steps.at(-1).listeners, result.start);
});
void test("ticks do not supersede a slow first read", async () => {
  const result = await exercise("slow");
  assert.equal(result.peak, 1);
  assert.equal((await exercise("fast")).steps.at(-1).loads, 33);
});
void test("refetchInterval only takes integer delays in timer range", async () => {
  for (const ms of [-1, 0.5, 2 ** 31, NaN, Infinity])
    assert.equal(await invalid(ms), true, String(ms));
  for (const ms of [0, 1, 2 ** 31 - 1]) assert.equal(await invalid(ms), false, String(ms));
});
const views = JSON.parse(
  execFileSync(process.execPath, ["--expose-gc", resolve(import.meta.dirname, "react.mjs")], {
    env: { ...process.env, NODE_ENV: "production" },
    encoding: "utf8",
  }),
);
void test("unmount releases query handles before settlement", () => {
  for (const group of views.queries) {
    assert.equal(group.starts, 1);
    assert.equal(group.waiting, 0);
  }
});
void test("unmount releases the last raw cell snapshot", () => {
  for (const group of views.snapshots) assert.equal(group.refreshed, 0, group.mode);
});
