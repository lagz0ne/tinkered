/** Bug 28 of docs/states/code-models: a stream stopped by its caller's signal. The paths come from
 * the `stream` model. Only a stream over the memory link, or one that runs where it is
 * implemented, shows them: a WebSocket client ends the watch itself on the abort. */
import { memory } from "@tinkered/core/testing";
import { expect, test } from "vitest";
import { z } from "zod";

import { withCapsules, channel, createScope, isError, operation, rpc } from "@/main";

test("bug 28: the caller's signal ends the loop clean when the op rejects on the stop (ADR 0169 d2)", async () => {
  const api = rpc({ ticks: { mode: "stream", input: z.null(), output: z.number() } });
  const ticks = operation({
    label: "ticks",
    input: z.null(),
    depends: { out: channel.required },
    run: async ({ out }) => {
      out.send(1);
      await new Promise<void>((_, reject) =>
        out.closed.addEventListener("abort", () => reject(out.closed.reason)),
      );
    },
  });
  const server = await createScope({
    capsules: withCapsules([api({ implement: { ticks } }), memory.server({ services: [api] })]),
  }).ready;
  const client = await createScope({
    capsules: withCapsules([memory.client({ peer: server }), api({ remote: memory.client })]),
  }).ready;
  const stop = new AbortController();
  const got: number[] = [];

  // 1. The stream gives a value. 2. The caller's signal aborts. 3. The op rejects with the reason.
  const values = await client.run(api.ticks, { input: null, signal: stop.signal });
  let end = "clean";
  try {
    for await (const value of values) {
      got.push(value);
      queueMicrotask(() => stop.abort("the user left"));
    }
  } catch (error) {
    if (isError(error, "Disposed")) throw error;
    end = "threw";
  }
  await client.close();
  await server.close();

  expect({ got, end }).toEqual({ got: [1], end: "clean" });
});

test("bug 28: a value sent after the caller's signal does not arrive (ADR 0169 d2)", async () => {
  const api = rpc({ ticks: { mode: "stream", input: z.null(), output: z.number() } });
  const ticks = operation({
    label: "ticks",
    input: z.null(),
    depends: { out: channel.required },
    run: async ({ out }) => {
      out.send(1);
      await new Promise<void>((done) => out.closed.addEventListener("abort", () => done()));
      out.send(2);
    },
  });
  const scope = await createScope({ capsules: withCapsules([api({ implement: { ticks } })]) }).ready;
  const stop = new AbortController();
  const got: number[] = [];

  // 1. The stream gives 1. 2. The caller's signal aborts. 3. The op sends 2 on its way out.
  const values = await scope.run(api.ticks, { input: null, signal: stop.signal });
  for await (const value of values) {
    got.push(value);
    stop.abort("the user left");
  }
  await scope.close();

  expect(got).toEqual([1]);
});

test("bug 28: the caller's signal ends the loop while the op still works (ADR 0169 d2)", async () => {
  const api = rpc({ ticks: { mode: "stream", input: z.null(), output: z.number() } });
  const work = Promise.withResolvers<void>();
  const said: string[] = [];
  const ticks = operation({
    label: "ticks",
    input: z.null(),
    depends: { out: channel.required },
    run: async ({ out }) => {
      out.send(1);
      await work.promise;
      said.push("the op ends");
    },
  });
  const scope = await createScope({ capsules: withCapsules([api({ implement: { ticks } })]) }).ready;
  const stop = new AbortController();

  // 1. The stream gives 1. 2. The loop waits for more. 3. The caller's signal aborts.
  const values = await scope.run(api.ticks, { input: null, signal: stop.signal });
  const read = (async () => {
    for await (const value of values) queueMicrotask(() => stop.abort(`after ${value}`));
    said.push("the loop ends");
  })();
  for (let i = 0; i < 40; i++) await Promise.resolve();
  work.resolve();
  await read;
  await scope.close({ graceful: true });

  expect(said).toEqual(["the loop ends", "the op ends"]);
});

test("bug 28: a value sent after a forced close does not arrive (ADR 0133 d1)", async () => {
  const api = rpc({ ticks: { mode: "stream", input: z.null(), output: z.number() } });
  const ticks = operation({
    label: "ticks",
    input: z.null(),
    depends: { out: channel.required },
    run: async ({ out }) => {
      out.send(1);
      await new Promise<void>((done) => out.closed.addEventListener("abort", () => done()));
      out.send(2);
    },
  });
  const scope = await createScope({ capsules: withCapsules([api({ implement: { ticks } })]) }).ready;
  const got: number[] = [];

  // 1. The stream gives 1. 2. You close, forced. 3. The op sends 2 on its way out.
  const values = await scope.run(api.ticks, { input: null });
  for await (const value of values) {
    got.push(value);
    void scope.close();
  }

  expect(got).toEqual([1]);
});
