import assert from "node:assert/strict";
import { setImmediate as turn } from "node:timers/promises";
import { z } from "zod";
import { requests } from "../five-fixes/memory.mjs";
import { data, createScope, operation, remoteData } from "../../../packages/core/dist/index.mjs";
import { memory } from "../../../packages/core/dist/testing.mjs";
import test from "node:test";

const covered = { loads: 131, first: 131, second: 131, late: undefined, last: 131 };
const separate = { loads: 130, first: 2, second: 3, late: 130, last: 1 };
async function run(whole) {
  const expected = whole ? covered : separate;
  const tasks = data({ mode: "keyed", key: (t) => ({ project: t.project, id: t.id }) });
  const board = remoteData({ tasks });
  const gate = Promise.withResolvers();
  const late = Promise.withResolvers();
  let loads = 0;
  const query = operation({
    label: "read",
    input: z.object({ project: z.string(), id: z.number().optional() }),
    run: async (_, { input }) => {
      const v = ++loads;
      if (v === 1) await gate.promise;
      if (input.id === 500) await late.promise;
      const ids = input.id === undefined ? [0, 1, 1000] : [input.id];
      return ids.map((id) => ({ project: input.project, id, v }));
    },
  });
  const server = await createScope({
    capsules: [
      board({ serve: true, load: { tasks: query } }),
      memory.server({ services: [board] }),
    ],
  }).ready;
  const tab = await createScope({
    capsules: [memory.client({ peer: server }), board({ read: memory.client })],
  }).ready;
  const project = "p";
  const part = tab.resolve(board.tasks.where({ project }));
  const stop = part.watch(() => {});
  const invalidate = (fields = {}) =>
    tab.run(board.invalidate, { input: { tasks: { project, ...fields } } });
  await turn();
  assert.equal(loads, 1);
  for (let id = 0; id < 128; id++) {
    await invalidate({ id });
  }
  assert.equal(loads, 129);
  const outstanding = invalidate({ id: 500 });
  await turn();
  if (whole) await invalidate();
  await turn();
  const after = await requests();
  assert.equal(loads, expected.loads);
  late.resolve();
  await outstanding;
  await turn();
  const settled = await requests();
  const value = (id) => part.get().find((r) => r.id === id)?.v;
  assert.equal(value(0), expected.first);
  assert.equal(value(500), expected.late);
  gate.resolve();
  await turn();
  assert.equal(value(0), expected.first);
  assert.equal(value(1000), expected.last);
  assert.equal(value(1), expected.second);
  const released = await requests();
  assert.equal(released.links, 0);
  stop();
  await tab.close();
  await server.close();
  return { after, settled };
}
await test("a whole refresh replaces finished row links under a stalled read", async () => {
  const full = await run(true);
  assert.ok(full.after.links <= 3, JSON.stringify(full));
  assert.equal(full.settled.links, 1);
});
await test("without a full refresh each row keeps its newer value", async () => {
  const partial = await run(false);
  assert.equal(partial.settled.links, 129);
});
