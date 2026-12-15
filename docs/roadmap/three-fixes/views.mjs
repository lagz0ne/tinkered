import test from "node:test";
import assert from "node:assert/strict";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { count } from "../lifetime-fixes/watch.mjs";
import { createScope, data } from "../../../packages/core/dist/index.mjs";
GlobalRegistrator.register();
const { createElement: h } = await import("react");
const { createRoot } = await import("react-dom/client");
const { flushSync } = await import("react-dom");
const { ScopeProvider, useData } = await import("../../../packages/react/dist/index.mjs");
const select = (x) => x?.id;
async function run(replace) {
  const scope = createScope();
  const refs = [];
  const cells = Array.from({ length: 128 }, (_, id) => {
    const old = data({ initial: null }),
      next = data({ initial: null });
    const value = { id };
    refs.push(new WeakRef(value));
    scope.controller(old).set(value);
    scope.controller(next).set({ id: 1000 + id });
    return { old, next };
  });
  function View({ id, step }) {
    const { old, next } = cells[id];
    const value = useData(step && replace ? next : old, step ? undefined : select);
    return h("i", null, step ? value?.id : value);
  }
  const div = document.createElement("div");
  const root = createRoot(div);
  const draw = (step) =>
    flushSync(() =>
      root.render(
        h(
          ScopeProvider,
          { scope },
          cells.map((_, id) => h(View, { key: id, id, step })),
        ),
      ),
    );
  draw(0);
  draw(1);
  flushSync(() => {
    for (const { old } of cells) scope.controller(old).set({ id: 2000 });
  });
  for (let i = 2; i < 7; i++) draw(i);
  assert.equal(div.firstChild.textContent, replace ? "1000" : "2000");
  const live = await count(refs);
  flushSync(() => scope.controller(replace ? cells[0].next : cells[0].old).set({ id: 9999 }));
  assert.equal(div.firstChild.textContent, "9999");
  root.unmount();
  const gone = await count(refs);
  await scope.close();
  return { live, gone };
}
for (const replace of [false, true]) {
  await test(`a raw read drops the selected snapshot on ${replace ? "a new" : "the same"} cell`, async () => {
    const result = await run(replace);
    assert.equal(result.gone, 0);
    assert.equal(result.live, 0);
  });
}
await GlobalRegistrator.unregister();
