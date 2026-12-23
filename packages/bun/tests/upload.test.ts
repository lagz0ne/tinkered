import { bytes, createScope, operation, rpc, transport } from "@tinkered/core";
import type { RpcBody } from "@tinkered/core";
import { memory } from "@tinkered/core/testing";
import { afterAll, expect, test } from "vitest";
import { z } from "zod";

import { ws } from "@/client";
import { http as httpServer, ws as wsServer } from "@/index";

const { hook } = transport;

// Bytes beside the socket (Q7 A): a key with a `bytes(...)` field goes on its own POST,
// `/rpc/<address>`, and the server checks it before it reads one byte. Each guard has a case.

const api = rpc({
  "file.put": {
    input: z.object({
      name: z.string(),
      file: bytes(z.custom<RpcBody>(), {
        max: 1024,
        types: ["application/octet-stream", "text/plain"],
      }),
    }),
    output: z.object({ name: z.string(), type: z.string(), text: z.string() }),
  },
  plain: { input: z.null(), output: z.literal("plain") },
  "file.read": {
    input: z.object({
      how: z.enum(["bytes", "buffer", "twice"]),
      file: bytes(z.custom<RpcBody>(), { max: 64, types: ["text/plain"] }),
    }),
    output: z.string(),
  },
});

/** The names the implementation ran for, in order. */
const ran: string[] = [];
const held = Promise.withResolvers<void>();

const put = operation({
  label: "file.put.here",
  input: api["file.put"].input,
  run: async (_, { input }) => {
    ran.push(input.name);
    if (input.name === "hold") await held.promise; // holds the POST open, the body unread
    return { name: input.name, type: input.file.type, text: await input.file.text() };
  },
});

const plain = operation({ label: "plain.here", input: z.null(), run: () => "plain" as const });

/** Reads the body as bytes or as a buffer, or twice: the second read throws. */
const read = operation({
  label: "file.read.here",
  input: api["file.read"].input,
  run: async (_, { input: { how, file } }) => {
    if (how === "bytes") return `bytes ${(await file.bytes()).length}`;
    if (how === "buffer") return `buffer ${(await file.arrayBuffer()).byteLength}`;
    await file.text();
    return Promise.resolve()
      .then(() => file.text())
      .then(String, (e: unknown) => String(e));
  },
});

/** Refuses a call named "no", before the implementation and before the body. */
const gate = operation({
  label: "file.gate",
  input: hook.start,
  run: (_, { input }) =>
    Object(input.input).name === "no" ? input.refuse({ why: "no" }) : undefined,
});

const link = wsServer.server({
  path: "/rpc",
  services: [api],
  maxUploads: 2,
  uploadDeadline: 300,
});

const backend = await createScope({
  capsules: [
    api({ implement: { "file.put": put, plain, "file.read": read }, onStart: [gate] }),
    link,
  ],
}).ready;

const door = backend.resolve(link);

const bun = Bun.serve({
  port: 0,
  idleTimeout: 0,
  websocket: door.websocket as never,
  fetch: async (r, b) => {
    const reply = door.upgrade(r, backend, b as never);
    if (reply !== undefined) return reply ?? undefined;
    return (await door.post(r, backend)) ?? new Response(null, { status: 404 });
  },
});

const base = `localhost:${bun.port}/rpc`;

const browser = await createScope({
  capsules: [ws.client({ url: `ws://${base}` }), api({ remote: ws.client })],
}).ready;

afterAll(async () => {
  await browser.close();
  await bun.stop(true);
  await backend.close();
});

/** A POST as a browser would send it, with each header the test names. */
const post = (address: string, headers: Record<string, string>, body?: BodyInit) =>
  fetch(`http://${base}/${address}`, {
    method: "POST",
    headers: { "x-input": '{"name":"raw"}', "content-type": "text/plain", ...headers },
    body: body ?? "hi",
    ...(body instanceof ReadableStream ? { duplex: "half" } : {}),
  } as RequestInit);

test("a key with bytes runs from the client: the value as text, the bytes as the body", async () => {
  const file = new Blob(["hello"], { type: "text/plain" });
  expect(await browser.run(api["file.put"], { input: { name: "a", file } })).toEqual({
    name: "a",
    type: "text/plain",
    text: "hello",
  });

  // A type the key does not list goes as its first type.
  const png = new Blob(["png"], { type: "image/png" });
  expect(await browser.run(api["file.put"], { input: { name: "b", file: png } })).toEqual({
    name: "b",
    type: "application/octet-stream",
    text: "png",
  });
});

test("a key with bytes at an address the server does not have is the server's missing", async () => {
  const other = rpc({
    "file.lost": {
      input: z.object({ file: bytes(z.custom<RpcBody>(), { max: 64, types: ["text/plain"] }) }),
      output: z.null(),
    },
  });
  const tab = await createScope({
    capsules: [ws.client({ url: `ws://${base}` }), other({ remote: ws.client })],
  }).ready;

  const file = new Blob(["x"], { type: "text/plain" });
  const error = await tab.run(other["file.lost"], { input: { file } }).catch((e: unknown) => e);

  expect(other.fault.is(error) && [error.fault, error.from]).toEqual(["missing", "server"]);
  await tab.close();
});

test("bytes the server answers with a status that is not 404 fail as link, sent: true", async () => {
  const wide = rpc({
    "file.put": {
      input: z.object({
        name: z.string(),
        file: bytes(z.custom<RpcBody>(), { max: 4096, types: ["text/plain"] }),
      }),
      output: z.unknown(),
    },
  });
  const tab = await createScope({
    capsules: [ws.client({ url: `ws://${base}` }), wide({ remote: ws.client })],
  }).ready;

  const file = new Blob(["x".repeat(2048)], { type: "text/plain" });
  const error = await tab
    .run(wide["file.put"], { input: { name: "big", file } })
    .catch((e: unknown) => e);

  expect(wide.fault.is(error) && [error.fault, error.from, error.sent]).toEqual([
    "link",
    "local",
    true,
  ]);
  await tab.close();
});

test("bytes to a server that is down fail as link, not as a bug", async () => {
  const dead = Bun.serve({ port: 0, fetch: () => new Response() });
  const url = `ws://localhost:${dead.port}/rpc`;
  await dead.stop(true);
  const tab = await createScope({
    capsules: [ws.client({ url }), api({ remote: ws.client })],
  }).ready;

  const file = new Blob(["x"], { type: "text/plain" });
  const error = await tab
    .run(api["file.put"], { input: { name: "down", file } })
    .catch((e: unknown) => e);

  expect(api.fault.is(error) && [error.fault, error.from]).toEqual(["link", "local"]);
  await tab.close();
});

test("the memory transport carries the bytes as they are", async () => {
  const server = await createScope({
    capsules: [
      api({ implement: { "file.put": put, plain, "file.read": read } }),
      memory.server({ services: [api] }),
    ],
  }).ready;
  const tab = await createScope({
    capsules: [memory.client({ peer: server }), api({ remote: memory.client })],
  }).ready;

  const file = new Blob(["in memory"], { type: "text/plain" });
  expect(await tab.run(api["file.put"], { input: { name: "m", file } })).toMatchObject({
    text: "in memory",
  });
  await tab.close();
  await server.close();
});

test("the guards answer before the body is read", async () => {
  ran.length = 0;
  const statuses = {
    plainKey: (await post("plain", {})).status,
    foreign: (await post("file.put", { origin: "https://evil.example" })).status,
    bigInput: (await post("file.put", { "x-input": "x".repeat(2049) })).status,
    bigMeta: (await post("file.put", { "x-meta": "x".repeat(2049) })).status,
    badMeta: (await post("file.put", { "x-meta": '{"n":1}' })).status,
    type: (await post("file.put", { "content-type": "text/html" })).status,
    tooLong: (await post("file.put", {}, "x".repeat(1025))).status,
  };
  const bare = await fetch(`http://${base}/file.put`, {
    method: "POST",
    headers: { "content-type": "text/plain" },
    body: "hi",
  });

  expect({ ...statuses, noInput: bare.status }).toEqual({
    plainKey: 404,
    foreign: 403,
    noInput: 400,
    bigInput: 431,
    bigMeta: 431,
    badMeta: 400,
    type: 415,
    tooLong: 413,
  });
  expect(ran).toEqual([]); // no guard let the implementation run
});

test("a 413 by Content-Length closes the connection: the client is still sending", async () => {
  const answer = await post("file.put", {}, new Uint8Array(1 << 20));

  expect([answer.status, answer.headers.get("connection")]).toEqual([413, "close"]);
});

test("a body with no Content-Length is counted: past the max it is 413", async () => {
  const chunks = [new Uint8Array(600), new Uint8Array(600)];
  const stream = new ReadableStream<Uint8Array>({
    pull(out) {
      const next = chunks.shift();
      if (next) out.enqueue(next);
      else out.close();
    },
  });
  const answer = await post("file.put", { "content-type": "application/octet-stream" }, stream);
  expect([answer.status, answer.headers.get("connection")]).toEqual([413, "close"]);
});

test("an onStart refusal answers refused, and the implementation never runs", async () => {
  ran.length = 0;
  const answer = await post("file.put", { "x-input": '{"name":"no"}' });
  expect(answer.status).toBe(200);
  expect(await answer.json()).toEqual({ ok: false, kind: "refused", payload: { why: "no" } });
  expect(ran).toEqual([]);
});

test("a bytes POST that leaves its body unread closes the connection", async () => {
  const answer = await post("file.put", { "x-input": '{"name":"no"}' });

  expect([answer.status, answer.headers.get("connection")]).toEqual([200, "close"]);
});

test("a bytes POST whose body is read to its end keeps the connection open", async () => {
  const answer = await post("file.put", {});

  expect([answer.status, answer.headers.get("connection")]).toEqual([200, null]);
});

/** Waits until `ok` holds: `bun test` has no `expect.poll`. */
const until = async (ok: () => boolean) => {
  for (let tries = 0; !ok(); tries++) {
    if (tries > 300) throw new Error("timed out");
    await new Promise((done) => setTimeout(done, 10));
  }
};

test("past maxUploads at once, the next POST is 503 with Retry-After", async () => {
  const hold = { "x-input": '{"name":"hold"}' };
  const first = [post("file.put", hold), post("file.put", hold)];
  await until(() => ran.filter((name) => name === "hold").length === 2);
  const third = await post("file.put", {});
  held.resolve();
  const firsts = await Promise.all(first);

  expect([third.status, third.headers.get("retry-after"), third.headers.get("connection")]).toEqual(
    [503, "1", "close"],
  );
  expect(firsts.map((each) => each.status)).toEqual([200, 200]);
});

test("a body that stalls is cut at the deadline: the call fails, the POST ends", async () => {
  const stream = new ReadableStream<Uint8Array>({
    start(out) {
      out.enqueue(new TextEncoder().encode("half"));
    },
  });
  const started = Date.now();
  const answer = await post("file.put", { "content-type": "application/octet-stream" }, stream);

  expect(answer.status).toBe(200);
  expect(await answer.json()).toEqual({ ok: false, kind: "failed", payload: {} });
  expect(Date.now() - started).toBeLessThan(2000);
});

test("a bytes key sent as socket text has no bytes: it is invalid", async () => {
  const socket = new WebSocket(`ws://${base}`);
  const reply = await new Promise<string>((done) => {
    socket.onopen = () =>
      socket.send(JSON.stringify([{ i: 1, a: "file.put", t: '{"name":"s"}', m: {} }]));
    socket.onmessage = (e) => done(String(e.data));
  });
  socket.close();
  expect(JSON.parse(JSON.parse(reply)[0].t)).toEqual({ ok: false, kind: "invalid", payload: {} });
});

test("the host's body cap is the largest bytes key", () => {
  expect(door.maxBody).toBe(1024);
});

test("beside an HTTP server the socket takes its own path and its bytes keys, and no more", async () => {
  const web = httpServer.server({ path: "/rpc", services: [api] });
  const beside = wsServer.server({ server: web });
  const implement = { "file.put": put, plain, "file.read": read };
  const scope = await createScope({ capsules: [api({ implement }), web, beside] }).ready;
  const { takes } = scope.resolve(beside);

  const paths = ["/rpc", "/rpc/file.put", "/rpc/plain", "/other/file.put", "/other"];
  expect(paths.map((path) => takes(path))).toEqual([true, true, false, false, false]);
  expect(paths.map((path) => door.takes(path))).toEqual([true, true, true, false, false]);
  await scope.close();
});

test("a bytes field is one per key, on a reply key, with a max and a type", () => {
  expect(() => bytes(z.custom<RpcBody>(), { max: 0 })).toThrow();
  expect(() => bytes(z.custom<RpcBody>(), { max: 10, types: [] })).toThrow();
  expect(() =>
    rpc({
      two: {
        input: z.object({
          a: bytes(z.custom<RpcBody>(), { max: 1 }),
          b: bytes(z.custom<RpcBody>(), { max: 1 }),
        }),
        output: z.null(),
      },
    }),
  ).toThrow("one field at most");
});

test("a POST answers its reply as JSON, never cached; each limit is let in at its edge", async () => {
  const name = "x".repeat(2048 - '{"name":""}'.length);
  const answer = await post(
    "file.put",
    {
      "content-type": "Text/Plain; charset=utf-8",
      "x-input": JSON.stringify({ name }),
      "x-meta": JSON.stringify({ k: "x".repeat(2048 - '{"k":""}'.length) }),
      origin: `http://${base.split("/")[0]}`,
    },
    "y".repeat(1024),
  );

  expect([
    answer.status,
    answer.headers.get("content-type"),
    answer.headers.get("cache-control"),
  ]).toEqual([200, "application/json", "no-store"]);
  expect(await answer.json()).toEqual({
    ok: true,
    value: { name, type: "text/plain", text: "y".repeat(1024) },
  });
});

test("the body reads as bytes or a buffer, and only once", async () => {
  const as = (how: string) =>
    post("file.read", { "x-input": JSON.stringify({ how }) }, "abc").then((r) => r.json());

  expect(await as("bytes")).toEqual({ ok: true, value: "bytes 3" });
  expect(await as("buffer")).toEqual({ ok: true, value: "buffer 3" });
  expect(await as("twice")).toEqual({
    ok: true,
    value: "TypeError: The body was read already.",
  });
});

test("an address the server does not have answers 404; a POST off the path is not its", async () => {
  expect((await post("nope", {})).status).toBe(404);
  expect(
    await door.post(new Request(`http://${base}x/file.put`, { method: "POST" }), backend),
  ).toBeUndefined();
});

test("a bytes POST the server refuses fails the call as link", async () => {
  const foreign = await createScope({
    capsules: [
      ws.client({ url: `ws://${base}`, headers: { origin: "https://evil.example" } }),
      api({ remote: ws.client }),
    ],
  }).ready;
  const file = new Blob(["hello"], { type: "text/plain" });
  const error = await Promise.resolve(
    foreign.run(api["file.put"], { input: { name: "x", file } }),
  ).then(
    () => null,
    (e: unknown) => e,
  );
  await foreign.close();

  expect(api.fault.is(error) && error.fault).toBe("link");
});
