import { expect, test } from "vitest";

import { withCapsules, createScope, data, capsule, operation } from "@/index";

function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

test("a call signal stops a run hook before it can start the body", async () => {
  const stop = new AbortController();
  const gate = deferred();
  const reason = new Error("steer");
  const events: string[] = [];
  const scope = createScope({
    capsules: withCapsules([
      capsule({
        label: "gate",
        governance: true,
        hooks: {
          run: async (event) => {
            await gate.promise;
            return event.next();
          },
        },
      }),
    ]),
  });
  const work = operation({ label: "work", run: () => events.push("body") });

  const running = scope.settle(work, { signal: stop.signal });
  stop.abort(reason);
  gate.resolve();

  expect(await running).toEqual({ status: "cancelled", reason });
  expect(events).toEqual([]);
  expect(await scope.close({ graceful: true })).toMatchObject({ status: "success" });
});

test("a call signal stops a session hook before it can start the body", async () => {
  const stop = new AbortController();
  const gate = deferred();
  const reason = new Error("steer");
  const events: string[] = [];
  const scope = createScope({
    capsules: withCapsules([
      capsule({
        label: "gate",
        hooks: {
          session: async (event) => {
            await gate.promise;
            return event.next();
          },
        },
      }),
    ]),
  });
  const work = operation({ label: "work", run: () => events.push("body") });

  const running = scope.settle(work, { signal: stop.signal });
  stop.abort(reason);
  gate.resolve();

  expect(await running).toEqual({ status: "cancelled", reason });
  expect(events).toEqual([]);
  expect(await scope.close({ graceful: true })).toMatchObject({ status: "success" });
});

test("a signalled run keeps hook access alive through graceful close", async () => {
  const stop = new AbortController();
  const gate = deferred();
  const value = data({ initial: "ready" });
  const scope = await createScope({
    capsules: withCapsules([
      capsule({
        label: "gate",
        governance: true,
        hooks: {
          run: async (event) => {
            await gate.promise;
            expect(event.load(value, { role: "state", explain: "Reads the gate" }).get()).toBe(
              "ready",
            );
            return event.next();
          },
        },
      }),
    ]),
  }).ready;

  const running = scope.settle(operation({ label: "inline", run: () => "done" }), { signal: stop.signal });
  const closing = scope.close({ graceful: true });
  gate.resolve();

  expect(await running).toEqual({ status: "success", value: "done" });
  expect(await closing).toMatchObject({ status: "success" });
});

test("a write hook shares the call signal with its active body", async () => {
  const stop = new AbortController();
  const reason = new Error("stop in write hook");
  const count = data({ initial: 0 });
  const scope = createScope({
    capsules: withCapsules([
      capsule({
        label: "stop-write",
        governance: true,
        hooks: {
          write: (event) => {
            stop.abort(reason);
            event.signal.throwIfAborted();
            event.next();
          },
        },
      }),
    ]),
  });

  const result = await scope.settle(
    operation({ label: "inline", depends: { count: count.controller }, run: ({ count }) => count.set(1) }),
    { signal: stop.signal },
  );

  expect(result).toEqual({ status: "cancelled", reason });
  expect(scope.resolve(count)).toBe(0);
  expect(await scope.close({ graceful: true })).toMatchObject({ status: "success" });
});
