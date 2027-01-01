import { expect, expectTypeOf, test } from "vitest";

import { capsule, createScope, data, isStarting, operation, type Scope } from "@/index";

/** What the store holds once `start` opens it. */
const opened = data<string>({ initial: "none" });

/** Async, so its type says what a call during start returns: a promise. */
const read = operation({
  label: "read",
  depends: { opened },
  run: async ({ opened }) => opened,
});

/** Sync: after start, its run answers sync again. */
const readNow = operation({
  label: "readNow",
  depends: { opened },
  run: ({ opened }) => opened,
});

/** The test opens the store by hand: start waits on this. */
let gate = Promise.withResolvers<void>();

const store = capsule({
  label: "store",
  exports: { read, readNow },
  hooks: {
    async start({ next, load }) {
      await next();
      await gate.promise;
      load(opened, { role: "state", explain: "Opens the store" }).set("open");
    },
  },
});

const broken = capsule({
  label: "broken",
  exports: { read },
  hooks: {
    async start() {
      throw new Error("start failed");
    },
  },
});

test("run before ready waits for start", async () => {
  gate = Promise.withResolvers();
  await using app = createScope({ capsules: [store] });

  const early = app.run(read);
  gate.resolve();

  expect(await early).toBe("open");
});

test("settle and session wait for start", async () => {
  gate = Promise.withResolvers();
  await using app = createScope({ capsules: [store] });

  const settled = app.settle(read);
  const inSession = app.session((scope) => scope.run(read));
  gate.resolve();

  expect(await settled).toMatchObject({ status: "success", value: "open" });
  expect(await inSession).toBe("open");
});

test("sessions made during start wait, at any depth", async () => {
  gate = Promise.withResolvers();
  await using app = createScope({ capsules: [store] });
  await using session = app.createSession();
  await using inner = session.createSession();

  const early = inner.run(read);
  gate.resolve();

  expect(await early).toBe("open");
});

test("an operation's controller waits for start", async () => {
  gate = Promise.withResolvers();
  await using app = createScope({ capsules: [store] });

  const control = app.controller(read);
  const early = control.run();
  gate.resolve();

  expect(await early).toBe("open");
  expect(await control.run()).toBe("open");
});

test("ready gives the started handle: a sync op answers sync", async () => {
  gate = Promise.withResolvers();
  await using app = createScope({ capsules: [store] });
  gate.resolve();
  const live = await app.ready;

  expect(live.run(readNow)).toBe("open");
});

test("a session made on the starting handle starts with it", async () => {
  gate = Promise.withResolvers();
  await using app = createScope({ capsules: [store] });
  await using session = app.createSession();

  expect(isStarting(session)).toBe(true);
  const early = session.run(read);
  gate.resolve();
  const live = await session.ready;

  expect(await early).toBe("open");
  expect(isStarting(live)).toBe(false);
  expect(live.run(readNow)).toBe("open");
});

test("settled gives the handle ready gives, on the root and on a session made during start", async () => {
  gate = Promise.withResolvers();
  await using app = createScope({ capsules: [store] });
  const session = app.createSession();

  gate.resolve();
  const settled = await app.settled;
  const sessionSettled = await session.settled;

  if (settled.status !== "success") throw settled;
  if (sessionSettled.status !== "success") throw sessionSettled;
  expect(settled.handle).toBe(await app.ready);
  expect(sessionSettled.handle).toBe(await session.ready);
});

test("a close during start: settled is cancelled with the reason ready rejects with", async () => {
  gate = Promise.withResolvers();
  const app = createScope({ capsules: [store] });
  const ready = app.ready.then(
    () => "resolved",
    (error: unknown) => error,
  );

  await app.close();
  gate.resolve();
  const settled = await app.settled;

  if (settled.status !== "cancelled") throw settled;
  expect(settled.reason).toBe(await ready);
  expect(settled.reason).toMatchObject({ code: 20 });
});

test("a session's ready rejects when start fails", async () => {
  await using app = createScope({ capsules: [broken] });

  await expect(app.createSession().ready).rejects.toThrow("start failed");
});

test("capsules that may be unset type as either handle", () => {
  const pick = (on: boolean): Scope.RootOptions["capsules"] => (on ? [store] : undefined);

  expectTypeOf(createScope({ capsules: pick(true) })).toEqualTypeOf<
    Scope.Handle | Scope.Starting
  >();
  expectTypeOf(createScope({ capsules: [store] })).toEqualTypeOf<Scope.Starting>();
  expectTypeOf(createScope()).toEqualTypeOf<Scope.Handle>();
});

test("the starting handle stays a promise after start", async () => {
  gate = Promise.withResolvers();
  await using app = createScope({ capsules: [store] });
  gate.resolve();
  await app.ready;

  const later = app.run(readNow);
  expect(later).toBeInstanceOf(Promise);
  expect(await later).toBe("open");
});

test("a sync throw after start is a rejection on the starting handle", async () => {
  const fails = operation({
    label: "fails",
    run: (): number => {
      throw new Error("sync fail");
    },
  });
  await using app = createScope({ capsules: [capsule({ label: "c", exports: { fails } })] });
  await app.ready;

  await expect(app.run(fails)).rejects.toThrow("sync fail");
});

test("after a failed start, a waiting run meets the closed scope", async () => {
  await using app = createScope({ capsules: [broken] });

  const early = app.run(read);
  const settled = app.settle(read);

  await expect(early).rejects.toThrow("Disposed");
  expect(await settled).toMatchObject({ status: "failed" });
  await expect(app.ready).rejects.toThrow("start failed");
});

test("a close during start: a waiting run meets the closed scope", async () => {
  gate = Promise.withResolvers();
  const app = createScope({ capsules: [store] });

  const early = app.run(read);
  const settled = app.settle(read);
  const closing = app.close();
  gate.resolve();

  await expect(early).rejects.toThrow("Disposed");
  expect((await settled).status).not.toBe("success");
  await closing;
});

test("await using closes the scope at the end of the block", async () => {
  let outside: ReturnType<typeof createScope> | undefined;
  {
    await using app = createScope();
    outside = app;
  }

  expect(() => outside?.run(readNow)).toThrow("Disposed");
});

test("the starting handle has every member of a started root", async () => {
  gate = Promise.withResolvers();
  gate.resolve();
  await using app = createScope({ capsules: [store], signal: new AbortController().signal });
  /** tsc lists each RootHandle member here, so a new member must be added to the face too. */
  const members = {
    run: 1,
    settle: 1,
    session: 1,
    controller: 1,
    createSession: 1,
    resolve: 1,
    release: 1,
    releaseNs: 1,
    onClose: 1,
    spans: 1,
    id: 1,
    idle: 1,
    settled: 1,
    capsules: 1,
    ready: 1,
    close: 1,
    closed: 1,
    [Symbol.asyncDispose]: 1,
  } satisfies Record<keyof Scope.RootHandle, 1>;
  const live = await app.ready;

  for (const name of Reflect.ownKeys(members)) {
    expect(name in app, String(name)).toBe(true);
    expect(typeof Reflect.get(app, name), String(name)).toBe(typeof Reflect.get(live, name));
  }
});

test("await using closes a scope with capsules at the end of the block", async () => {
  gate = Promise.withResolvers();
  gate.resolve();
  let outside: Scope.Handle | undefined;
  {
    await using app = createScope({ capsules: [store] });
    outside = await app.ready;
  }

  expect(() => outside?.run(readNow)).toThrow("Disposed");
});

test("idle on the starting handle waits for the work the scope owns", async () => {
  gate = Promise.withResolvers();
  gate.resolve();
  const work = Promise.withResolvers<void>();
  const slow = operation({ label: "slow", run: () => work.promise });
  await using app = createScope({ capsules: [store] });
  await app.ready;
  let drained = false;

  const running = app.run(slow);
  const idle = app.idle().then(() => {
    drained = true;
  });
  await Promise.resolve();
  const before = drained;
  work.resolve();
  await Promise.all([running, idle]);

  expect([before, drained]).toEqual([false, true]);
});

test("a close put on the starting handle is the close it gives back", async () => {
  gate = Promise.withResolvers();
  gate.resolve();
  await using app = createScope({ capsules: [store] });
  const close = app.close.bind(app);
  const mine: Scope.Handle["close"] = (options) => close(options);

  app.close = mine;

  expect(app.close).toBe(mine);
});

/** In no capsule, so a hook of any capsule may run it. */
const ping = operation({ label: "ping", run: () => "pong" });

/** Notes, for each run it sees, if the root still starts. */
const seen: boolean[] = [];

const watch = capsule({
  label: "watch",
  governance: true,
  hooks: {
    run(event) {
      seen.push(event.starting);
      return event.next();
    },
  },
});

const warm = capsule({
  label: "warm",
  hooks: {
    async start({ run, next }) {
      run(ping, {}, { role: "worker", explain: "Warms the store" });
      await next();
    },
  },
});

test("a run hook reads that the root still starts: true for a start hook's run, false after", async () => {
  seen.length = 0;
  const scope = await createScope({ capsules: [watch(), warm()] }).ready;

  scope.run(ping);
  await scope.close();

  expect(seen).toEqual([true, false]);
});

test("a call on the starting handle runs after the start: its run hook reads false", async () => {
  seen.length = 0;
  gate = Promise.withResolvers<void>();
  const scope = createScope({ capsules: [watch(), store()] });

  const answer = scope.run(ping);
  gate.resolve();
  await answer;
  await scope.close();

  expect(seen).toEqual([false]);
});
