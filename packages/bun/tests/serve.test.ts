import { once } from "node:events";
import { createServer, request } from "node:http";
import { connect } from "node:net";

import { bytes, capsule, channel, createScope, operation, rpc } from "@tinkered/core";
import type { RpcBody } from "@tinkered/core";
import { afterEach, expect, test } from "vitest";
import { z } from "zod";

import { ws as wsClient } from "@/client";
import { serve, ws } from "@/index";

import { handler } from "./fixtures/handler";

// The listener is a capsule: one createScope serves the handlers; closing it closes the port.

const closers: Array<() => unknown> = [];

afterEach(async () => {
  for (const c of closers.splice(0).reverse()) await c();
});

const api = rpc({ greet: { input: z.object({ name: z.string() }), output: z.string() } });

const greetHere = operation({
  label: "greet.here",
  input: api.greet.input,
  run: async (_, { input }) => `Hello, ${input.name}.`,
});

const text = (url: URL, path: string) => fetch(new URL(path, url)).then((r) => r.text());

/** Reads the whole body and answers its length. */
const size = (r: Request) => r.arrayBuffer().then((b) => new Response(String(b.byteLength)));

/** POSTs a body: the reply's text when it is ok, else its status. */
const post = (at: URL, path: string, body: BodyInit, headers?: Record<string, string>) =>
  fetch(new URL(path, at), { method: "POST", body, headers, duplex: "half" } as RequestInit).then(
    (r) => (r.ok ? r.text() : String(r.status)),
  );

/** A body of `length` zero bytes in 64 KiB chunks: Bun sends it chunked, with no Content-Length. */
const chunked = (length: number) => {
  let left = length;
  return new ReadableStream<Uint8Array>({
    pull(out) {
      if (left <= 0) return out.close();
      out.enqueue(new Uint8Array(Math.min(65_536, left)));
      left -= 65_536;
    },
  });
};

const files = rpc({
  "file.size": {
    input: z.object({
      file: bytes(z.custom<RpcBody>(), { max: 16 << 20, types: ["application/octet-stream"] }),
    }),
    output: z.number(),
  },
});

const fileSize = operation({
  label: "file.size.here",
  input: files["file.size"].input,
  run: async (_, { input }) => (await input.file.bytes()).length,
});

/** A 1 KiB bytes key beside the 16 MiB one: `ws.server`'s own 413 answers before serve's cap. */
const notes = rpc({
  "note.size": {
    input: z.object({
      file: bytes(z.custom<RpcBody>(), { max: 1024, types: ["application/octet-stream"] }),
    }),
    output: z.number(),
  },
});

const noteSize = operation({
  label: "note.size.here",
  input: notes["note.size"].input,
  run: async (_, { input }) => (await input.file.bytes()).length,
});

/** Answers at once and never reads the body; its 16 MiB cap keeps serve's own 413 out. */
const early = capsule({
  label: "early",
  hooks: {
    async start({ next }) {
      await next();
      return { fetch: () => new Response("early"), maxBody: 16 << 20 };
    },
  },
});

/** An 8 MiB body: the client is still sending it when the server answers. */
const big = () => new Uint8Array(8 << 20);

/** A server whose socket handler has a 16 MiB bytes key, beside a handler with no maxBody. */
const besideBigKey = async () => {
  const socket = ws.server({ path: "/rpc", services: [files] });
  const plain = handler({ answer: size });
  const app = await createScope({
    capsules: [
      serve({ port: 0, websocket: socket, handlers: [plain] }),
      files({ implement: { "file.size": fileSize } }),
      socket,
      plain,
    ],
  }).ready;
  closers.push(() => app.close());
  return app.resolve(serve.url).get()!;
};

test("a route handler and the socket handler answer on one port", async () => {
  const socket = ws.server({ path: "/rpc", services: [api] });
  const health = handler({
    answer: (r) => (new URL(r.url).pathname === "/api/health" ? new Response("ok") : undefined),
  });
  const app = await createScope({
    capsules: [
      serve({ port: 0, websocket: socket, handlers: [health] }),
      api({ implement: { greet: greetHere } }),
      socket,
      health,
    ],
  }).ready;
  closers.push(() => app.close());
  const at = app.resolve(serve.url).get()!;
  const tab = await createScope({
    capsules: [wsClient.client({ url: `ws://${at.host}/rpc` }), api({ remote: wsClient.client })],
  }).ready;
  closers.push(() => tab.close());

  expect(await text(at, "/api/health")).toBe("ok");
  expect(await tab.run(api.greet, { input: { name: "Ada" } })).toBe("Hello, Ada.");
});

test("handlers are asked in order; one that answers undefined passes the request on", async () => {
  const first = handler({
    answer: (r) => (r.url.endsWith("/api/a") ? new Response("a") : undefined),
  });
  // A second handler capsule: one scope holds one binding of a capsule today.
  const second = capsule({
    label: "second",
    hooks: {
      async start({ next }) {
        await next();
        return { fetch: () => new Response("b") };
      },
    },
  });
  const app = await createScope({
    capsules: [serve({ port: 0, handlers: [first, second] }), first, second],
  }).ready;
  closers.push(() => app.close());
  const at = app.resolve(serve.url).get()!;

  expect([await text(at, "/api/a"), await text(at, "/api/x")]).toEqual(["a", "b"]);
});

test("no handler answers: 404; a path no handler takes gets the page", async () => {
  const none = handler({ answer: () => undefined });
  const pages = { "/*": new Response("page") };
  const app = await createScope({
    capsules: [serve({ port: 0, pages, handlers: [none] }), none],
  }).ready;
  closers.push(() => app.close());
  const at = app.resolve(serve.url).get()!;

  expect((await fetch(new URL("/api/x", at))).status).toBe(404);
  expect(await text(at, "/a/b")).toBe("page");
});

test("with no pages, a path outside the handlers' paths is a 404", async () => {
  const none = handler({ answer: () => new Response("handler") });
  const app = await createScope({ capsules: [serve({ port: 0, handlers: [none] }), none] }).ready;
  closers.push(() => app.close());
  const at = app.resolve(serve.url).get()!;

  const reply = await fetch(new URL("/a/b", at));

  expect(reply.status).toBe(404);
});

test("close stops the port, then the handlers close", async () => {
  const seen: string[] = [];
  const cmd = handler({ answer: () => new Response("cmd"), closing: () => seen.push("handler") });
  const app = await createScope({
    capsules: [serve({ port: 0, handlers: [cmd] }), cmd],
  }).ready;
  const at = app.resolve(serve.url).get()!;

  // A handler with no `close` of its own: the drain skips it.
  expect(await app.close({ graceful: true })).toEqual({ status: "success" });
  const after = await fetch(new URL("/api/x", at)).then(
    () => "answered",
    () => "refused",
  );

  expect([after, seen]).toEqual(["refused", ["handler"]]);
});

/** A server whose `wait` call ends when the test says, beside a watch that ticks until it stops. */
const swapApi = rpc({
  greet: { input: z.object({ name: z.string() }), output: z.string() },
  wait: { input: z.null(), output: z.string() },
  ticks: { mode: "stream", input: z.null(), output: z.number() },
});

/** A tab's socket closes with this code: the server going away (RFC 6455 7.4.1). */
const goingAway = 1001;

test("close with a tab open: the call in flight gets its answer, a later call is refused, and the socket closes with 1001 (#64)", async () => {
  const done = Promise.withResolvers<string>();
  const started = Promise.withResolvers<void>();
  const socket = ws.server({ path: "/rpc", services: [swapApi] });
  const wait = operation({
    label: "wait.here",
    input: z.null(),
    run: () => {
      started.resolve();
      return done.promise;
    },
  });
  const ticks = operation({
    label: "ticks.here",
    input: z.null(),
    depends: { out: channel.required },
    run: async ({ out }) => {
      for (let n = 0; !out.closed.aborted; n++) {
        out.send(n);
        await new Promise((r) => setTimeout(r, 5));
      }
    },
  });
  const app = await createScope({
    capsules: [
      serve({ port: 0, websocket: socket, handlers: [] }),
      swapApi({ implement: { greet: greetHere, wait, ticks } }),
      socket,
    ],
  }).ready;
  const at = app.resolve(serve.url).get()!;
  const codes: number[] = [];
  const Real = globalThis.WebSocket;
  globalThis.WebSocket = class extends Real {
    constructor(url: string, options?: unknown) {
      super(url, options as never);
      this.addEventListener("close", (event) => codes.push(event.code));
    }
  } as typeof WebSocket;
  closers.push(() => (globalThis.WebSocket = Real));
  const tab = await createScope({
    capsules: [
      wsClient.client({ url: `ws://${at.host}/rpc` }),
      swapApi({ remote: wsClient.client }),
    ],
  }).ready;
  closers.push(() => tab.close());

  const pushes = await tab.run(swapApi.ticks, { input: null });
  const watched = (async () => {
    for await (const n of pushes) void n;
  })().then(
    () => "a clean end",
    (e: { fault?: string; sent?: boolean }) => ({ fault: e.fault, sent: e.sent }),
  );
  const inFlight = tab.run(swapApi.wait, { input: null });
  await started.promise;

  // As `run` closes a server root at SIGTERM (ADR 0085): gracefully.
  const closed = app.close({ graceful: true });
  await new Promise((r) => setTimeout(r, 30));
  const later = await tab.run(swapApi.greet, { input: { name: "Ada" } }).then(
    () => "answered",
    (e: { fault?: string; sent?: boolean }) => ({ fault: e.fault, sent: e.sent }),
  );
  done.resolve("kept");

  // Refused while the call in flight still runs: nothing ran, so the tab may send it again.
  expect(later).toEqual({ fault: "link", sent: false });
  expect(await inFlight).toBe("kept");
  expect(await closed).toEqual({ status: "success" });
  expect(await watched).toEqual({ fault: "link", sent: true });
  expect(codes).toEqual([goingAway]);
});

test("it prints where it listens on the stdout it is given", async () => {
  const lines: string[] = [];
  const cmd = handler({ answer: () => undefined });
  const app = await createScope({
    capsules: [serve({ port: 0, handlers: [cmd], stdout: { write: (l) => lines.push(l) } }), cmd],
  }).ready;
  closers.push(() => app.close());

  expect(lines).toEqual([`tinker: listening on ${app.resolve(serve.url).get()}\n`]);
});

test("a scope stopped during start never listens (ADR 0134)", async () => {
  const stop = new AbortController();
  const lines: string[] = [];
  const slow = capsule({
    label: "slow",
    hooks: {
      async start({ next }) {
        stop.abort(new Error("stop"));
        await next();
        return { fetch: () => new Response("slow") };
      },
    },
  });
  const app = createScope({
    signal: stop.signal,
    capsules: [serve({ port: 0, handlers: [slow], stdout: { write: (l) => lines.push(l) } }), slow],
  });

  await expect(app.ready).rejects.toBe(stop.signal.reason);
  const closed = await app.closed;
  expect(closed.status).toBe("cancelled");
  // Its close skips the drain: there is no server to stop, so no teardown error.
  expect(closed.status === "cancelled" && closed.teardownErrors).toBeUndefined();
  expect(lines).toEqual([]);
});

test("serve declares its keys, its defaults, and the units it loads", async () => {
  const { port, pages, websocket, handlers, paths, development, stdout } = serve.config;
  const app = await createScope({ capsules: [serve({ port: 0 })] }).ready;
  closers.push(() => app.close());

  expect({
    labels: [port.target, pages, websocket, handlers, paths, development, stdout].map(
      (unit) => unit.label,
    ),
    record: app.capsules[0],
  }).toMatchObject({
    labels: [
      "serve.port",
      "serve.pages",
      "serve.websocket",
      "serve.handlers",
      "serve.paths",
      "serve.development",
      "serve.stdout",
    ],
    record: {
      label: "serve",
      config: {
        port: 0,
        pages: {},
        websocket: null,
        handlers: [],
        paths: [],
        development: false,
        stdout: null,
      },
      exports: ["url"],
      loaded: [
        { unit: "serve:session", role: "handler", explain: "The handlers answer in this session" },
        { unit: "serve.live", role: "state", explain: "The listening server" },
        { unit: "serve.url", role: "state", explain: "The listening server" },
      ],
    },
  });
});

test("a socket handler must go in `websocket`, not `handlers`: Bun takes one per server", async () => {
  const socket = ws.server({ path: "/rpc", services: [api] });
  const plain = handler({ answer: () => undefined });
  const app = createScope({
    capsules: [
      serve({ port: 0, handlers: [plain, socket] }),
      api({ implement: { greet: greetHere } }),
      socket,
      plain,
    ],
  });

  await expect(app.ready).rejects.toMatchObject({
    kind: "MissingConfig",
    payload: { label: "serve", key: "websocket" },
  });
});

test("a handler takes a body up to its own maxBody, and gets 413 past it", async () => {
  const wide = capsule({
    label: "wide",
    hooks: {
      async start({ next }) {
        await next();
        return { fetch: size, maxBody: 4 << 20 };
      },
    },
  });
  /** Never asked: its 8 MiB only lifts Bun's server-wide limit past the 5 MiB sent. */
  const wider = capsule({
    label: "wider",
    hooks: {
      async start({ next }) {
        await next();
        return { fetch: () => undefined, maxBody: 8 << 20 };
      },
    },
  });
  const app = await createScope({
    capsules: [serve({ port: 0, handlers: [wide, wider] }), wide, wider],
  }).ready;
  closers.push(() => app.close());
  const at = app.resolve(serve.url).get()!;

  expect([
    await post(at, "/api/wide", new Uint8Array(3 << 20)),
    await post(at, "/api/wide", new Uint8Array(5 << 20)),
  ]).toEqual([String(3 << 20), "413"]);
});

test("a body too large to skip the count, that no handler takes, is a 404", async () => {
  const passes = handler({ answer: () => undefined });
  const app = await createScope({
    capsules: [serve({ port: 0, handlers: [passes] }), passes],
  }).ready;
  closers.push(() => app.close());

  expect(await post(app.resolve(serve.url).get()!, "/api/x", new Uint8Array(70_000))).toBe("404");
});

test("a handler with no maxBody takes 1 MiB; past it, 413, even beside a 16 MiB bytes key", async () => {
  const at = await besideBigKey();

  expect([
    await post(at, "/api/plain", new Uint8Array(1 << 20)),
    await post(at, "/api/plain", new Uint8Array(2 << 20)),
  ]).toEqual([String(1 << 20), "413"]);
});

test("a chunked body with no Content-Length gets 413 once its count passes the cap; the rest is read, so the connection stays open", async () => {
  const at = await besideBigKey();

  const reply = await fetch(new URL("/api/plain", at), {
    method: "POST",
    body: chunked(2 << 20),
    duplex: "half",
  } as RequestInit);

  expect([reply.status, reply.headers.get("connection")]).toEqual([413, null]);
});

test("the bytes key still takes a body past 1 MiB, up to its own max", async () => {
  const at = await besideBigKey();
  const headers = { "x-input": "{}", "content-type": "application/octet-stream" };

  expect(await post(at, "/rpc/file.size", new Uint8Array(2 << 20), headers)).toBe(
    `{"ok":true,"value":${2 << 20}}`,
  );
});

test("a handler's request.signal still aborts when the client leaves mid-body", async () => {
  const asked = Promise.withResolvers<void>();
  const left = Promise.withResolvers<string>();
  const waits = handler({
    answer: (r) => {
      r.signal.addEventListener("abort", () => left.resolve("aborted"));
      asked.resolve();
      return r.arrayBuffer().then(() => new Response("read"));
    },
  });
  const app = await createScope({ capsules: [serve({ port: 0, handlers: [waits] }), waits] }).ready;
  closers.push(() => app.close());
  const at = app.resolve(serve.url).get()!;
  const client = new AbortController();
  const open = new ReadableStream<Uint8Array>({
    start: (out) => out.enqueue(new Uint8Array(1024)),
  });

  const sent = fetch(new URL("/api/up", at), {
    method: "POST",
    body: open,
    duplex: "half",
    signal: client.signal,
  } as RequestInit).catch((e: unknown) => e);
  await asked.promise;
  client.abort();
  await sent;

  expect(await left.promise).toBe("aborted");
});

test("a handler with a body still gets the client's address from server.requestIP", async () => {
  const ip = handler({
    answer: (r, _s, server) => new Response(String(server.requestIP(r)?.address)),
  });
  const app = await createScope({ capsules: [serve({ port: 0, handlers: [ip] }), ip] }).ready;
  closers.push(() => app.close());
  const at = app.resolve(serve.url).get()!;

  const [plain, withBody] = [await text(at, "/api/ip"), await post(at, "/api/ip", "hi")];

  expect(plain).not.toBe("undefined");
  expect(withBody).toBe(plain);
});

test("a handler with a body still reads the server's own fields, such as its port", async () => {
  const where = handler({ answer: (_r, _s, server) => new Response(String(server.port)) });
  const app = await createScope({ capsules: [serve({ port: 0, handlers: [where] }), where] }).ready;
  closers.push(() => app.close());
  const at = app.resolve(serve.url).get()!;

  const withBody = await post(at, "/api/where", "hi");

  expect(withBody).toBe(at.port);
});

test("`development` turns on Bun's development mode", async () => {
  const mode = handler({ answer: (_r, _s, server) => new Response(String(server.development)) });
  const dev = await createScope({
    capsules: [serve({ port: 0, handlers: [mode], development: true }), mode],
  }).ready;
  closers.push(() => dev.close());
  const prod = await createScope({ capsules: [serve({ port: 0, handlers: [mode] }), mode] }).ready;
  closers.push(() => prod.close());

  expect([
    await text(dev.resolve(serve.url).get()!, "/api/x"),
    await text(prod.resolve(serve.url).get()!, "/api/x"),
  ]).toEqual(["true", "false"]);
});

test("a bytes key's 413 before the body is read closes the connection", async () => {
  const socket = ws.server({ path: "/rpc", services: [files, notes] });
  const app = await createScope({
    capsules: [
      serve({ port: 0, websocket: socket }),
      files({ implement: { "file.size": fileSize } }),
      notes({ implement: { "note.size": noteSize } }),
      socket,
    ],
  }).ready;
  const at = app.resolve(serve.url).get()!;
  const headers = { "x-input": "{}", "content-type": "application/octet-stream" };

  const reply = await fetch(new URL("/rpc/note.size", at), {
    method: "POST",
    body: big(),
    headers,
  });
  await app.close();

  expect([reply.status, reply.headers.get("connection")]).toEqual([413, "close"]);
});

test("a handler that answers without reading its body: serve reads the rest first, so the connection stays open", async () => {
  const app = await createScope({ capsules: [serve({ port: 0, handlers: [early] }), early] }).ready;
  const at = app.resolve(serve.url).get()!;

  const reply = await fetch(new URL("/api/early", at), { method: "POST", body: big() });
  await app.close();

  expect([reply.status, reply.headers.get("connection")]).toEqual([200, null]);
});

/** Answers its own 413 after an await, by the Content-Length alone, as the MCP SDK does (#92). */
const later = capsule({
  label: "later",
  hooks: {
    async start({ next }) {
      await next();
      const after = async (request: Request) => {
        await new Promise((done) => setTimeout(done, 5));
        const over = Number(request.headers.get("content-length")) > 1024;
        return new Response(over ? null : "later", { status: over ? 413 : 200 });
      };
      return { fetch: after, maxBody: 1024 };
    },
  },
});

test("a handler that answers after an await without reading its body gets its reply out (#92)", async () => {
  const app = await createScope({ capsules: [serve({ port: 0, handlers: [later] }), later] }).ready;
  closers.push(() => app.close());
  const at = app.resolve(serve.url).get()!;
  const send = (size: number) =>
    fetch(new URL("/api/later", at), {
      method: "POST",
      body: new Uint8Array(size),
      signal: AbortSignal.timeout(3_000),
    }).then((reply) => reply.status);

  expect([await send(512), await send(1025), await send(4 << 20)]).toEqual([200, 413, 413]);
});

test("a handler whose maxBody is 0 can pass a small body on; when it reads one, it is a 413", async () => {
  const reads = handler({ answer: size });
  const none = capsule({
    label: "none",
    hooks: {
      async start({ next }) {
        await next();
        const answer = (r: Request) => (r.url.endsWith("/read") ? size(r) : undefined);
        return { fetch: answer, maxBody: 0 };
      },
    },
  });
  const app = await createScope({
    capsules: [serve({ port: 0, handlers: [none, reads] }), none, reads],
  }).ready;
  closers.push(() => app.close());
  const at = app.resolve(serve.url).get()!;

  expect([await post(at, "/api/pass", "body"), await post(at, "/api/read", "body")]).toEqual([
    "4",
    "413",
  ]);
});

test("a small body still on its way when the reply goes out: the connection takes the next request", async () => {
  const app = await createScope({ capsules: [serve({ port: 0, handlers: [early] }), early] }).ready;
  closers.push(() => app.close());
  const socket = connect(Number(app.resolve(serve.url).get()!.port), "127.0.0.1");
  closers.push(() => socket.destroy());
  const head = "POST /api/early HTTP/1.1\r\nhost: app\r\ncontent-length: 8\r\n\r\n";
  const reply = () => once(socket, "data").then(([chunk]) => String(chunk).split("\r\n")[0]);

  socket.write(`${head}half`);
  const first = await reply();
  socket.write(`rest${head}complete`);
  const second = await reply();

  expect([first, second]).toEqual(["HTTP/1.1 200 OK", "HTTP/1.1 200 OK"]);
});

test("a handler that reads its body to the end keeps the connection open", async () => {
  const whole = handler({ answer: size });
  const app = await createScope({ capsules: [serve({ port: 0, handlers: [whole] }), whole] }).ready;
  closers.push(() => app.close());
  const at = app.resolve(serve.url).get()!;

  const reply = await fetch(new URL("/api/whole", at), {
    method: "POST",
    body: new Uint8Array(64 << 10),
  });

  expect([await reply.text(), reply.headers.get("connection")]).toEqual([String(64 << 10), null]);
});

/** A reverse proxy (as Traefik): it streams each body on, and answers 502 when the app's socket fails. */
const proxyTo = async (at: URL) => {
  const proxy = createServer((req, res) => {
    const out = request(
      new URL(req.url ?? "/", at),
      { method: req.method, headers: req.headers },
      (r) => r.pipe(res.writeHead(r.statusCode ?? 502, r.headers)),
    );
    out.on("error", () => res.writeHead(502).end());
    req.pipe(out);
  });
  await new Promise<void>((done) => proxy.listen(0, "127.0.0.1", done));
  closers.push(() => proxy.close());
  return new URL(`http://127.0.0.1:${Object(proxy.address()).port}`);
};

test("a 413 behind a proxy reaches the client as 413, not 502 (#61)", async () => {
  const echo = handler({ answer: size });
  const app = await createScope({ capsules: [serve({ port: 0, handlers: [echo] }), echo] }).ready;
  closers.push(() => app.close());
  const front = await proxyTo(app.resolve(serve.url).get()!);

  const replies = [];
  for (let i = 0; i < 16; i += 1) {
    replies.push(await post(front, "/api/echo", new Uint8Array(30e6)));
  }

  expect(replies).toEqual(Array(16).fill("413"));
});

test("`hostname` is the address it listens on, and its url names it (#63)", async () => {
  const health = handler({ answer: () => new Response("ok") });
  const app = await createScope({
    capsules: [serve({ port: 0, hostname: "127.0.0.1", handlers: [health] }), health],
  }).ready;
  closers.push(() => app.close());

  const at = app.resolve(serve.url).get()!;

  expect([at.hostname, await text(at, "/api/health")]).toEqual(["127.0.0.1", "ok"]);
});
