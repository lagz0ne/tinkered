import { createScope, data, operation, remoteData, rpc } from "@tinkered/core";
import type { Clock } from "@tinkered/core";
import { afterEach, expect, test } from "vitest";
import { z } from "zod";

import { ws } from "@/client";
import { ws as wsServer } from "@/index";

// A dead link is one that says nothing (ADR 0230): these servers go silent, they do not close.

const closers: Array<() => unknown> = [];

afterEach(async () => {
  for (const c of closers.splice(0).reverse()) await c();
});

const turn = () => new Promise((r) => setImmediate(r));

const until = async (seen: () => boolean) => {
  const last = performance.now() + 3000;
  while (!seen()) {
    if (performance.now() > last) throw new Error("it did not come");
    await turn();
  }
};

const api = rpc({ slow: { input: z.null(), output: z.number() } });
const total = data<number>({ label: "total", initial: 0 });
const board = remoteData({ total });
const keepAlive = { every: 5000, wait: 1000 };

/** A clock that moves only in `pass`, from one sleep's end to the next. */
function hands() {
  let now = 0;
  const open = new Set<{ at: number; end: () => void }>();
  const clock: Clock.Handle = {
    currentTimeMillis: () => now,
    currentTimeNanos: () => BigInt(now) * 1_000_000n,
    sleep: (ms, signal) =>
      new Promise((done, broke) => {
        const one = { at: now + ms, end: done };
        open.add(one);
        signal?.addEventListener("abort", () => (open.delete(one), broke(signal.reason)));
      }),
  };
  const pass = async (ms: number) => {
    const end = now + ms;
    for (;;) {
      const [next] = [...open].filter((o) => o.at <= end).sort((a, b) => a.at - b.at);
      if (!next) break;

      open.delete(next);
      now = next.at;
      next.end();
      await turn();
    }
    now = end;
  };
  return { clock, pass, open };
}

/** A server on a real port that takes sockets and frames, and never says a word. */
function mute(upgrade = true) {
  const frames: string[] = [];
  const bun = Bun.serve({
    port: 0,
    idleTimeout: 0,
    websocket: { message: (_, frame) => void frames.push(String(frame)) },
    fetch: (r, b) => (upgrade && b.upgrade(r) ? undefined : new Promise<Response>(() => {})),
  });
  closers.push(() => bun.stop(true));
  return { frames, url: `ws://localhost:${bun.port}/rpc` };
}

/** Tinker's own server: `slow` answers when the test says so. */
async function real() {
  const { promise, resolve } = Promise.withResolvers<number>();
  const slow = operation({ label: "slow.here", input: z.null(), run: () => promise });
  const transport = wsServer.server({ path: "/rpc", services: [api as never, board as never] });
  const scope = await createScope({
    capsules: [api({ implement: { slow } }), board({ serve: true }), transport],
  }).ready;
  closers.push(() => scope.close());

  const door = scope.resolve(transport);
  const bun = Bun.serve({
    port: 0,
    idleTimeout: 0,
    websocket: door.websocket as never,
    fetch: (r, b) => door.upgrade(r, scope, b as never) ?? undefined,
  });
  closers.push(() => bun.stop(true));

  return { scope, answer: resolve, url: `ws://localhost:${bun.port}/rpc` };
}

/** The sockets a tab makes, one url after the other, and each frame it sends and gets. */
function wire(...urls: string[]) {
  const seen = { made: 0, sent: [] as string[], got: [] as string[] };
  const socket = () => {
    const one = new WebSocket(urls[Math.min(seen.made++, urls.length - 1)]!);
    const send = one.send.bind(one);
    one.send = (frame) => (seen.sent.push(String(frame)), send(frame));
    one.addEventListener("message", (e) => seen.got.push(String(e.data)));
    return one;
  };
  return { seen, socket };
}

const ping = '[{"i":0}]';

test("a link that does not answer its ping is dropped: the waiting call fails, the next call works", async () => {
  const [{ clock, pass }, dead, live] = [hands(), mute(), await real()];
  const { seen, socket } = wire(dead.url, live.url);
  const tab = await createScope({
    clock,
    capsules: [ws.client({ url: dead.url, socket, keepAlive }), api({ remote: ws.client })],
  }).ready;
  closers.push(() => tab.close());

  let end: unknown;
  void tab.run(api.slow, { input: null }).catch((e: unknown) => (end = api.fault.is(e) && e));
  await until(() => dead.frames.length === 1);
  await pass(5000);
  await until(() => dead.frames[1] === ping);
  await pass(999);
  expect(end).toBe(undefined);
  await pass(1);
  await until(() => end !== undefined);

  expect(end).toMatchObject({ fault: "link", from: "local", sent: true });
  live.answer(7);
  expect(await tab.run(api.slow, { input: null })).toBe(7);
  expect(seen.made).toBe(2);
});

test("a server that answers keeps the link, and a call may wait longer than the ping", async () => {
  const [{ clock, pass }, live] = [hands(), await real()];
  const { seen, socket } = wire(live.url);
  const tab = await createScope({
    clock,
    capsules: [ws.client({ url: live.url, socket, keepAlive }), api({ remote: ws.client })],
  }).ready;
  closers.push(() => tab.close());

  const waiting = tab.run(api.slow, { input: null });
  await until(() => seen.sent.length === 1);
  for (let n = 1; n <= 3; n++) {
    await pass(5000);
    await until(() => seen.got.length === n);
  }
  live.answer(7);

  expect(await waiting).toBe(7);
  expect(seen.sent.slice(1)).toEqual([ping, ping, ping]);
  expect(seen.made).toBe(1);
});

test("a link that hears something else sends no ping", async () => {
  const [{ clock, pass }, live] = [hands(), await real()];
  const { seen, socket } = wire(live.url);
  const tab = await createScope({
    clock,
    capsules: [ws.client({ url: live.url, socket, keepAlive }), board({ read: ws.client })],
  }).ready;
  closers.push(() => tab.close());

  for (let n = 1; n <= 4; n++) {
    await pass(3000);
    live.scope.controller(total).set(n);
    await until(() => tab.resolve(board.total).get() === n);
  }

  expect(seen.sent).not.toContain(ping);
});

test("remote data comes back by itself from a silent link", async () => {
  const [{ clock, pass }, dead, live] = [hands(), mute(), await real()];
  live.scope.controller(total).set(42);
  const { socket } = wire(dead.url, live.url);
  const tab = createScope({
    clock,
    capsules: [ws.client({ url: dead.url, socket, keepAlive }), board({ read: ws.client })],
  });
  closers.push(() => tab.close());

  await until(() => dead.frames.length === 1);
  await pass(5000);
  await until(() => dead.frames.length === 2);
  await pass(1100);
  await tab.ready;

  await until(() => tab.resolve(board.total).get() === 42);
});

test("a socket that does not open in 10 s is given up: its call fails, and never ran", async () => {
  const [{ clock, pass }, dead] = [hands(), mute(false)];
  const { seen, socket } = wire(dead.url);
  const tab = await createScope({
    clock,
    capsules: [ws.client({ url: dead.url, socket, keepAlive }), api({ remote: ws.client })],
  }).ready;
  closers.push(() => tab.close());

  let end: unknown;
  void tab.run(api.slow, { input: null }).catch((e: unknown) => (end = api.fault.is(e) && e));
  await until(() => seen.made === 1);
  await pass(9999);
  expect(end).toBe(undefined);
  await pass(1);
  await until(() => end !== undefined);

  expect(end).toMatchObject({ fault: "link", from: "local", sent: false });
});

test("with no keepAlive the client sends no ping", async () => {
  const [{ clock, pass }, dead] = [hands(), mute()];
  const tab = await createScope({
    clock,
    capsules: [ws.client({ url: dead.url }), api({ remote: ws.client })],
  }).ready;
  closers.push(() => tab.close());

  void tab.settle(api.slow, { input: null });
  await until(() => dead.frames.length === 1);
  await pass(120_000);

  expect(dead.frames).not.toContain(ping);
});

test("a closed scope leaves no timer behind", async () => {
  const [{ clock, open }, live] = [hands(), await real()];
  const tab = await createScope({
    clock,
    capsules: [ws.client({ url: live.url, keepAlive }), api({ remote: ws.client })],
  }).ready;
  live.answer(7);
  await tab.run(api.slow, { input: null });

  await tab.close();

  expect(open.size).toBe(0);
});
