import { channel, createScope, operation, rpc, transport, withTrace } from "@tinkered/core";
import { afterEach, expect, test } from "vitest";
import { z } from "zod";

import { http } from "@/client";
import { http as httpServer, serve, ws as wsServer } from "@/index";

// The HTTP wire, byte by byte (ADR 0215). The client half talks to a plain Bun server that
// answers what a test writes: a status, a cut stream, SSE split at any byte. The server half
// is read with plain fetch: its statuses, headers and SSE text.

const api = rpc({
  greet: { input: z.object({ name: z.string() }), output: z.object({ text: z.string() }) },
  words: { mode: "stream", input: z.null(), output: z.string() },
  count: { mode: "stream", input: z.null(), output: z.number() },
  who: { input: z.null(), output: z.string() },
});

const greetHere = operation({
  label: "greet.here",
  input: api.greet.input,
  run: (_, { input }) => ({ text: `Hello, ${input.name}.` }),
});

const countHere = operation({
  label: "count.here",
  input: z.null(),
  depends: { out: channel.required },
  run: async ({ out }) => {
    for (let n = 0; !out.closed.aborted; n++) {
      out.send(n);
      await tick(5);
    }
  },
});

/** Reads the request's own header: the request rides on the session. */
const whoHere = operation({
  label: "who.here",
  input: z.null(),
  depends: { req: transport.request.required },
  run: ({ req }) => String(req.headers.get("x-who")),
});

const wordsHere = operation({
  label: "words.here",
  input: z.null(),
  depends: { out: channel.required },
  run: ({ out }) => out.send("a"),
});

const implement = api({
  implement: { greet: greetHere, words: wordsHere, count: countHere, who: whoHere },
});

/** A codec that gives each reply's text as it came: the value is the joined `data:` lines. */
const raw: transport.Codec = {
  serialize: (value) => JSON.stringify(value ?? null),
  deserialize: (text) => ({ ok: true, value: text }),
};

/** A codec that writes a reply over many lines, as a pretty JSON. */
const pretty: transport.Codec = {
  serialize: (value) => JSON.stringify(value ?? null, null, 1),
  deserialize: (text) => JSON.parse(text),
};

const closers: Array<() => unknown> = [];

afterEach(async () => {
  for (const c of closers.splice(0).reverse()) await c();
});

const tick = (ms = 30) => new Promise((r) => setTimeout(r, ms));

type Seen = { method: string; path: string; headers: Record<string, string>; body: string };

/** A plain Bun server: each request goes to `answer`, and is kept in `seen`. `stop` cuts it. */
function fake(answer: (req: Request) => Response | Promise<Response>) {
  const seen: Seen[] = [];
  const bun = Bun.serve({
    port: 0,
    idleTimeout: 0,
    fetch: async (req) => {
      const body = await req.text();
      const headers = Object.fromEntries(req.headers);
      seen.push({ method: req.method, path: new URL(req.url).pathname, headers, body });
      return answer(req);
    },
  });
  closers.push(() => bun.stop(true));
  return { url: `http://localhost:${bun.port}/rpc`, seen, stop: () => bun.stop(true) };
}

/** An SSE body sent in parts, with a pause between each: the reader sees each part apart. */
const parts = (...chunks: Uint8Array[]) =>
  new ReadableStream<Uint8Array>({
    async start(out) {
      for (const chunk of chunks) {
        out.enqueue(chunk);
        await tick(15);
      }
      out.close();
    },
  });

const text = (s: string) => new TextEncoder().encode(s);

const sse = (body: BodyInit) =>
  new Response(body, { headers: { "content-type": "text/event-stream" } });

async function tabOf(url: string, extra: Record<string, unknown> = {}) {
  const names: string[] = [];
  const client = await createScope({
    observe: withTrace({ export: (s) => void names.push(s.name) }),
    capsules: [http.client({ url, ...extra }), api({ remote: http.client })],
  }).ready;
  closers.push(() => client.close());
  return { client, names };
}

/** Each value a stream gives, and the fault it ends with, if any. */
async function drain(client: Awaited<ReturnType<typeof tabOf>>["client"]) {
  const got: unknown[] = [];
  try {
    for await (const v of await client.run(api.words, { input: null })) got.push(v);
    return { got };
  } catch (error) {
    return { got, fault: api.fault.is(error) ? { fault: error.fault, sent: error.sent } : error };
  }
}

const failOf = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: unknown) => (api.fault.is(e) ? { fault: e.fault, sent: e.sent } : e),
  );

// ---- the client

test("a call is one JSON POST to <url>/<address>, with the call's traceparent in x-meta", async () => {
  const server = fake(() => Response.json({ ok: true, value: { text: "hi" } }));
  const { client, names } = await tabOf(server.url, { headers: { "x-who": "ann" } });

  expect(await client.run(api.greet, { input: { name: "a" } })).toEqual({ text: "hi" });
  const [asked] = server.seen;
  expect(asked).toMatchObject({
    method: "POST",
    path: "/rpc/greet",
    body: '{"name":"a"}',
    headers: { "content-type": "application/json", "x-who": "ann" },
  });
  expect(asked?.headers.accept).not.toBe("text/event-stream");
  expect(String(JSON.parse(String(asked?.headers["x-meta"])).traceparent)).toMatch(
    /^00-[0-9a-f]{32}-[0-9a-f]{16}-01$/,
  );
  expect(names).toContain("http.send");
});

test("a status other than 404 is a link fault that may have run; a 404 is missing", async () => {
  const statuses = [500, 404];
  const server = fake(() => new Response("no", { status: statuses.shift() }));
  const { client } = await tabOf(server.url);

  expect(await failOf(client.run(api.greet, { input: { name: "a" } }))).toEqual({
    fault: "link",
    sent: true,
  });
  expect(await failOf(client.run(api.greet, { input: { name: "a" } }))).toEqual({
    fault: "missing",
    sent: undefined,
  });
});

test("a server no one answers on is a link fault", async () => {
  const gone = Bun.serve({ port: 0, fetch: () => new Response(null) });
  const url = `http://localhost:${gone.port}/rpc`;
  await gone.stop(true);
  const { client } = await tabOf(url);

  expect(await failOf(client.run(api.greet, { input: { name: "a" } }))).toEqual({
    fault: "link",
    sent: true,
  });
});

test("an answer cut before its body ends is a link fault", async () => {
  const server = fake(
    () =>
      new Response(
        new ReadableStream({
          async start(out) {
            out.enqueue(text('{"ok":true,'));
            await tick(15);
            void server.stop();
          },
        }),
      ),
  );
  const { client } = await tabOf(server.url);

  expect(await failOf(client.run(api.greet, { input: { name: "a" } }))).toEqual({
    fault: "link",
    sent: true,
  });
});

test("a watch reads SSE: data lines join with a newline, a comment is skipped, `end` ends", async () => {
  const server = fake(() =>
    sse(parts(text(": ping\ndata: a\ndata: b\n\n"), text("data: c\n\ndata: \nevent: end\n\n"))),
  );
  const { client, names } = await tabOf(server.url, { codec: raw });

  expect(await drain(client)).toEqual({ got: ["a\nb", "c"] });
  expect(server.seen[0]).toMatchObject({
    path: "/rpc/words",
    headers: { accept: "text/event-stream", "content-type": "application/json" },
  });
  expect(JSON.parse(String(server.seen[0]?.headers["x-meta"]))).toHaveProperty("traceparent");
  expect(names).toContain("http.open");
});

test("a watch reads a letter split between two parts of the body", async () => {
  const bytes = text("data: é\n\nevent: end\ndata: \n\n");
  const server = fake(() => sse(parts(bytes.slice(0, 7), bytes.slice(7))));
  const { client } = await tabOf(server.url, { codec: raw });

  expect(await drain(client)).toEqual({ got: ["é"] });
});

test("a watch ends with `missing` as the missing fault, and a cut as a link fault", async () => {
  const bodies = ["data: a\n\nevent: missing\ndata: \n\n", "data: a\n\n"];
  const server = fake(() => sse(bodies.shift() ?? ""));
  const { client } = await tabOf(server.url, { codec: raw });

  expect(await drain(client)).toEqual({ got: ["a"], fault: { fault: "missing", sent: undefined } });
  expect(await drain(client)).toEqual({ got: ["a"], fault: { fault: "link", sent: true } });
});

test("a watch the server will not open: 404 is missing, any other status a link fault", async () => {
  const statuses = [404, 503];
  const server = fake(() => new Response("no", { status: statuses.shift() }));
  const { client } = await tabOf(server.url, { codec: raw });

  expect(await drain(client)).toEqual({ got: [], fault: { fault: "missing", sent: undefined } });
  expect(await drain(client)).toEqual({ got: [], fault: { fault: "link", sent: true } });
});

test("the client declares its keys, and loads its own side", async () => {
  const app = await createScope({ capsules: [http.client({ url: "http://x/rpc" })] }).ready;
  closers.push(() => app.close());
  const { url, headers, codec, meta, renew } = http.client.config;

  expect({
    labels: [url.target, headers, codec, meta.target, renew.target].map((u) => u.label),
    ops: [http.client.call, http.client.watch].map((u) => u.label),
    record: app.capsules[0],
  }).toMatchObject({
    labels: ["http.url", "http.headers", "http.codec", "http.meta", "http.renew"],
    ops: ["http.call", "http.watch"],
    record: {
      label: "http",
      config: { url: "http://x/rpc", headers: {} },
      exports: ["call", "watch"],
      loaded: [{ unit: "protocol" }, { unit: "transport.client" }],
    },
  });
});

// ---- the server

type ServerOptions = {
  socket?: boolean;
  origin?: string;
  maxBody?: number;
  codec?: transport.Codec;
};

/** One Bun server, as an app's server cmd: the HTTP rpc server, and maybe the socket on it. */
async function serverOf({ socket = true, ...config }: ServerOptions = {}) {
  const rpc = httpServer.server({ path: "/rpc", services: [api as never], ...config });
  const ws = wsServer.server({ server: rpc });
  const scope = await createScope({
    capsules: [
      serve({ port: 0, websocket: socket ? ws : null, handlers: [rpc] }),
      implement,
      rpc,
      ...(socket ? [ws] : []),
    ],
  }).ready;
  closers.push(() => scope.close());

  const { host } = scope.resolve(serve.url).get()!;
  const post = (address: string, headers: Record<string, string> = {}, body = "null") =>
    fetch(`http://${host}/rpc/${address}`, {
      method: "POST",
      headers: { "x-meta": "{}", ...headers },
      body,
    });
  return { scope, host, url: `http://${host}/rpc`, post };
}

test("an answer is JSON, never cached; a refusal closes the connection", async () => {
  const { post } = await serverOf();
  const ok = await post("greet", {}, '{"name":"a"}');
  const refused = await post("greet", { "x-meta": "[]" });

  expect({
    ok: [ok.status, ok.headers.get("content-type"), ok.headers.get("cache-control")],
    body: await ok.json(),
    refused: [refused.status, refused.headers.get("connection")],
  }).toEqual({
    ok: [200, "application/json", "no-store"],
    body: { ok: true, value: { text: "Hello, a." } },
    refused: [400, "close"],
  });
});

test("x-meta must be an object of strings, at most 2 KiB", async () => {
  const { post } = await serverOf();
  const sized = (n: number) => JSON.stringify({ a: "x".repeat(n - 8) });

  const got = await Promise.all(
    ['"text"', '{"a":1}', "not json", sized(2048), sized(2049)].map(
      async (m) => (await post("who", { "x-meta": m })).status,
    ),
  );
  expect(sized(2048)).toHaveLength(2048);
  expect(got).toEqual([400, 400, 400, 200, 431]);
});

test("a body over maxBody is refused before it is read", async () => {
  const { post } = await serverOf({ maxBody: 12 });
  const at = await post("greet", {}, '{"name":"a"}');
  const over = await post("greet", {}, '{"name":"ab"}');

  expect([at.status, over.status]).toEqual([200, 413]);
});

test("a call reads its own request, as a socket call does", async () => {
  const { url } = await serverOf();
  const { client } = await tabOf(url, { headers: { "x-who": "ann" } });

  expect(await client.run(api.who, { input: null })).toBe("ann");
});

test("a watch is SSE: one data line per line of each push, then `end`", async () => {
  const { post } = await serverOf({ codec: pretty });
  const answer = await post("count", { accept: "text/event-stream" }, "null");
  const reader = answer.body!.getReader();
  const first = new TextDecoder().decode((await reader.read()).value);
  await reader.cancel();

  expect([answer.headers.get("content-type"), answer.headers.get("cache-control")]).toEqual([
    "text/event-stream",
    "no-store",
  ]);
  expect(first).toBe('data: {\ndata:  "ok": true,\ndata:  "value": 0\ndata: }\n\n');
});

test("a watch of a key no one serves is one `missing` event, and the stream closes", async () => {
  const { post } = await serverOf();
  const answer = await post("nope", { accept: "text/event-stream" });

  expect(await answer.text()).toBe("event: missing\ndata: \n\n");
});

test("a watch that ends is its pushes, then one `end` event, and the stream closes", async () => {
  const { post } = await serverOf();
  const answer = await post("words", { accept: "text/event-stream" });

  expect(await answer.text()).toBe('data: {"ok":true,"value":"a"}\n\nevent: end\ndata: \n\n');
});

test("serve's close ends each watch: its stream is cut with no `end`", async () => {
  const { scope, post } = await serverOf();
  const answer = await post("count", { accept: "text/event-stream" });
  const body = answer.text();
  await tick(30);
  await scope.close();

  expect(await body).not.toContain("event: end");
});

test("the HTTP server takes only POST under its path, and no bytes", async () => {
  const { host, post } = await serverOf({ socket: false });
  const statuses = await Promise.all([
    fetch(`http://${host}/rpc/greet`, { headers: { "x-meta": "{}" } }),
    fetch(`http://${host}/other/greet`, { method: "POST", headers: { "x-meta": "{}" } }),
    post("greet", { "x-input": "{}" }, "bytes"),
  ]);

  expect(statuses.map((s) => s.status)).toEqual([404, 404, 404]);
});

test("a set origin is the one a request may come from", async () => {
  const { post } = await serverOf({ origin: "http://app.example" });
  const from = async (origin: string) => (await post("greet", { origin }, '{"name":"a"}')).status;

  expect([await from("http://app.example"), await from("https://app.example")]).toEqual([200, 403]);
});

test("an origin that is not http or https is refused at start", async () => {
  const scope = createScope({
    capsules: [httpServer.server({ path: "/rpc", services: [], origin: "ftp://app.example" })],
  });
  closers.push(() => scope.close());

  await expect(scope.ready).rejects.toMatchObject({
    kind: "MissingConfig",
    payload: { label: "http.server", key: "origin" },
  });
});

test("the server declares its keys, and exports the table a socket attaches to", async () => {
  const rpc = httpServer.server({ path: "/rpc", services: [] });
  const app = await createScope({ capsules: [rpc, wsServer.server({ server: rpc })] }).ready;
  closers.push(() => app.close());
  const own = httpServer.server.config;
  const socket = wsServer.server.config;

  expect({
    own: [own.path.target, own.origin, own.codec, own.services.target, own.strict, own.maxBody].map(
      (u) => u.label,
    ),
    socket: [
      socket.path.target,
      socket.server.target,
      socket.origin,
      socket.codec,
      socket.services.target,
      socket.strict,
      socket.maxWatches,
      socket.maxUploads,
      socket.uploadDeadline,
    ].map((u) => u.label),
    records: app.capsules,
  }).toMatchObject({
    own: ["http.path", "http.origin", "http.codec", "http.services", "http.strict", "http.maxBody"],
    socket: [
      "ws.path",
      "ws.server.server",
      "ws.origin",
      "ws.codec",
      "ws.services",
      "ws.strict",
      "ws.maxWatches",
      "ws.maxUploads",
      "ws.uploadDeadline",
    ],
    records: [
      {
        label: "http.server",
        config: { path: "/rpc", origin: null, strict: true, maxBody: 1_048_576 },
        exports: ["table"],
        loaded: [
          { unit: "protocol" },
          { unit: "transport.server" },
          { unit: "shortcuts.routes" },
          { unit: "http.table" },
        ],
        governs: ["serve", "serveStream"],
      },
      {
        label: "ws.server",
        loaded: [{ unit: "protocol" }, { unit: "transport.server" }, { unit: "http.table" }],
      },
    ],
  });
});

// A JS caller can leave services out; the types cannot.
test("a socket server with a path but no services names the missing key", async () => {
  const scope = createScope({ capsules: [wsServer.server({ path: "/rpc" } as never)] });
  closers.push(() => scope.close());

  await expect(scope.ready).rejects.toMatchObject({
    kind: "MissingConfig",
    payload: { label: "ws.server", key: "services" },
  });
});
