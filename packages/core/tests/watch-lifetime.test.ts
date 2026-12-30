import { setImmediate as turn } from "node:timers/promises";
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";

import { memory } from "@tinkered/core/testing";
import { expect, test } from "vitest";

import { keyedResource, keyedData, withCapsules, createScope, data, isError, remoteData, withRemoteDataServer, resource, type Scope } from "@/main";

/** Bun exposes its own collector. Node needs the flag before creating a context. */
const bun = (globalThis as { Bun?: { gc(force: boolean): void } }).Bun;
if (!bun) setFlagsFromString("--expose-gc");
const gc = bun ? () => bun.gc(true) : (runInNewContext("gc") as () => void);

const tasks = keyedData({
  label: "life.rows",
  mode: "keyed",
  key: (row: { project: string; id: string }) => row,
});

const board = remoteData({ tasks });

const part = board.tasks.where({ project: "A" });

async function connect() {
  const server = await createScope({
    capsules: withCapsules([board({ serve: withRemoteDataServer() }), memory.server({ services: [board] })]),
  }).ready;
  const tab = await createScope({
    capsules: withCapsules([memory.client({ peer: server }), board({ read: memory.client })]),
  }).ready;
  return { tab, server };
}

/** End the job that created the weak targets before checking them on Bun. */
async function collect() {
  for (let i = 0; i < 3; i++) {
    await turn();
    gc();
  }
}

/** Keep the cell and its listeners out of the frame that waits for collection. */
function watchPair() {
  const cell = createScope().controller(data({ initial: 0 }));
  const first = () => undefined;
  const second = () => undefined;

  const stop = cell.watch(first);
  cell.watch(second);
  return { stop, stopped: new WeakRef(first), remaining: new WeakRef(second) };
}

test.each(["stopped", "remaining"] as const)(
  "keeping a used stop releases the %s listener of a dropped cell",
  async (which) => {
    const pair = watchPair();

    pair.stop();
    await collect();

    expect(pair[which].deref()).toBeUndefined();
    pair.stop();
  },
);

test("stopping in the notification comparison releases the old value", async () => {
  const scope = createScope();
  const events: string[] = [];
  let comparisons = 0;
  const cell = scope.controller(
    data({
      initial: { id: 0 },
      eq(a, b) {
        if (++comparisons === 2) {
          stop();
          events.push("stopped");
        }
        return a.id === b.id;
      },
    }),
  );
  const stop = cell.watch(() => events.push("notified"));

  cell.set({ id: 1 });
  const previous = new WeakRef(cell.get());
  cell.set({ id: 2 });
  await collect();

  expect(events).toEqual(["stopped"]);
  expect(previous.deref()).toBeUndefined();
  expect(cell.get().id).toBe(2);
  await scope.close();
});

test("the last stop lets a session release the parent's old value before close", async () => {
  const root = createScope();
  const cell = data({ initial: { id: 0 } });
  const parent = root.controller(cell);
  const child = root.createSession().controller(cell);
  parent.set({ id: 1 });
  const previous = new WeakRef(child.get());
  const stop = child.watch(() => undefined);

  stop();
  parent.set({ id: 2 });
  await turn();
  gc();

  expect(previous.deref()).toBeUndefined();
  expect(child.get()).toEqual({ id: 2 });
  await root.close();
});

test("an empty keyed cell shares one answer across filters and windows", () => {
  const rows = createScope().controller(tasks);

  const first = rows.where({ project: "A" }).get();
  const next = rows.where({ project: "B" }).get();
  const page = rows.where({}, { limit: 1 }).get();

  expect(next).toBe(first);
  expect(page).toBe(first);
});

test("an empty keyed cell still rejects an invalid filter", () => {
  const rows = createScope().controller(tasks);

  try {
    rows.where({ id: undefined });
    expect.unreachable("expected an invalid key");
  } catch (error) {
    if (!isError(error, "InvalidKey")) throw error;
    expect(error.payload.field).toBe("id");
  }
});

test("closing a session drops its remote part even when no watcher stops", async () => {
  const { tab, server } = await connect();
  const session = tab.createSession();
  const value = session.resolve(part);
  const state = tab.resolve(board.status(part));
  const heard: (string | undefined)[] = [];
  value.watch(() => undefined);
  value.watch(() => undefined);
  session.resolve(board.status(part)).watch((next) => heard.push(next?.status));

  await session.close();
  const after = state.get();
  await tab.close();
  await server.close();

  expect(after).toBeUndefined();
  expect(heard).not.toContain(undefined);
});

test("a late stop after session close leaves a sibling's remote part until its own stop", async () => {
  const { tab, server } = await connect();
  const session = tab.createSession();
  const sibling = tab.createSession();
  const state = tab.resolve(board.status(part));
  const reader = session.resolve(board.status(part));
  reader.watch(() => undefined)();
  const stop = reader.watch(() => undefined);
  const leave = sibling.resolve(part).watch(() => undefined);

  await session.close();
  stop();
  const held = state.get();
  leave();
  const after = state.get();
  await tab.close();
  await server.close();

  expect(held).toBeDefined();
  expect(after).toBeUndefined();
});

test("closing the session on the first pending status still releases the part", async () => {
  const { tab, server } = await connect();
  const session = tab.createSession();
  const state = tab.resolve(board.status(part));
  const closing = Promise.withResolvers<Scope.Result>();

  session.resolve(board.status(part)).watch(() => {
    closing.resolve(session.close());
  });
  await closing.promise;
  const after = state.get();
  await tab.close();
  await server.close();

  expect(after).toBeUndefined();
});

test.each(["stopped", "closed"])(
  "a pending source lets go of %s readers before it settles",
  async (mode) => {
    const scope = createScope();
    const gate = Promise.withResolvers<number>();
    const slow = resource({ label: "watch.gate", factory: () => gate.promise });
    const item = keyedResource({
      label: "watch.held",
      config: {},
      depends: { slow },
      factory: ({ slow }) => slow,
    });
    /** Keep the reader out of the frame that waits for close. */
    const watch = (child: Scope.Handle) => {
      const reader = child.resolve(item);
      const stop = reader.watch(() => undefined);
      if (mode === "stopped") stop();
      return new WeakRef(reader);
    };
    const read = async () => {
      const child = scope.createSession();
      const ref = watch(child);
      if (mode === "closed") await child.close();
      return ref;
    };
    const old = await Promise.all(Array.from({ length: 8 }, read));
    await collect();

    const kept = old.filter((ref) => ref.deref()).length;
    gate.resolve(1);
    await scope.close();
    expect(kept).toBe(0);
  },
);
