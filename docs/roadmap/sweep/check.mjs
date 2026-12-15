import assert from "node:assert/strict";
import { setImmediate as turn } from "node:timers/promises";
import { z } from "zod";
import {
  createScope,
  data,
  operation,
  remoteData,
  resource,
  tag,
} from "../../../packages/core/dist/index.mjs";
import { memory } from "../../../packages/core/dist/testing.mjs";
import { requests } from "../five-fixes/memory.mjs";
import { count } from "../lifetime-fixes/watch.mjs";

const n = 128;

async function readers() {
  const scope = createScope();
  const gate = Promise.withResolvers();
  const shared = resource({ label: "shared", factory: () => gate.promise });
  const row = resource({
    label: "row",
    config: { id: tag({ label: "id" }).required },
    depends: { shared },
    factory: ({ shared }) => shared,
  });
  const waits = new Set();
  const refs = [];
  async function visit(id) {
    const session = scope.createSession();
    const reader = session.resolve(row({ id }));
    refs.push(new WeakRef(reader));
    try {
      reader.get();
      assert.fail("the load is still pending");
    } catch (error) {
      assert.ok(error instanceof Promise);
      waits.add(error);
    }
    await session.close();
  }

  for (let id = 0; id < n; id++) await visit(id);
  const live = await count(refs);
  gate.resolve(1);
  await Promise.all(waits);
  await scope.close();
  console.log({ sessions: n, waits: waits.size, live });
  assert.equal(waits.size, 1);
  assert.equal(live, 0);
}

async function overlap() {
  const rows = data({ mode: "keyed", key: ({ project, id }) => ({ project, id }) });
  const board = remoteData({ rows });
  const gate = Promise.withResolvers();
  const load = operation({
    label: "read",
    input: z.object({ project: z.number(), id: z.number().optional() }),
    run: async () => {
      await gate.promise;
      return [];
    },
  });
  const server = await createScope({
    capsules: [board({ serve: true, load: { rows: load } }), memory.server({ services: [board] })],
  }).ready;
  const client = await createScope({
    capsules: [memory.client({ peer: server }), board({ read: memory.client })],
  }).ready;
  const project = 1;
  const stop = client.resolve(board.rows.where({ project })).watch(() => {});
  await turn();

  const pending = Array.from({ length: n }, (_, id) =>
    client.run(board.invalidate, { input: { rows: id % 2 ? { project } : { project, id } } }),
  );
  await turn();
  const before = await requests();
  gate.resolve();
  await Promise.all(pending);
  await turn();
  const after = await requests();
  stop();
  await client.close();
  await server.close();
  console.log({ refreshes: n, before, after });
  assert.equal(before.found, n + 1);
  assert.ok(before.links <= 2 * n);
  assert.deepEqual(after, { found: 0, links: 0 });
}

await readers();
await overlap();
