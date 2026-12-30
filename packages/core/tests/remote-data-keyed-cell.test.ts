import { memory } from "@tinkered/core/testing";
import { afterEach, expect, expectTypeOf, test } from "vitest";
import { z } from "zod";

import { withTrace, keyedData, withCapsules,
  batch,
  capsule,
  createScope,
  data,
  isError,
  operation,
  remoteData, withRemoteDataServer,
  rpc,
  transport,
} from "@/main";
import type { Observe, Scope } from "@/main";

const { hook } = transport;

type Task = { project: string; id: string; title: string };

const Task = z.object({ project: z.string(), id: z.string(), title: z.string() });

const tasks = keyedData({
  label: "task.items",
  mode: "keyed",
  parse: Task,
  key: (t) => ({ project: t.project, id: t.id }),
});

const board = remoteData({ tasks });

const task = (project: string, id: string, title = id): Task => ({ project, id, title });

const closers: Array<() => unknown> = [];

afterEach(async () => {
  for (const close of closers.splice(0).reverse()) await close();
});

const until = async (ok: () => boolean) => {
  for (let tries = 0; !ok(); tries++) {
    if (tries > 300) throw new Error("timed out");
    await new Promise((done) => setTimeout(done, 10));
  }
};

/** A server with two projects, and its clients. `seen` lists each call's address and input.
 * `holdAsk` keeps the server's next call back; `holdOpen` keeps a client's next stream open back,
 * before the client has the stream; each until its `release`. */
async function boot(options: { refuse?: string } = {}) {
  const seen: { key: string; input: unknown }[] = [];
  const ended: string[] = [];
  let refuseAsks = false;
  type Gate = { reached: boolean; release: () => void; wait: Promise<void> };
  let gate: Gate | undefined;
  let opening: Gate | undefined;
  const guard = operation({
    label: "guard",
    input: hook.start,
    run: async (_, { input }) => {
      seen.push({ key: input.key, input: input.input });
      const part = Object(Object(input.input).part) as { project?: string };
      const asked = input.key === "tasks.ask";
      if ((options.refuse && part.project === options.refuse) || (refuseAsks && asked)) {
        return input.refuse({ project: part.project });
      }

      const held = asked ? gate : undefined;
      gate = undefined;
      if (held) {
        held.reached = true;
        await held.wait;
      }
    },
  });
  const clientGuard = operation({
    label: "client.guard",
    input: hook.start,
    run: async (_, { input }) => {
      const held = input.key === "tasks" ? opening : undefined;
      if (!held) return;

      opening = undefined;
      held.reached = true;
      await held.wait;
    },
  });
  const finished = operation({
    label: "finished",
    input: hook.finish,
    run: (_, { input }) => void ended.push(input.key),
  });
  const add = operation({
    label: "tasks.add",
    input: Task,
    depends: { items: tasks.controller },
    run: ({ items }, { input }) => items.set(input),
  });

  const server = await createScope({
    capsules: withCapsules([
      board({ serve: withRemoteDataServer(), onStart: [guard], onFinish: [finished] }),
      memory.server({ services: [board] }),
    ]),
  }).ready;
  closers.push(() => server.close());
  await server.run(add, { input: task("p1", "a") });
  await server.run(add, { input: task("p2", "b") });

  const client = async () => {
    const scope = await createScope({
      capsules: withCapsules([
        memory.client({ peer: server }),
        board({ read: memory.client, onStart: [clientGuard] }),
      ]),
    }).ready;
    closers.push(() => scope.close());
    return scope;
  };
  const write = (t: Task) => server.run(add, { input: t, tags: [] });
  const gateOf = (): Gate => {
    let release = () => undefined as void;
    const wait = new Promise<void>((done) => (release = done));
    return { reached: false, release, wait };
  };
  const holdAsk = () => (gate = gateOf());
  const holdOpen = () => (opening = gateOf());
  const refuse = (on: boolean) => (refuseAsks = on);
  return { server, client, write, seen, ended, holdAsk, holdOpen, refuseAsks: refuse };
}

/** A client's reader of a part, kept in use until `stop`. */
const watchPart = (scope: Scope.Handle, project: string) => {
  const reader = scope.resolve(board.tasks.where({ project }));
  return { read: () => reader.get(), stop: reader.watch(() => undefined) };
};

const all = (scope: Scope.Handle) => scope.resolve(board.tasks).get();

test("two clients read two parts and each gets only its members", async () => {
  const app = await boot();
  const [a, b] = await Promise.all([app.client(), app.client()]);

  const p1 = watchPart(a, "p1");
  const p2 = watchPart(b, "p2");
  await until(() => p1.read().length > 0 && p2.read().length > 0);

  expect(all(a)).toEqual([task("p1", "a")]);
  expect(all(b)).toEqual([task("p2", "b")]);
  p1.stop();
  p2.stop();
});

test("the guard gets the part at each ask and can refuse it", async () => {
  const app = await boot({ refuse: "p2" });
  const tab = await app.client();

  const p1 = watchPart(tab, "p1");
  watchPart(tab, "p2");
  const p2 = tab.resolve(board.status(board.tasks.where({ project: "p2" })));
  await until(() => p1.read().length > 0 && p2.get()?.status === "fault");

  expect(p2.get()).toMatchObject({ status: "fault", fault: { fault: "refused" } });
  expect(tab.resolve(board.status(board.tasks.where({ project: "p1" }))).get()).toMatchObject({
    status: "ready",
  });
  expect(app.seen).toContainEqual({
    key: "tasks.ask",
    input: { read: "where", part: { project: "p1" } },
  });
  expect(all(tab)).toEqual([task("p1", "a")]);
});

test("a write from a request session lands at the root, and no session keeps a copy", async () => {
  const app = await boot();
  const session = app.server.createSession();

  await session.run(
    operation({
      label: "tasks.rename",
      depends: { items: tasks.controller },
      run: ({ items }) => items.set({ project: "p1", id: "a", title: "renamed" }),
    }),
  );
  await session.close();

  expect(app.server.controller(tasks).of({ project: "p1", id: "a" }).get()?.title).toBe("renamed");
});

test("a server watcher that throws does not stop the signal of a keyed write", async () => {
  const { server, client } = await boot();
  const tab = await client();
  const part = tab.resolve(board.tasks.where({ project: "p1" }));
  closers.push(part.watch(() => undefined));
  await until(() => part.get().length === 1);
  const items = server.controller(tasks);
  const boom = new Error("boom");
  closers.push(
    items.watch(() => {
      throw boom;
    }),
  );

  expect(() => items.set(task("p1", "c"))).toThrow(boom);
  await until(() => part.get().length === 2);

  expect(server.resolve(board.tasks).get()).toEqual([
    task("p1", "a"),
    task("p2", "b"),
    task("p1", "c"),
  ]);
});

test("a keyed write that a later hook refuses signals no client", async () => {
  let asks = 0;
  const count = operation({
    label: "count",
    input: hook.start,
    run: (_, { input }) => void (asks += input.key === "tasks.ask" ? 1 : 0),
  });
  const refuser = capsule({
    label: "refuser",
    govern: { tasks },
    hooks: {
      write({ value, next }) {
        if (value.some((t) => t.title === "bad")) throw new Error("refused");
        next();
      },
    },
  });
  const server = await createScope({
    capsules: withCapsules([
      board({ serve: withRemoteDataServer(), onStart: [count] }),
      refuser(),
      memory.server({ services: [board] }),
    ]),
  }).ready;
  closers.push(() => server.close());
  const tab = await createScope({
    capsules: withCapsules([memory.client({ peer: server }), board({ read: memory.client })]),
  }).ready;
  closers.push(() => tab.close());
  const part = tab.resolve(board.tasks.where({ project: "p1" }));
  closers.push(part.watch(() => undefined));
  const items = server.controller(tasks);
  items.set(task("p1", "a"));
  await until(() => part.get().length === 1);
  const before = asks;

  expect(() => items.set(task("p1", "b", "bad"))).toThrow("refused");
  items.set(task("p2", "c"));
  await new Promise((done) => setTimeout(done, 50));

  expect([asks - before, server.resolve(board.tasks).get().length]).toEqual([0, 2]);
});

test("a client whose link drops asks again", async () => {
  const app = await boot();
  const tab = await app.client();
  const p1 = watchPart(tab, "p1");
  await until(() => p1.read().length > 0);
  const asks = () => app.seen.filter((s) => s.key === "tasks.ask").length;
  const before = asks();

  await app.server.run(board.drop);
  await until(() => asks() > before);

  expect(p1.read()).toEqual([task("p1", "a")]);
  p1.stop();
});

test("after the last reader leaves, the stream ends and the client's part goes", async () => {
  const app = await boot();
  const tab = await app.client();
  const first = watchPart(tab, "p1");
  const second = watchPart(tab, "p1");
  await until(() => first.read().length > 0);

  first.stop();
  const kept = all(tab);
  second.stop();
  await until(() => app.ended.includes("tasks"));

  expect(kept).toEqual([task("p1", "a")]);
  expect(all(tab)).toEqual([]);
});

test("a reader that leaves while its part's stream opens ends the stream once it opens", async () => {
  const app = await boot();
  const tab = await app.client();
  const held = app.holdOpen();
  const reader = watchPart(tab, "p1");
  await until(() => held.reached);

  reader.stop();
  held.release();

  await until(() => app.ended.includes("tasks"));
});

test("a member also read by key stays when its part leaves", async () => {
  const app = await boot();
  const tab = await app.client();
  const one = tab.resolve(board.tasks.of({ project: "p1", id: "a" }));
  one.watch(() => undefined);
  const part = watchPart(tab, "p1");
  await until(() => one.get() !== undefined && part.read().length > 0);

  part.stop();

  expect(all(tab)).toEqual([task("p1", "a")]);
});

test("an ask from the wire that is not a part is invalid", async () => {
  const app = await boot();
  const bad = [
    { read: "all", part: { project: "p1" } },
    { read: "where", part: null },
    { read: "where", part: ["p1"] },
    { read: "where", part: { project: { deep: "p1" } } },
    { read: "where", part: { n: Number.NaN } },
    { read: "where", part: { project: undefined } },
    { read: "of", part: true },
    { read: "where" },
  ];

  const replies = await Promise.all(
    bad.map((value) =>
      app.server.run(board.answer, { input: { address: "tasks.ask", value, meta: {} } }),
    ),
  );
  const good = await app.server.run(board.answer, {
    input: { address: "tasks.ask", value: { read: "of", part: "x" }, meta: {} },
  });

  expect(replies.map((r) => Object(r).kind)).toEqual(bad.map(() => "invalid"));
  expect(good).toEqual({ ok: true, value: [] });
});

test("a part with a boolean or a null field is asked over the wire and comes back ready (#129)", async () => {
  type Job = { id: string; done: boolean; owner: string | null };
  const jobs = keyedData({
    label: "job.items",
    mode: "keyed",
    key: (j: Job) => ({ id: j.id, done: j.done, owner: j.owner }),
  });
  const crew = remoteData({ jobs });
  const server = await createScope({
    capsules: withCapsules([crew({ serve: withRemoteDataServer() }), memory.server({ services: [crew] })]),
  }).ready;
  closers.push(() => server.close());
  server.controller(jobs).set({ id: "a", done: true, owner: null });
  server.controller(jobs).set({ id: "b", done: false, owner: "kim" });
  server.controller(jobs).set({ id: "c", done: false, owner: "null" });
  const tab = await createScope({
    capsules: withCapsules([memory.client({ peer: server }), crew({ read: memory.client })]),
  }).ready;
  closers.push(() => tab.close());

  const reads = [crew.jobs.where({ done: true }), crew.jobs.where({ owner: null })];
  const readers = reads.map((read) => tab.resolve(read));
  const states = reads.map((read) => tab.resolve(crew.status(read)));
  const stops = readers.map((reader) => reader.watch(() => undefined));
  await until(() => states.every((state) => state.get()?.status === "ready"));

  expect(readers.map((reader) => reader.get().map((j) => j.id))).toEqual([["a"], ["a"]]);
  for (const stop of stops) stop();
});

test("a status of a part or a window with undefined, or of a bare key, raises InvalidKey (#129)", () => {
  const reads = [
    () => board.status(board.tasks.where({ project: undefined })),
    () => board.status(board.tasks.where({ project: "p1" }, { limit: undefined } as never)),
    () => board.status(board.tasks.of(true as never)),
  ];

  const payloads = reads.map((read) => {
    try {
      read();
    } catch (error) {
      if (!isError(error, "InvalidKey")) throw error;
      return error.payload;
    }
    return undefined;
  });

  expect(payloads).toEqual([
    { label: "task.items", field: "project" },
    { label: "task.items", field: "limit" },
    { label: "task.items", field: "" },
  ]);
});

test("a part names one slot whatever the order of its fields", async () => {
  const app = await boot();
  const tab = await app.client();
  const one = tab.resolve(board.tasks.where({ id: "a", project: "p1" }));
  one.watch(() => undefined);
  await until(() => one.get().length > 0);

  await app.write(task("p1", "a", "renamed"));
  await until(() => one.get()[0]?.title === "renamed");

  expect(app.seen.filter((s) => s.key === "tasks.ask").map((s) => s.input)).toEqual([
    { read: "where", part: { id: "a", project: "p1" } },
    { read: "of", part: { project: "p1", id: "a" } },
  ]);
});

test("a member held by another part stays when one part leaves", async () => {
  const app = await boot();
  const tab = await app.client();
  const byProject = watchPart(tab, "p1");
  const byId = tab.resolve(board.tasks.where({ id: "a" }));
  const stop = byId.watch(() => undefined);
  await until(() => byProject.read().length > 0 && byId.get().length > 0);

  byProject.stop();
  const kept = all(tab);
  stop();

  expect(kept).toEqual([task("p1", "a")]);
  expect(all(tab)).toEqual([]);
});

test("a root and a session that read one part share one stream", async () => {
  const app = await boot();
  const tab = await app.client();
  const session = tab.createSession();
  const root = watchPart(tab, "p1");
  const own = watchPart(session, "p1");
  await until(() => root.read().length > 0 && own.read().length > 0);

  root.stop();
  await app.write(task("p1", "a", "renamed"));
  await until(() => own.read()[0]?.title === "renamed");

  expect(app.seen.filter((s) => s.key === "tasks")).toHaveLength(1);
  expect(app.ended).not.toContain("tasks");
  own.stop();
  await session.close();
});

test("a refused ask is a fault, and the next good answer clears it", async () => {
  const app = await boot();
  const tab = await app.client();
  const p1 = watchPart(tab, "p1");
  await until(() => p1.read().length > 0);
  const faults = () => tab.resolve(board.faults).get().tasks;

  app.refuseAsks(true);
  await tab.run(board.invalidate, { input: { tasks: { project: "p1" } } });
  const refused = faults();
  app.refuseAsks(false);
  await tab.run(board.invalidate, { input: { tasks: { project: "p1" } } });

  expect(refused).toMatchObject({ fault: "refused" });
  expect(faults()).toBe(undefined);
});

test("an answer for a part that left is dropped", async () => {
  const app = await boot();
  const tab = await app.client();
  const p1 = watchPart(tab, "p1");
  const p2 = watchPart(tab, "p2");
  await until(() => p1.read().length > 0 && p2.read().length > 0);

  const held = app.holdAsk();
  const asked = tab.run(board.invalidate, { input: { tasks: { project: "p1" } } });
  await until(() => held.reached);
  p1.stop();
  held.release();
  await asked;

  expect(all(tab)).toEqual([task("p2", "b")]);
});

test("the server's own view of the board holds every member", async () => {
  const app = await boot();

  await app.write(task("p1", "c"));

  expect(app.server.resolve(board.tasks).get()).toEqual([
    task("p1", "a"),
    task("p2", "b"),
    task("p1", "c"),
  ]);
});

test("invalidate is a reserved key", () => {
  const reserved = () => remoteData({ invalidate: data({ initial: 0 }) });

  expect(reserved).toThrow("invalidate is a reserved key");
});

test("an of and a where of one key are two parts on the client", async () => {
  const app = await boot();
  const tab = await app.client();
  const one = tab.resolve(board.tasks.of({ project: "p1", id: "a" }));
  one.watch(() => undefined);
  const pair = tab.resolve(board.tasks.where({ project: "p1", id: "a" }));
  const stop = pair.watch(() => undefined);
  await until(() => one.get() !== undefined && pair.get().length > 0);

  stop();

  expect(one.get()).toEqual(task("p1", "a"));
  expect(all(tab)).toEqual([task("p1", "a")]);
});

test("a reader still gets signals after another client leaves its part", async () => {
  const app = await boot();
  const [a, b] = await Promise.all([app.client(), app.client()]);
  const left = watchPart(a, "p1");
  const stays = watchPart(b, "p1");
  await until(() => left.read().length > 0 && stays.read().length > 0);

  left.stop();
  await until(() => app.ended.includes("tasks"));
  await app.write(task("p1", "a", "renamed"));
  await until(() => stays.read()[0]?.title === "renamed");

  expect(stays.read()).toEqual([task("p1", "a", "renamed")]);
});

test("a member stays only for a part that matches it on every field", async () => {
  const app = await boot();
  const tab = await app.client();
  const p1 = watchPart(tab, "p1");
  const other = tab.resolve(board.tasks.where({ project: "p2", id: "a" }));
  other.watch(() => undefined);
  await until(() => p1.read().length > 0);

  p1.stop();

  expect(all(tab)).toEqual([]);
  expect(board.invalidate.label).toBe("remoteData.invalidate");
});

test("a part that a part in use holds whole rides its stream and asks once per set", async () => {
  const app = await boot();
  const tab = await app.client();
  const p1 = watchPart(tab, "p1");
  await until(() => p1.read().length > 0);
  const one = tab.resolve(board.tasks.of({ project: "p1", id: "a" }));
  one.watch(() => undefined);
  const before = app.seen.length;

  await app.write(task("p1", "a", "renamed"));
  await until(() => one.get()?.title === "renamed");

  expect(app.seen.filter((s) => s.key === "tasks")).toHaveLength(1);
  expect(app.seen.slice(before)).toEqual([
    { key: "tasks.ask", input: { read: "of", part: { project: "p1", id: "a" } } },
  ]);
});

test("a part whose cover leaves gets its own stream and stays fresh", async () => {
  const app = await boot();
  const tab = await app.client();
  const p1 = watchPart(tab, "p1");
  await until(() => p1.read().length > 0);
  const one = tab.resolve(board.tasks.of({ project: "p1", id: "a" }));
  one.watch(() => undefined);

  p1.stop();
  await until(() => app.seen.filter((s) => s.key === "tasks").length === 2);
  await app.write(task("p1", "a", "renamed"));
  await until(() => one.get()?.title === "renamed");

  expect(app.seen.filter((s) => s.key === "tasks").map((s) => s.input)).toEqual([
    { read: "where", part: { project: "p1" } },
    { read: "of", part: { project: "p1", id: "a" } },
  ]);
  expect(all(tab)).toEqual([task("p1", "a", "renamed")]);
});

test("a part whose cover leaves rides another cover, and a part with its own stream keeps it", async () => {
  const app = await boot();
  const tab = await app.client();
  const p1 = watchPart(tab, "p1");
  const p2 = watchPart(tab, "p2");
  const byId = tab.resolve(board.tasks.where({ id: "a" }));
  byId.watch(() => undefined);
  await until(() => p1.read().length > 0 && p2.read().length > 0);
  const one = tab.resolve(board.tasks.of({ project: "p1", id: "a" }));
  one.watch(() => undefined);
  const streams = () => app.seen.filter((s) => s.key === "tasks").length;

  p1.stop();
  await new Promise((done) => setTimeout(done, 30));
  await app.write(task("p1", "a", "renamed"));
  await until(() => one.get()?.title === "renamed");

  expect(streams()).toBe(3);
});

test("a write's signal carries its send span, and the reader's ask links it", async () => {
  const add = operation({
    label: "tasks.add",
    input: Task,
    depends: { items: tasks.controller },
    run: ({ items }, { input }) => items.set(input),
  });
  // As an op that writes its store, then calls invalidate: the send is in the writer's trace.
  const touch = operation({
    label: "tasks.touch",
    depends: { invalidate: board.invalidate },
    run: ({ invalidate }) => invalidate.run({ input: { tasks: { project: "p1", id: "a" } } }),
  });
  const sent: Observe.Span[] = [];
  const server = await createScope({
    observe: withTrace({ export: (x) => void sent.push(x) }),
    capsules: withCapsules([board({ serve: withRemoteDataServer() }), memory.server({ services: [board] })]),
  }).ready;
  closers.push(() => server.close());
  const taken: Observe.Span[] = [];
  const tab = await createScope({
    observe: withTrace({ export: (x) => void taken.push(x) }),
    capsules: withCapsules([memory.client({ peer: server }), board({ read: memory.client })]),
  }).ready;
  closers.push(() => tab.close());
  const p1 = tab.resolve(board.tasks.where({ project: "p1" }));
  p1.watch(() => undefined);
  const receives = () => taken.filter((x) => x.name === "remoteData.receive");
  const sends = () => sent.filter((x) => x.name === "remoteData.send");
  await until(() => receives().length === 1); // the join's first signal: the part itself

  server.run(add, { input: task("p1", "a") });
  await until(() => p1.get().length === 1 && receives().length === 2);
  await server.run(touch);
  await until(() => receives().length === 3);

  const linked = (send: Observe.Span, receive: Observe.Span) => {
    const traceparent = `00-${send.traceId}-${send.spanId}-01`;
    expect(receive.events.map((e) => [e.name, e.attributes])).toEqual([["link", { traceparent }]]);
    expect(receive.attributes).toMatchObject({ "messaging.operation.type": "process" });
    const under = taken.filter((x) => x.traceId === receive.traceId).map((x) => x.name);
    expect(under).toContain("tasks.ask");
  };
  expect(sends()[0]!.attributes).toMatchObject({
    "messaging.operation.type": "send",
    "messaging.destination.name": "tasks",
  });
  linked(sends()[0]!, receives()[1]!);
  const writer = sent.find((x) => x.name === "tasks.touch")!;
  expect(sends()[1]!.traceId).toBe(writer.traceId);
  expect(sends()[1]!.attributes).toMatchObject({ "messaging.destination.name": "tasks" });
  linked(sends()[1]!, receives()[2]!);
});

test("a guard reads the part with its type: a join and an ask give it, another call none", () => {
  const join = board.part({ key: "tasks", input: { read: "where", part: { project: "p1" } } });
  const ask = board.part({ key: "tasks.ask", input: { read: "of", part: task("p1", "a") } });

  expectTypeOf(join).toEqualTypeOf<
    { readonly project?: string; readonly id?: string } | undefined
  >();
  expect(join?.project).toBe("p1");
  expect(ask?.id).toBe("a");
  expect(board.part({ key: "other", input: {} })).toBeUndefined();
});

test("a refused part waits for a trigger: no ask again until an invalidate names it", async () => {
  const app = await boot({ refuse: "p2" });
  const tab = await app.client();
  const opens = () => app.seen.filter((s) => s.key === "tasks").length;
  const state = tab.resolve(board.status(board.tasks.where({ project: "p2" })));

  const p2 = watchPart(tab, "p2");
  await until(() => state.get()?.status === "fault");
  const first = opens();
  await new Promise((done) => setTimeout(done, 400));

  expect(opens()).toBe(first);
  await tab.run(board.invalidate, { input: { tasks: { project: "p2" } } });
  await until(() => opens() > first);
  p2.stop();
});

test("a part is pending until its first answer, ready with no member, gone when it leaves", async () => {
  const app = await boot();
  const tab = await app.client();
  const read = board.tasks.where({ project: "p9" });
  const state = tab.resolve(board.status(read));

  expect(state.get()).toBeUndefined();
  const p9 = watchPart(tab, "p9");
  expect(state.get()).toMatchObject({ status: "pending" }); // the join, before any answer
  await until(() => state.get()?.status === "ready");

  expect(p9.read()).toEqual([]);
  p9.stop();
  expect(state.get()).toBeUndefined();
});

test("a part that rides a ready part is ready at once", async () => {
  const app = await boot();
  const tab = await app.client();
  const all = tab.resolve(board.tasks.where({}));
  const stop = all.watch(() => undefined);
  const whole = tab.resolve(board.status(board.tasks.where({})));
  await until(() => whole.get()?.status === "ready");

  const one = watchPart(tab, "p1");
  const state = tab.resolve(board.status(board.tasks.where({ project: "p1" })));

  expect(state.get()).toMatchObject({ status: "ready" });
  one.stop();
  stop();
});

test("a ready part that an ask refuses goes to fault, and keeps its members", async () => {
  const app = await boot();
  const tab = await app.client();
  const state = tab.resolve(board.status(board.tasks.where({ project: "p1" })));
  const p1 = watchPart(tab, "p1");
  await until(() => state.get()?.status === "ready");

  app.refuseAsks(true);
  await tab.run(board.invalidate, { input: { tasks: { project: "p1" } } });
  await until(() => state.get()?.status === "fault");

  expect(state.get()).toMatchObject({ status: "fault", fault: { fault: "refused" } });
  expect(p1.read()).toEqual([task("p1", "a")]);
  p1.stop();
});

test("a part no server serves is the server's missing, and waits as an answer does", async () => {
  const server = await createScope({ capsules: withCapsules([memory.server({ services: [] })]) }).ready;
  closers.push(() => server.close());
  const tab = await createScope({
    capsules: withCapsules([memory.client({ peer: server }), board({ read: memory.client })]),
  }).ready;
  closers.push(() => tab.close());
  const state = tab.resolve(board.status(board.tasks.where({ project: "p1" })));
  let told = 0;
  const unwatch = state.watch(() => void told++);

  const p1 = watchPart(tab, "p1");
  await until(() => state.get()?.status === "fault");
  const first = told;
  await new Promise((done) => setTimeout(done, 400));

  expect(state.get()).toMatchObject({
    status: "fault",
    fault: { fault: "missing", from: "server" },
  });
  expect(told).toBe(first); // a link would heal with back-off: 50, 100, 200 ms
  p1.stop();
  unwatch();
});

test("a part whose transport throws is a bug: failed on this side, and it waits", async () => {
  // A peer that throws, as a backend with a bug: the transport throws.
  const bare = {
    createSession: () => ({
      resolve: () => {
        throw new Error("broken peer");
      },
    }),
  } as never;
  const tab = await createScope({
    capsules: withCapsules([memory.client({ peer: bare }), board({ read: memory.client })]),
  }).ready;
  closers.push(() => tab.close());
  const state = tab.resolve(board.status(board.tasks.where({ project: "p1" })));
  let told = 0;
  const unwatch = state.watch(() => void told++);

  const p1 = watchPart(tab, "p1");
  await until(() => state.get()?.status === "fault");
  const first = told;
  await new Promise((done) => setTimeout(done, 400));

  expect(state.get()).toMatchObject({ status: "fault", fault: { fault: "failed", from: "local" } });
  expect(told).toBe(first);
  p1.stop();
  unwatch();
});

test("a server that closes while a client watches: its close settles, and the part shows link", async () => {
  const app = await boot();
  const tab = await app.client();
  const state = tab.resolve(board.status(board.tasks.where({ project: "p1" })));
  const p1 = watchPart(tab, "p1");
  await until(() => state.get()?.status === "ready");

  const closed = await Promise.race([
    Promise.resolve(app.server.close()).then(() => "settled"),
    new Promise((done) => setTimeout(() => done("hung"), 1000)),
  ]);
  await until(() => state.get()?.status === "fault");
  await new Promise((done) => setTimeout(done, 200)); // the heal finds the server gone

  expect(closed).toBe("settled");
  expect(state.get()).toMatchObject({ status: "fault", fault: { fault: "link", from: "local" } });
  p1.stop();
});

test("two boards with one cell name fail the server's start, and the fault names both cells", async () => {
  const Flow = z.object({ id: z.string() });
  const cell = (label: string) =>
    keyedData({ label, mode: "keyed", parse: Flow, key: (f) => ({ id: f.id }) });
  const approvals = remoteData({ flows: cell("approvals.flows") });
  const admin = remoteData({ flows: cell("admin.flows") });

  const failed = await createScope({
    capsules: withCapsules([
      approvals({ serve: withRemoteDataServer() }),
      admin({ serve: withRemoteDataServer() }),
      memory.server({ services: [approvals, admin] }),
    ]),
  }).ready.then(
    (scope) => scope.close(),
    (error: unknown) => error,
  );

  // Before: both served "flows", the first won, and admin's client got the approvals rows.
  expect(failed).toMatchObject({
    kind: "DuplicateAddress",
    payload: { address: "flows", services: ["approvals.flows", "admin.flows"] },
  });
});

test("a clash names the cell by its label: an ask address finds its cell, no label gives the board", async () => {
  const Flow = z.object({ id: z.string() });
  const flows = keyedData({
    label: "flows.rows",
    mode: "keyed",
    parse: Flow,
    key: (f) => ({ id: f.id }),
  });
  const keyed = remoteData({ flows });
  const calls = rpc({ "flows.ask": { input: z.null(), output: z.null() } });
  const plain = [
    remoteData({ count: data({ initial: 0 }) }),
    remoteData({ count: data({ initial: 1 }) }),
  ];
  const clash = async (capsules: NonNullable<Parameters<typeof createScope>[0]>["capsules"]) => {
    const scope = createScope({ capsules: withCapsules(capsules) });
    const error = await scope.ready.then(
      () => null,
      (e: unknown) => e,
    );

    await scope.close().catch(() => undefined);
    return Object(error).payload;
  };

  expect(
    await clash([keyed({ serve: withRemoteDataServer() }), memory.server({ services: [keyed, calls] })]),
  ).toEqual({ address: "flows.ask", services: ["flows.rows", "rpc"] });
  expect(
    await clash([...plain.map((b) => b({ serve: withRemoteDataServer() })), memory.server({ services: plain })]),
  ).toEqual({ address: "count", services: ["remoteData", "remoteData"] });
});

test("a plain address cannot hide a keyed ask on the same board", async () => {
  const service = remoteData({ tasks, "tasks.ask": data({ initial: 0 }) });
  const failed = await createScope({
    capsules: withCapsules([service({ serve: withRemoteDataServer() }), memory.server({ services: [service] })]),
  }).ready.then(
    (scope) => scope.close(),
    (error: unknown) => error,
  );

  expect(failed).toMatchObject({ kind: "DuplicateAddress", payload: { address: "tasks.ask" } });
});

test("ten sets in a batch and one setMany on the server send what ten plain sets send", async () => {
  const taken: Observe.Span[] = [];
  const asks: unknown[] = [];
  const guard = operation({
    label: "guard",
    input: hook.start,
    run: (_, { input }) => void (input.key === "tasks.ask" && asks.push(input.input)),
  });
  type Items = Scope.KeyedController<Task, { project: string; id: string }>;
  const page = (label: string, write: (items: Items, rows: Task[]) => void) =>
    operation({
      label,
      input: z.array(Task),
      depends: { items: tasks.controller },
      run: ({ items }, { input }) => write(items, input),
    });
  const rows = (prefix: string) =>
    Array.from({ length: 10 }, (_, at) => task(at % 2 ? "p2" : "p1", `${prefix}${at}`));
  const each = (items: Items, page: Task[]) => {
    for (const row of page) items.set(row);
  };
  const server = await createScope({
    capsules: withCapsules([board({ serve: withRemoteDataServer(), onStart: [guard] }), memory.server({ services: [board] })]),
  }).ready;
  closers.push(() => server.close());
  const client = async () => {
    const scope = await createScope({
      observe: withTrace({ export: (x) => void taken.push(x) }),
      capsules: withCapsules([memory.client({ peer: server }), board({ read: memory.client })]),
    }).ready;
    closers.push(() => scope.close());
    return scope;
  };
  const [a, b] = await Promise.all([client(), client()]);
  const p1 = watchPart(a, "p1");
  const p2 = watchPart(b, "p2");
  watchPart(b, "p3");
  const ready = (n: number) => p1.read().length === n && p2.read().length === n;
  const count = () => ({
    signals: taken.filter((x) => x.name === "remoteData.receive").length,
    asks: asks.length,
  });
  const pass = async (label: string, n: number, write: (items: Items, page: Task[]) => void) => {
    const before = count();
    server.run(page(label, write), { input: rows(label) });
    await until(() => ready(n));
    const after = count();
    return { signals: after.signals - before.signals, asks: after.asks - before.asks };
  };
  const status = (scope: Scope.Handle, project: string) =>
    scope.resolve(board.status(board.tasks.where({ project }))).get()?.status;
  await until(
    () => status(a, "p1") === "ready" && status(b, "p2") === "ready" && status(b, "p3") === "ready",
  );

  const plain = await pass("plain", 5, each);
  const held = await pass("held", 10, (items, page) => batch(() => each(items, page)));
  const many = await pass("many", 15, (items, page) => items.setMany(page));

  expect(held).toEqual(plain);
  expect(many).toEqual(plain);
  expect(plain).toEqual({ signals: 2, asks: 2 });
  expect(all(a).map((t) => t.project)).toEqual(Array(15).fill("p1"));
  expect(all(b).map((t) => t.project)).toEqual(Array(15).fill("p2"));
});
