import assert from "node:assert/strict";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { createScope, resource, data } from "../../../packages/core/dist/index.mjs";
import { count } from "./watch.mjs";
GlobalRegistrator.register();
const { createElement: h } = await import("react");
const { createRoot } = await import("react-dom/client");
const { flushSync } = await import("react-dom");
const { ScopeProvider, useResource, useData } =
  await import("../../../packages/react/dist/index.mjs");

function display(s, View, n) {
  const root = createRoot(document.createElement("div"));
  for (let i = 0; i < n; i++) {
    flushSync(() => root.render(h(ScopeProvider, { scope: s }, h(View, { key: i }))));
  }
  root.unmount();
}

async function queries(n) {
  const s = createScope(),
    gate = Promise.withResolvers(),
    refs = [];
  let starts = 0;
  const slow = resource({
    label: "slow",
    factory: () => {
      starts++;
      return gate.promise;
    },
  });
  function Panel() {
    const value = useResource(slow, { suspense: false });
    assert.equal(value.status, "pending");
    refs.push(new WeakRef(value));
    return null;
  }
  display(s, Panel, n);
  const waiting = await count(refs);
  gate.resolve(1);
  await gate.promise;
  const settled = await count(refs);
  await s.close();
  return { n, starts, waiting, settled };
}
async function snapshots(mode, n) {
  const s = createScope(),
    refs = [];
  const cells = Array.from({ length: n }, (_, i) => {
    const cell = data({ initial: null, label: "row" + i });
    const row = { i, payload: Array(256).fill(i) };
    refs.push(new WeakRef(row));
    s.controller(cell).set(row);
    return cell;
  });
  const pick = (row) => row.i;
  function Row({ cell }) {
    useData(cell, mode === "selected" ? pick : undefined);
    return null;
  }
  function Panel() {
    return cells.map((cell, i) => h(Row, { key: i, cell }));
  }
  display(s, Panel, 1);
  for (const cell of cells) s.controller(cell).set(null);
  const afterWrite = await count(refs);
  for (const cell of cells) s.controller(cell).watch(() => {})();
  const refreshed = await count(refs);
  await s.close();
  return { mode, n, afterWrite, refreshed, closed: await count(refs) };
}
const results = { queries: [], snapshots: [] };
for (const n of [16, 128]) results.queries.push(await queries(n));
for (const mode of ["raw", "selected"]) results.snapshots.push(await snapshots(mode, 128));
console.log(JSON.stringify(results));
await GlobalRegistrator.unregister();
