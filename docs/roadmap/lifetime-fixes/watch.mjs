import assert from "node:assert/strict";
import { setImmediate as turn } from "node:timers/promises";

export async function count(refs) {
  for (let i = 0; i < 4; i++) {
    await turn();
    global.gc();
  }
  return refs.filter((r) => r.deref() !== undefined).length;
}

export async function previous({ createScope, data }, n, mode) {
  const scope = createScope(),
    cell = data({ initial: null }),
    c = scope.controller(cell);
  const refs = [];
  async function visit(i) {
    c.set({ i, payload: Array(256).fill(i) });
    refs.push(new WeakRef(c.get()));
    const child = scope.createSession();
    if (mode === "stop") {
      const leave = child.controller(cell).watch(() => {});
      leave();
      leave();
    } else if (mode === "read") child.controller(cell).get();
    else {
      child.controller(cell).watch(() => {});
      await child.close();
    }
  }
  for (let i = 0; i < n; i++) await visit(i);
  c.set(null);
  const open = await count(refs);
  const seen = [];
  const child = scope.createSession();
  const stop = child.controller(cell).watch((a, b) => seen.push([a, b]));
  c.set(1);
  const late = child.controller(cell).watch(() => {});
  await child.close();
  const fresh = scope.createSession();
  fresh.controller(cell).watch((a, b) => seen.push([a, b]));
  stop();
  late();
  c.set(2);
  assert.deepEqual(seen, [
    [1, null],
    [2, 1],
  ]);
  await scope.close();
  return { n, mode, open, closed: await count(refs) };
}
