import { getEventListeners } from "node:events";
import { setImmediate as turn } from "node:timers/promises";
import { createScope, data, operation, remoteData } from "../../../packages/core/dist/index.mjs";
import { memory, makeTestClock } from "../../../packages/core/dist/testing.mjs";
import { z } from "zod";

async function exercise(mode) {
  const tasks = data({
    mode: "keyed",
    label: "rows",
    key: (t) => ({ project: t.project, id: t.id }),
  });
  const board = remoteData({ tasks });
  const gate = Promise.withResolvers();
  let loads = 0,
    active = 0,
    peak = 0;
  const query = operation({
    label: "load",
    input: z.object({ project: z.string() }),
    run: async () => {
      loads++;
      peak = Math.max(peak, ++active);
      if (mode === "slow") await gate.promise;
      active--;
      return [];
    },
  });
  const server = await createScope({
    capsules: [
      board({ serve: true, load: { tasks: query } }),
      memory.server({ services: [board] }),
    ],
  }).ready;
  const time = makeTestClock();
  let lifetime;

  const requested = 1000;
  const clock = {
    ...time,
    sleep(ms, signal) {
      if (ms === requested) {
        lifetime = signal;
      }
      return time.sleep(ms, signal);
    },
  };
  const tab = await createScope({
    clock,
    capsules: [
      memory.client({ peer: server }),
      board({
        read: memory.client,
        ...(mode === "default" ? {} : { refetchInterval: { tasks: requested } }),
      }),
    ],
  }).ready;
  const session = tab.createSession();
  let stop = session.resolve(board.tasks.where({ project: "A" })).watch(() => {});
  const pass = async (ms = 0) => {
    time.advance(ms);
    await turn();
    await turn();
  };
  await pass();
  const listeners = () => (lifetime ? getEventListeners(lifetime, "abort").length : 0);
  const start = listeners();
  async function detach() {
    if (mode === "close" || mode === "lost") await session.close();
    if (mode === "lost") stop = undefined;
    if (mode === "stop") stop();
  }
  await detach();
  const steps = [];
  async function drive() {
    for (let i = 0; i < 32; i++) {
      if (mode === "reopen") {
        server.run(board.drop);
        await pass();
      }
      await pass(mode === "reopen" ? 100 : 1000);
      if ([0, 7, 15, 31].includes(i)) steps.push({ ticks: i + 1, loads, listeners: listeners() });
    }
  }
  await drive();
  const beforeStop = active;
  stop?.();
  await pass(1000);
  const afterStop = active;
  gate.resolve();
  await pass(1000);
  const end = listeners();
  await session.close();
  await tab.close();
  await server.close();
  return {
    mode,
    start,
    steps,
    peak,
    beforeStop,
    afterStop,
    end,

    afterClose: listeners(),
  };
}
export async function invalid(ms) {
  const tasks = data({ mode: "keyed", label: "item", key: (x) => x });
  const board = remoteData({ tasks });
  const server = await createScope({
    capsules: [board({ serve: true }), memory.server({ services: [board] })],
  }).ready;
  try {
    const tab = await createScope({
      clock: makeTestClock(),
      capsules: [
        memory.client({ peer: server }),
        board({ read: memory.client, refetchInterval: { tasks: ms } }),
      ],
    }).ready;
    await tab.close();
    return false;
  } catch (error) {
    if (!error.kind) throw error;
    return true;
  } finally {
    await server.close();
  }
}
export { exercise };
