import { memory } from "@tinkered/core/testing";
import { afterEach, expect, test } from "vite-plus/test";
import { z } from "zod";

import { capsule, createScope, data, operation, remoteData, rpc } from "@/main";

// #82: an install carries what its handle carries, so docs reach each unit through its install.

const closers: Array<() => unknown> = [];

afterEach(async () => {
  for (const c of closers.splice(0).reverse()) await c();
});

const tick = (ms = 40) => new Promise((r) => setTimeout(r, ms));

const wave = z.object({ room: z.string(), id: z.string(), hue: z.number() });

const waves = data({
  label: "sea.waves",
  mode: "keyed",
  parse: wave,
  key: (w) => ({ room: w.room, id: w.id }),
});

const presses = data({ label: "sea.presses", initial: 0 });

const seaApi = rpc({
  "wave.press": { input: wave, output: z.object({ count: z.number() }) },
});

const sea = capsule({
  label: "sea",
  exports: { board: remoteData({ waves, presses }), api: seaApi },
});

const press = operation({
  label: "wave.press.here",
  input: wave,
  depends: { count: presses.controller },
  run: async ({ count }) => {
    count.set(count.get() + 1);
    return { count: count.get() };
  },
});

test("a remoteData install is still a list, and carries the members of its handle", () => {
  const board = sea.board({ serve: true });

  expect(Array.isArray(board)).toBe(true);
  expect(board.waves).toBe(sea.board.waves);
  expect(board.presses).toBe(sea.board.presses);
  expect(board.faults).toBe(sea.board.faults);
  expect(board.invalidate).toBe(sea.board.invalidate);
  expect(board.drop).toBe(sea.board.drop);
  expect(board.fault).toBe(sea.board.fault);
  expect(board.status).toBe(sea.board.status);
  expect(board.part).toBe(sea.board.part);
  expect(board.addresses).toEqual(sea.board.addresses);
  expect(board.answer).toBe(sea.board.answer);
  expect(board.stream).toBe(sea.board.stream);
  expect(board.label).toBe(sea.board.label);
});

test("an rpc install carries the members of its handle that a service and a caller read", () => {
  const api = sea.api({ implement: { "wave.press": press } });

  expect(api["wave.press"]).toBe(sea.api["wave.press"]);
  expect(api.addresses).toEqual(["wave.press"]);
  expect(api.uploads).toBe(sea.api.uploads);
  expect(api.fault).toBe(sea.api.fault);
  expect(api.contracts).toBe(sea.api.contracts);
});

test("services takes installs: a call and a read go end to end, each reached through its install", async () => {
  const board = sea.board({ serve: true });
  const api = sea.api({ implement: { "wave.press": press } });
  const server = await createScope({
    capsules: [board, api, memory.server({ services: [board, api] })],
  }).ready;
  closers.push(() => server.close());

  const reading = sea.board({ read: memory.client });
  const asking = sea.api({ remote: memory.client });
  const client = await createScope({
    capsules: [memory.client({ peer: server }), reading, asking],
  }).ready;
  closers.push(() => client.close());

  const input = { room: "r1", id: "w1", hue: 3 };
  expect(await client.run(asking["wave.press"], { input })).toEqual({ count: 1 });
  await tick();
  expect(client.resolve(reading.presses).get()).toBe(1);
});
