import {
  channel,
  createScope,
  data,
  operation,
  remoteData,
  rpc,
  withRemoteDataServer,
} from "@tinkered/core";
import { afterEach, expect, test } from "vitest";
import { z } from "zod";

import { http, ws } from "@/client";
import { http as httpServer, serve, ws as wsServer } from "@/index";

// http.client: calls as POST, watches as SSE, to http.server (ADR 0215). The socket attaches to
// it, as `new WebSocketServer({ server })` does: one path, one route table, two wires.

const greet = {
  input: z.object({ name: z.string().min(1) }),
  output: z.object({ text: z.string() }),
};

const api = rpc({ greet });

const greetHere = operation({
  label: "greet.here",
  input: api.greet.input,
  run: async (_deps, { input }) => ({ text: `Hello, ${input.name}.` }),
});

const closers: Array<() => unknown> = [];

afterEach(async () => {
  for (const c of closers.splice(0).reverse()) await c();
});

const tick = (ms = 30) => new Promise((r) => setTimeout(r, ms));

/** One Bun server, as an app's server cmd: the HTTP rpc server, and the socket attached to it. */
async function serverOf(services: never[], capsules: unknown[], socket = true) {
  const rpc = httpServer.server({ path: "/rpc", services });
  const ws = wsServer.server({ server: rpc });
  const scope = await createScope({
    capsules: [
      serve({ port: 0, websocket: socket ? ws : null, handlers: [rpc] }),
      ...(capsules as never[]),
      rpc,
      ...(socket ? [ws] : []),
    ],
  }).ready;
  closers.push(() => scope.close());

  const { host } = scope.resolve(serve.url).get()!;
  return { scope, url: `http://${host}/rpc`, ws: `ws://${host}/rpc` };
}

test("a call goes as one POST and its answer comes back", async () => {
  const { url } = await serverOf([api as never], [api({ implement: { greet: greetHere } })]);
  const client = await createScope({
    capsules: [http.client({ url }), api({ remote: http.client })],
  }).ready;
  closers.push(() => client.close());

  expect(await client.run(api.greet, { input: { name: "a" } })).toEqual({ text: "Hello, a." });
});

test("one Bun server answers the socket and HTTP: two clients, one services list", async () => {
  const both = await serverOf([api as never], [api({ implement: { greet: greetHere } })]);
  const overSocket = createScope({
    capsules: [ws.client({ url: both.ws }), api({ remote: ws.client })],
  });
  const overHttp = createScope({
    capsules: [http.client({ url: both.url }), api({ remote: http.client })],
  });
  const tabs = [await overSocket.ready, await overHttp.ready];
  closers.push(() => Promise.all(tabs.map((t) => t.close())));

  const got = await Promise.all(tabs.map((t) => t.run(api.greet, { input: { name: "b" } })));
  expect(got).toEqual([{ text: "Hello, b." }, { text: "Hello, b." }]);
});

test("a guest-only server: HTTP alone answers, and no socket opens", async () => {
  const { url, ws: at } = await serverOf(
    [api as never],
    [api({ implement: { greet: greetHere } })],
    false,
  );
  const client = await createScope({
    capsules: [http.client({ url }), api({ remote: http.client })],
  }).ready;
  closers.push(() => client.close());

  expect(await client.run(api.greet, { input: { name: "g" } })).toEqual({ text: "Hello, g." });
  const upgrade = await fetch(at.replace("ws:", "http:"), {
    headers: { upgrade: "websocket", connection: "Upgrade" },
  });
  expect(upgrade.status).toBe(404);
});

test("a POST with no x-meta is refused before it runs", async () => {
  const { url } = await serverOf([api as never], [api({ implement: { greet: greetHere } })]);
  const bare = await fetch(`${url}/greet`, { method: "POST", body: '{"name":"a"}' });

  expect(bare.status).toBe(400);
});

test("a POST from another origin is refused before it runs", async () => {
  const { url } = await serverOf([api as never], [api({ implement: { greet: greetHere } })]);
  const foreign = await fetch(`${url}/greet`, {
    method: "POST",
    headers: { origin: "https://evil.example", "x-meta": "{}" },
    body: '{"name":"a"}',
  });

  expect(foreign.status).toBe(403);
});

test("a call to a key the server lacks is missing", async () => {
  const { url } = await serverOf([api as never], [api({ implement: { greet: greetHere } })]);
  const other = rpc({ nope: greet });
  const client = await createScope({
    capsules: [http.client({ url }), other({ remote: http.client })],
  }).ready;
  closers.push(() => client.close());

  const got = await client.run(other.nope, { input: { name: "a" } }).catch((e: unknown) => e);
  expect(got).toMatchObject({ address: "nope", fault: "missing" });
});

test("a watch over SSE sees each write of the board", async () => {
  const todos = data({ initial: [] as string[] });
  const board = remoteData({ todos });
  const add = operation({
    label: "add",
    input: z.string(),
    depends: { list: todos.controller },
    run: async ({ list }, { input }) => list.set([...list.get(), input]),
  });
  const { scope: server, url } = await serverOf(
    [board as never],
    [board({ serve: withRemoteDataServer() })],
  );
  const client = await createScope({
    capsules: [http.client({ url }), board({ read: http.client })],
  }).ready;
  closers.push(() => client.close());
  await tick();

  for (const n of ["a", "b", "c"]) {
    await server.run(add, { input: n });
    await tick(10);
  }
  await tick(50);
  expect(client.resolve(board.todos).get()).toEqual(["a", "b", "c"]);
});

test("a reader that stops ends the server's stream", async () => {
  const ticks = rpc({ count: { mode: "stream", input: z.null(), output: z.number() } });
  let ended = 0;
  const countHere = operation({
    label: "count.here",
    input: z.null(),
    depends: { out: channel.required },
    run: async ({ out }) => {
      try {
        for (let n = 0; !out.closed.aborted; n++) {
          out.send(n);
          await tick(5);
        }
      } finally {
        ended++;
      }
    },
  });
  const { url } = await serverOf([ticks as never], [ticks({ implement: { count: countHere } })]);
  const client = await createScope({
    capsules: [http.client({ url }), ticks({ remote: http.client })],
  }).ready;
  closers.push(() => client.close());

  const seen: number[] = [];
  for await (const n of await client.run(ticks.count, { input: null })) {
    seen.push(n as number);
    if (seen.length === 3) break;
  }
  await tick(80);
  expect(seen).toEqual([0, 1, 2]);
  expect(ended).toBe(1);
});
