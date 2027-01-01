import { makeTestClock, memory } from "@tinkered/core/testing";
import type { Clock } from "@tinkered/core/testing";
import { afterEach, expect, test } from "vitest";
import { z } from "zod";

import {
  withTrace,
  keyedData,
  capsule,
  createScope,
  data,
  operation,
  remoteData,
  withRemoteDataServer,
  transport,
} from "@/main";
import type { Observe } from "@/main";

const { hook } = transport;
type OnStart = transport.OnStart;

// remoteData over the app's own cells: plain data, no label; the key is the address.

const closers: Array<() => unknown> = [];

afterEach(async () => {
  for (const c of closers.splice(0).reverse()) await c();
});

const tick = (ms = 40) => new Promise((r) => setTimeout(r, ms));

const until = async (ok: () => boolean, ms = 3000) => {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) throw new Error("timed out");
    await tick(10);
  }
};

/** A server serving `def`, and a client reading it, over memory. */
async function pair(
  def: ReturnType<typeof remoteData<{}>>,
  extra: { onStart?: OnStart[]; observe?: Observe.Config; clock?: Clock.Test } = {},
) {
  const server = await createScope({
    observe: withTrace(extra.observe),
    capsules: [
      def({ serve: withRemoteDataServer(), ...(extra.onStart ? { onStart: extra.onStart } : {}) }),
      memory.server({ services: [def] }),
    ],
  }).ready;
  closers.push(() => server.close());
  const client = await createScope({
    clock: extra.clock,
    capsules: [memory.client({ peer: server }), def({ read: memory.client })],
  }).ready;
  closers.push(() => client.close());

  return { server, client };
}

test("the same plain cell on both sides: no label, a Date crosses through the codec only", async () => {
  const todos = data({ initial: ["a"], parse: z.array(z.string()) });
  const seen = data({ initial: new Date(0) }); // no parse, no label: the codec decides what crosses
  const board = remoteData({ todos, seen });
  const add = operation({
    label: "add",
    input: z.string(),
    depends: { list: todos.controller },
    run: async ({ list }, { input }) => list.set([...list.get(), input]),
  });
  const { server, client } = await pair(board);

  expect(client.resolve(board.todos).get()).toEqual(["a"]);
  expect(String(client.resolve(board.seen).get())).toBe("1970-01-01T00:00:00.000Z"); // JSON gives a string: the type says Date. keepDates keeps it.
  expect(client.resolve(board.seen).get()).not.toBeInstanceOf(Date);
  await server.run(add, { input: "b" });
  await tick();
  expect(client.resolve(board.todos).get()).toEqual(["a", "b"]);
  expect(client.resolve(todos)).toEqual(["a"]); // the passed cell is a shape: the client fills its own
  expect(server.resolve(board.todos).get()).toEqual(["a", "b"]); // the server copies each write
});

test("a server watcher that writes the cell again: each client ends on its value", async () => {
  const title = data({ initial: "" });
  const board = remoteData({ title });
  const { server, client } = await pair(board);
  const at = server.controller(title);
  closers.push(at.watch((next) => at.set(next.trim())));

  at.set(" hi ");
  await until(() => client.resolve(board.title).get() !== "");
  await tick();

  expect([client.resolve(board.title).get(), server.resolve(board.title).get()]).toEqual([
    "hi",
    "hi",
  ]);
});

test("a server watcher that throws does not stop the send of the write", async () => {
  const title = data({ initial: "" });
  const board = remoteData({ title });
  const { server, client } = await pair(board);
  const at = server.controller(title);
  const boom = new Error("boom");
  closers.push(
    at.watch(() => {
      throw boom;
    }),
  );

  expect(() => at.set("hi")).toThrow(boom);
  await until(() => client.resolve(board.title).get() === "hi");

  expect(server.resolve(board.title).get()).toBe("hi");
});

test("two definitions in one app: each key is its own address", async () => {
  const todos = data({ initial: ["a"] });
  const theme = data({ initial: "light" });
  const board = remoteData({ todos });
  const prefs = remoteData({ theme });
  const server = await createScope({
    capsules: [
      board({ serve: withRemoteDataServer() }),
      prefs({ serve: withRemoteDataServer() }),
      memory.server({ services: [board, prefs] }),
    ],
  }).ready;
  closers.push(() => server.close());
  const client = await createScope({
    capsules: [
      memory.client({ peer: server }),
      board({ read: memory.client }),
      prefs({ read: memory.client }),
    ],
  }).ready;
  closers.push(() => client.close());

  expect([client.resolve(board.todos).get(), client.resolve(prefs.theme).get()]).toEqual([
    ["a"],
    "light",
  ]);
});

test("a feature reads the export: a reader with no controller, so it cannot write", async () => {
  const todos = data({ initial: ["a"] });
  const board = remoteData({ todos });
  const add = operation({
    label: "add",
    input: z.string(),
    depends: { list: (board.todos as any).controller as typeof todos.controller },
    run: async ({ list }, { input }) => list.set([...list.get(), input]),
  });
  const { client } = await pair(board);
  const out = await client.settle(add, { input: "local" });

  expect(Object(out).error).toMatchObject({ kind: "InvalidDependency" });
  expect(client.resolve(board.todos).get()).toEqual(["a"]);
  expect(() => remoteData({ answer: data({ initial: 1 }) })).toThrow("reserved");
});

test("parse checks both sides: the server cannot write a bad value; a client read of one throws invalid", async () => {
  const count = data({ initial: 1, parse: z.number() });
  const set = operation({
    label: "set",
    input: z.unknown(),
    depends: { c: count.controller },
    run: async ({ c }, { input }) => c.set(input as number),
  });
  const { server } = await pair(remoteData({ count }));
  expect(Object(await server.settle(set, { input: "two" })).error).toMatchObject({
    kind: "DataValidationFailed",
  });

  // An older server whose cell has no parse, at the same address: the client does not hide the
  // bad value behind the last good one. Reading the key throws `invalid` (side "client") until
  // a good value arrives (F5).
  const loose = data({ initial: 1 as unknown });
  const put = operation({
    label: "put",
    input: z.unknown(),
    depends: { c: loose.controller },
    run: async ({ c }, { input }) => c.set(input),
  });
  const lines: string[] = [];
  const older = remoteData({ count: loose });
  const s2 = await createScope({
    capsules: [older({ serve: withRemoteDataServer() }), memory.server({ services: [older] })],
  }).ready;
  closers.push(() => s2.close());
  const strict = remoteData({ count }); // the same shape again: a new definition, its own cell
  const c2 = await createScope({
    observe: withTrace({ log: (l) => void lines.push(l.message) }),
    capsules: [memory.client({ peer: s2 }), strict({ read: memory.client })],
  }).ready;
  closers.push(() => c2.close());
  await s2.run(put, { input: 2 });
  await tick();
  expect(c2.resolve(strict.count).get()).toBe(2);
  await s2.run(put, { input: "two" });
  await tick();
  expect(c2.resolve(strict.count).get()).toBe(2); // the last good value stays
  const caught = c2.resolve(strict.faults).get().count;
  expect(strict.fault.is(caught)).toBe(true);
  expect(caught).toMatchObject({ fault: "invalid", payload: { side: "client" }, address: "count" });
  expect(lines).toContain("remoteData value refused");
  await s2.run(put, { input: 3 });
  await tick();
  expect(c2.resolve(strict.count).get()).toBe(3);
  expect(c2.resolve(strict.faults).get().count).toBeUndefined(); // a good value clears it
});

test("a bad value on the first read: start still ends; faults shows invalid, with its trace", async () => {
  const loose = data({ initial: "x" as unknown });
  const put = operation({
    label: "put",
    input: z.unknown(),
    depends: { c: loose.controller },
    run: async ({ c }, { input }) => c.set(input),
  });
  const older = remoteData({ count: loose });
  const s2 = await createScope({
    capsules: [older({ serve: withRemoteDataServer() }), memory.server({ services: [older] })],
  }).ready;
  closers.push(() => s2.close());
  const strict = remoteData({ count: data({ initial: 0, parse: z.number() }) });
  const c2 = await createScope({
    observe: withTrace({ export: () => undefined }),
    capsules: [memory.client({ peer: s2 }), strict({ read: memory.client })],
  }).ready;
  closers.push(() => c2.close());

  expect(c2.resolve(strict.faults).get().count?.message).toMatch(
    /count: invalid \(trace [0-9a-f]{32}\)/,
  );
  await s2.run(put, { input: 5 });
  await tick();
  expect(c2.resolve(strict.count).get()).toBe(5);
});

test("faults, not errors: a refusal is a value; a throw is `failed`, its text in the server log only", async () => {
  const todos = data({ initial: [] as string[] });
  const board = remoteData({ todos });
  const refuse = operation({
    label: "refuse",
    input: hook.start,
    run: async (_, { input }) => input.refuse({ signIn: true }),
  });
  const crash = operation({
    label: "crash",
    input: hook.start,
    run: (): never => {
      throw new Error("db password is hunter2");
    },
  });
  const lines: string[] = [];
  const failure = async (onStart: OnStart[]) => {
    const { client } = await pair(board, {
      onStart,
      observe: { log: (l) => void lines.push(`${l.message} ${JSON.stringify(l.attributes)}`) },
    });
    await client.ready; // a fault never fails start
    const e = client.resolve(board.faults).get().todos;
    return e && { fault: e.fault, payload: e.payload };
  };

  expect(await failure([refuse])).toEqual({ fault: "refused", payload: { signIn: true } });
  const crashed = await failure([crash]);
  expect(crashed).toEqual({ fault: "failed", payload: {} });
  expect(JSON.stringify(crashed)).not.toContain("hunter2");
  expect(lines.some((l) => l.includes("remoteData call failed") && l.includes("hunter2"))).toBe(
    true,
  );
});

test("a fault is data beside the value; a refused key keeps it after the user signs in (bug 13)", async () => {
  const todos = data({ initial: ["a"] });
  const board = remoteData({ todos });
  let open = false;
  const gate = operation({
    label: "gate",
    input: hook.start,
    run: async (_, { input }) => (open ? undefined : input.refuse({ signIn: true })),
  });
  const clock = makeTestClock();
  const { client } = await pair(board, { onStart: [gate], clock });

  expect(client.resolve(board.faults).get().todos?.fault).toBe("refused");
  expect(client.resolve(board.todos).get()).toEqual(["a"]); // the read itself never throws
  open = true; // the user signs in
  clock.advance(10_000); // the old loop opened again after 50 ms
  await tick();
  expect(client.resolve(board.faults).get().todos?.fault).toBe("refused"); // ADR 0140: an answer
  expect(client.resolve(board.todos).get()).toEqual(["a"]);
});

test("a refused plain key opens again on an invalidate that names it, and asks once", async () => {
  const todos = data({ initial: ["a"] });
  const board = remoteData({ todos });
  let open = false;
  let opens = 0;
  const gate = operation({
    label: "gate",
    input: hook.start,
    run: async (_, { input }) => (opens++, open ? undefined : input.refuse({ signIn: true })),
  });
  const clock = makeTestClock();
  const { server, client } = await pair(board, { onStart: [gate], clock });
  const first = opens;

  open = true; // the user signs in
  await server.run(board.invalidate, { input: { todos: {} } }); // a serving root: no stream to wake
  await client.run(board.invalidate, { input: { todos: {} } });

  expect(client.resolve(board.faults).get()).toEqual({}); // the call resolves with the value in
  expect(client.resolve(board.todos).get()).toEqual(["a"]);
  clock.advance(10_000);
  await tick();
  expect(opens).toBe(first + 1);
  await client.run(board.invalidate, { input: { todos: {} } }); // an open stream: nothing to do
  expect(opens).toBe(first + 1);
});

test("an invalidate while the stream opens, then a refusal: it opens again once and resolves", async () => {
  const todos = data({ initial: ["a"] });
  const board = remoteData({ todos });
  let open = false;
  let opens = 0;
  let release = () => {};
  let hold: Promise<void> | undefined;
  const gate = operation({
    label: "gate",
    input: hook.start,
    run: async (_, { input }) => {
      opens++;
      const refuse = !open; // decided as the open starts, before the sign-in
      await hold;
      return refuse ? input.refuse({ signIn: true }) : undefined;
    },
  });
  const { client } = await pair(board, { onStart: [gate] });
  hold = new Promise((done) => (release = done));
  const wake = client.run(board.invalidate, { input: { todos: {} } });
  while (opens < 2) await tick(10); // the second open waits in the guard

  open = true; // the user signs in while it opens
  const late = client.run(board.invalidate, { input: { todos: {} } });
  release();
  await wake; // its open came back refused
  await late;

  expect(client.resolve(board.faults).get()).toEqual({});
  expect(opens).toBe(3);
});

test("one invalidate names a plain key and a keyed part: each asks again", async () => {
  type Task = { project: string; id: string };
  const tasks = keyedData({ mode: "keyed", parse: z.custom<Task>(), key: (t) => ({ ...t }) });
  const todos = data({ initial: ["a"] });
  const board = remoteData({ todos, tasks });
  let open = false;
  const asked: string[] = [];
  const gate = operation({
    label: "gate",
    input: hook.start,
    run: async (_, { input }) => {
      asked.push(input.key);
      return input.key !== "todos" || open ? undefined : input.refuse({ signIn: true });
    },
  });
  const server = await createScope({
    capsules: [
      board({ serve: withRemoteDataServer(), onStart: [gate] }),
      memory.server({ services: [board] }),
    ],
  }).ready;
  closers.push(() => server.close());
  const client = await createScope({
    capsules: [memory.client({ peer: server }), board({ read: memory.client })],
  }).ready;
  closers.push(() => client.close());
  const reader = client.resolve(board.tasks.where({ project: "p1" }));
  const stop = reader.watch(() => undefined);
  const asks = () => asked.filter((key) => key === "tasks.ask").length;
  while (asks() === 0) await tick(10); // the part's first ask
  const before = asks();

  open = true;
  await client.run(board.invalidate, { input: { todos: {}, tasks: { project: "p1" } } });

  expect(client.resolve(board.faults).get()).toEqual({});
  expect(asks()).toBe(before + 1);
  stop();
});

test("F45 B: a session read and an op's depends see the fault, with no resolve hook", async () => {
  const todos = data({ initial: ["a"] });
  const board = remoteData({ todos });
  const refuse = operation({
    label: "refuse",
    input: hook.start,
    run: async (_, { input }) => input.refuse({ signIn: true }),
  });
  const { client } = await pair(board, { onStart: [refuse] });
  const read = operation({
    label: "read",
    depends: { list: board.todos, faults: board.faults },
    run: async ({ list, faults }) => ({ list: list.get(), why: faults.get().todos?.fault }),
  });

  expect(await client.settle(read)).toMatchObject({
    status: "success",
    value: { list: ["a"], why: "refused" },
  });
  const session = client.createSession({});
  expect(session.resolve(board.faults).get().todos?.fault).toBe("refused");
  const inCall = await client.run(read, { signal: new AbortController().signal }); // a child session
  expect(inCall.why).toBe("refused");
  await session.close();
});

test("a remoteData fault carries the trace id of the read or push that brought it", async () => {
  const todos = data({ initial: ["a"] });
  const board = remoteData({ todos });
  const refuse = operation({
    label: "refuse",
    input: hook.start,
    run: async (_, { input }) => input.refuse({ signIn: true }),
  });
  const server = await createScope({
    capsules: [
      board({ serve: withRemoteDataServer(), onStart: [refuse] }),
      memory.server({ services: [board] }),
    ],
  }).ready;
  closers.push(() => server.close());
  const spans: Observe.Span[] = [];
  const client = await createScope({
    observe: withTrace({ export: (x) => void spans.push(x) }),
    capsules: [memory.client({ peer: server }), board({ read: memory.client })],
  }).ready;
  closers.push(() => client.close());
  const error = client.resolve(board.faults).get().todos;
  if (!board.fault.is(error)) throw new Error("expected a board fault");

  expect(error.traceId).toEqual(expect.any(String));
  // The last fault wins: the first read's, or a later push's (the watch keeps trying).
  const from = spans.filter((x) => x.traceId === error.traceId).map((x) => x.name);
  // The read is the key's stream run (rpc), named by its key.
  expect(from.some((n) => n === "todos" || n === "remoteData.receive")).toBe(true);
});

test("an unkeyed write in a session reaches the root's own cell, and its watchers", async () => {
  const cell = data({ initial: 0 });
  const plain = remoteData({ cell });
  const bump = operation({
    label: "bump",
    depends: { c: cell.controller },
    run: ({ c }) => c.set(c.get() + 1),
  });
  const server = await createScope({
    capsules: [plain({ serve: withRemoteDataServer() }), memory.server({ services: [plain] })],
  }).ready;
  closers.push(() => server.close());
  const tab = await createScope({
    capsules: [memory.client({ peer: server }), plain({ read: memory.client })],
  }).ready;
  closers.push(() => tab.close());
  await tick();

  const session = server.createSession({});
  session.run(bump);
  await session.close();

  expect(server.resolve(cell)).toBe(1);
  expect(server.resolve(plain.cell).get()).toBe(1);
  await until(() => tab.resolve(plain.cell).get() === 1);
});

test("a served board's work is spans by its name, and a plain write's send says where it goes", async () => {
  const todos = data({ initial: ["a"], parse: z.array(z.string()) });
  const items = keyedData({ key: (item: { id: string }) => ({ id: item.id }) });
  const board = remoteData({ todos, items });
  const add = operation({
    label: "add",
    depends: { list: todos.controller },
    run: ({ list }) => list.set([...list.get(), "b"]),
  });
  const sent: Observe.Span[] = [];
  const taken: Observe.Span[] = [];
  const server = await createScope({
    observe: withTrace({ export: (x) => void sent.push(x) }),
    capsules: [board({ serve: withRemoteDataServer() }), memory.server({ services: [board] })],
  }).ready;
  const client = await createScope({
    observe: withTrace({ export: (x) => void taken.push(x) }),
    capsules: [memory.client({ peer: server }), board({ read: memory.client })],
  }).ready;
  client.resolve(board.items.where({ id: "a" })).watch(() => undefined);
  await until(() => sent.some((x) => x.name === "remoteData.ask"));

  server.run(add);
  await until(() => client.resolve(board.todos).get().length === 2);
  await client.close();
  await server.close();

  const names = (spans: Observe.Span[]) => new Set(spans.map((x) => x.name));
  expect([...names(sent)]).toEqual(
    expect.arrayContaining([
      "remoteData.serverSteps",
      "remoteData.watch",
      "remoteData.ask",
      "remoteData.send",
    ]),
  );
  expect([...names(taken)]).toContain("remoteData.steps");
  expect(sent.find((x) => x.name === "remoteData.send")?.attributes).toMatchObject({
    "messaging.operation.type": "send",
    "messaging.destination.name": "todos",
    "messaging.batch.message_count": 1,
  });
});

test("a board's record names each cell its hooks loaded: the server's state, the reader's states", async () => {
  const todos = data({ initial: ["a"], parse: z.array(z.string()) });
  const items = keyedData({ key: (item: { id: string }) => ({ id: item.id }) });
  const board = remoteData({ todos, items });
  const add = operation({
    label: "add",
    depends: { list: todos.controller },
    run: ({ list }) => list.set([...list.get(), "b"]),
  });
  const server = await createScope({
    capsules: [board({ serve: withRemoteDataServer() }), memory.server({ services: [board] })],
  }).ready;
  const client = await createScope({
    capsules: [memory.client({ peer: server }), board({ read: memory.client })],
  }).ready;
  closers.push(
    () => server.close(),
    () => client.close(),
  );
  const loaded = (scope: typeof server) =>
    scope.capsules.flatMap((line) => line.loaded.map((each) => each.unit));

  client.resolve(board.items.where({ id: "a" })).watch(() => undefined);
  server.run(add);
  await until(() => client.resolve(board.todos).get().length === 2);
  await until(() => loaded(client).includes("remoteData.states"));

  expect(loaded(server)).toEqual(
    expect.arrayContaining(["remoteData.srv", "remoteData.state", "remoteData.later"]),
  );
  expect(loaded(client)).toEqual(
    expect.arrayContaining(["remoteData.faults", "remoteData.states"]),
  );
});

test("a served board starts from what its cells hold: a plain key's value, a keyed key's members", async () => {
  const todos = data({ initial: ["a"], parse: z.array(z.string()) });
  const items = keyedData({ key: (item: { id: string }) => ({ id: item.id }) });
  const board = remoteData({ todos, items });
  const meta = { role: "state", explain: "Seeds the cells before the board starts" } as const;
  const seed = capsule({
    label: "seed",
    hooks: {
      start({ load, next }) {
        load(todos, meta).set(["seeded"]);
        load(items, meta).set({ id: "x" });
        return next();
      },
    },
  });

  const server = await createScope({
    capsules: [seed, board({ serve: withRemoteDataServer() })],
  }).ready;
  closers.push(() => server.close());

  expect(server.resolve(board.todos).get()).toEqual(["seeded"]);
  expect(server.resolve(board.items.where({ id: "x" })).get()).toEqual([{ id: "x" }]);
});

test("a plain write with no reader is a send to none", async () => {
  const todos = data({ initial: ["a"], parse: z.array(z.string()) });
  const board = remoteData({ todos });
  const add = operation({
    label: "add",
    depends: { list: todos.controller },
    run: ({ list }) => list.set([...list.get(), "b"]),
  });
  const sent: Observe.Span[] = [];
  const server = await createScope({
    observe: withTrace({ export: (x) => void sent.push(x) }),
    capsules: [board({ serve: withRemoteDataServer() })],
  }).ready;
  closers.push(() => server.close());

  server.run(add);
  await until(() => sent.some((x) => x.name === "remoteData.send"));

  expect(sent.find((x) => x.name === "remoteData.send")?.attributes).toMatchObject({
    "messaging.batch.message_count": 0,
  });
});
