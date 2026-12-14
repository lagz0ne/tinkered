import { createScope, resource, data } from "../../../packages/core/dist/index.mjs";
import { count } from "./watch.mjs";
import { setImmediate as turn } from "node:timers/promises";

async function late(n, mode) {
  const s = createScope(),
    gate = Promise.withResolvers();
  const slow = resource({ label: "slow", factory: () => gate.promise });
  const refs = [];
  let builds = 0,
    ends = 0;
  const item = resource({
    label: "queued",
    config: {},
    depends: { slow },
    factory: (_, ctx) => {
      const value = { id: ++builds };
      refs.push(new WeakRef(value));
      ctx.defer(() => ends++);
      return value;
    },
  });
  function join() {
    const stop = s.resolve(item).watch(() => {});
    if (mode === "leave") stop();
  }
  for (let i = 0; i < n; i++) join();
  const closing = mode === "close" ? s.close() : undefined;
  gate.resolve(1);
  await turn();
  const kept = await count(refs);
  const before = { builds, ends, kept };
  await (closing ?? s.close());
  return { mode, n, before, after: { ends, kept: await count(refs) } };
}

async function empty(n, mode) {
  const refs = [];
  const cell = data({ mode: "keyed", key: (x) => x });
  const s = createScope(),
    c = s.controller(cell);
  if (mode === "nonempty") c.set({ id: -1 });
  for (let i = 0; i < n; i++)
    refs.push(new WeakRef(c.where({ id: mode === "repeat" ? 1 : i }).get()));
  const open = await count(refs);
  c.set({ id: -2 });
  await s.close();
  const closed = await count(refs);
  return {
    mode,
    n,
    distinct: new Set(refs.map((r) => r.deref()).filter(Boolean)).size,
    open,
    closed,
    label: cell.label,
  };
}
export { late, empty };
