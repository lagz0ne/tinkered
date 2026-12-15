import assert from "node:assert/strict";
import { setImmediate as turn } from "node:timers/promises";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { createScope, data } from "../../../packages/core/dist/index.mjs";
import { count } from "../lifetime-fixes/watch.mjs";
GlobalRegistrator.register();
const { createElement: h, Suspense } = await import("react");
const { createRoot } = await import("react-dom/client");
const { flushSync } = await import("react-dom");
const { ScopeProvider, useData } = await import("../../../packages/react/dist/index.mjs");

async function run(mode, n) {
  const scope = createScope(),
    refs = [];
  const gate = Promise.withResolvers();
  const cells = Array.from({ length: n }, () => {
    const cell = data({ initial: null });
    const control = scope.controller(cell);
    control.set({ hit: 1 });
    refs.push(new WeakRef(control.get()));
    return cell;
  });
  let reads = 0;
  function View() {
    for (const cell of cells) {
      useData(cell, mode === "selected" ? (value) => value.hit : undefined);
      reads++;
    }
    if (mode !== "mounted") throw gate.promise;
    return "committed";
  }
  const container = document.createElement("div"),
    root = createRoot(container);
  flushSync(() =>
    root.render(h(ScopeProvider, { scope }, h(Suspense, { fallback: "waiting" }, h(View)))),
  );
  const view = container.textContent;
  root.unmount();
  await turn();
  for (const cell of cells) scope.controller(cell).set(null);
  const open = await count(refs);
  gate.resolve();
  await turn();
  const settled = await count(refs);
  await scope.close();
  assert.ok(reads >= n);
  return { mode, n, view, open, settled, closed: await count(refs) };
}
for (const n of [16, 128])
  for (const mode of ["mounted", "selected", "suspended"])
    console.log(JSON.stringify(await run(mode, n)));
await GlobalRegistrator.unregister();
