import assert from "node:assert/strict";
import { setImmediate as turn } from "node:timers/promises";
import { getHeapSnapshot } from "node:v8";
import { text } from "node:stream/consumers";
import {
  data,
  resource,
  createScope,
  operation,
  remoteData,
} from "../../../packages/core/dist/index.mjs";
import { memory, makeTestClock } from "../../../packages/core/dist/testing.mjs";
import { z } from "zod";
import { count } from "../lifetime-fixes/watch.mjs";

export async function leave(n, ends) {
  const root = createScope(),
    refs = [];
  let builds = 0,
    cleanups = 0;
  const item = resource({
    label: "held",
    config: {},
    factory: (_, ctx) => {
      if (ends)
        ctx.defer(() => {
          cleanups++;
        });
      const value = { id: ++builds };
      refs.push(new WeakRef(value));
      return value;
    },
  });
  for (let i = 0; i < n; i++) root.resolve(item).watch(() => {})();
  const open = await count(refs);
  await root.close();
  return { what: "keyed", n, ends, builds, cleanups, open, closed: await count(refs) };
}

export async function filters(n, rows, repeat) {
  const cell = data({ mode: "keyed", key: (x) => x });
  const scope = createScope(),
    control = scope.controller(cell);
  if (rows) control.set({ id: -1 });
  const refs = [];
  for (let i = 0; i < n; i++) refs.push(new WeakRef(control.where({ id: repeat ? 0 : i }).get()));
  await count(refs);
  const distinct = () => new Set(refs.map((r) => r.deref()).filter(Boolean)).size;
  const open = distinct();
  control.set({ id: -2 });
  await count(refs);
  const replaced = distinct();
  await scope.close();
  return { what: "filters", n, rows, repeat, open, replaced };
}

export async function requests() {
  await count([]);
  const { snapshot, nodes, edges, strings } = JSON.parse(await text(getHeapSnapshot()));
  const { node_fields: n, edge_fields: e, edge_types: k } = snapshot.meta;
  let offset = 0,
    found = 0,
    links = 0;
  const starts = new Uint32Array(nodes.length / n.length);
  for (let i = 0; i < nodes.length; i += n.length) {
    starts[i / n.length] = offset;
    offset += nodes[i + n.indexOf("edge_count")] * e.length;
  }
  function laterOf(i) {
    let fields = 0,
      later;
    for (let j = starts[i]; j < starts[i + 1]; j += e.length) {
      if (k[0][edges[j]] !== "property") continue;
      const name = strings[edges[j + 1]];
      if (["ask", "done", "later"].includes(name)) fields++;
      if (name === "later") later = edges[j + 2] / n.length;
    }
    return fields === 3 ? later : undefined;
  }
  for (let i = 0; i < starts.length - 1; i++) {
    if (strings[nodes[i * n.length + 1]] !== "Object") continue;
    const later = laterOf(i);
    if (later === undefined) continue;
    found++;
    for (let j = starts[later]; j < starts[later + 1]; j += e.length)
      if (k[0][edges[j]] === "element") links++;
  }
  return { found, links };
}

export async function overdue(held) {
  const tasks = data({ mode: "keyed", key: (t) => t }),
    board = remoteData({ tasks });
  const wait = Promise.withResolvers();
  let loads = 0;
  const query = operation({
    label: "read",
    input: z.object({ id: z.number() }),
    run: async () => {
      if (++loads === 1 && held) await wait.promise;
      return [];
    },
  });
  const server = await createScope({
    capsules: [
      board({ serve: true, load: { tasks: query } }),
      memory.server({ services: [board] }),
    ],
  }).ready;
  const clock = makeTestClock();
  const tab = await createScope({
    clock,
    capsules: [
      memory.client({ peer: server }),
      board({ read: memory.client, refetchInterval: { tasks: 1000 } }),
    ],
  }).ready;
  const watch = () => tab.resolve(board.tasks.where({ id: 1 })).watch(() => {});
  const old = watch();
  await turn();
  old();
  const current = watch();
  await turn();
  const steps = [];
  for (let i = 1; i <= 128; i++) {
    clock.advance(1000);
    await turn();
    if (i === 8 || i === 128) steps.push({ ticks: i, loads, ...(await requests()) });
  }
  const burst = Array.from({ length: 40 }, () =>
    tab.run(board.invalidate, { input: { tasks: { id: 1 } } }),
  );
  await Promise.all(burst);
  await turn();
  const finished = await requests();
  current();
  await turn();
  const stopped = await requests();
  wait.resolve();
  await turn();
  const released = await requests();
  await tab.close();
  await server.close();
  assert.equal(loads, 170);
  return { what: "old load", held, steps, finished, stopped, released };
}

if (import.meta.main)
  console.log(
    JSON.stringify({
      entry: await leave(128, true),
      miss: await filters(128, 1, false),
      poll: await overdue(true),
    }),
  );
