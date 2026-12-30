import {
  capsule,
  createScope,
  execution,
  operation,
  resource,
  rpc,
  transport,
  withTrace,
} from "@tinkered/core";
import type { Observe } from "@tinkered/core";
import { shortcuts } from "@tinkered/core/linked";
import { afterEach, expect, test } from "vitest";
import { z } from "zod";

import { http as httpServer, serve, ws as wsServer } from "@/index";

// `shortcuts({ routes })` (ADR 0218): an address the graph lists is one run of the app's
// operation. Each test asks the full path and the linked ones the same thing, on both wires: a
// caller must not be able to tell which one answered.

const text = z.object({ text: z.string() });
const named = z.object({ name: z.string().min(1) });

const api = rpc({
  greet: { input: named, output: text },
  boom: { input: named, output: text },
  wrong: { input: named, output: text },
  who: { input: z.null(), output: z.string() },
  hooked: { input: named, output: text },
});

const implement = {
  greet: operation({
    label: "greet.here",
    input: api.greet.input,
    run: async (_, { input, log }) => {
      log.info("greeted");
      return { text: `Hello, ${input.name}.` };
    },
  }),
  boom: operation({
    label: "boom.here",
    input: api.boom.input,
    run: async (): Promise<{ text: string }> => {
      throw new Error("db is gone");
    },
  }),
  wrong: operation({
    label: "wrong.here",
    input: api.wrong.input,
    run: () => ({ text: 1 }) as never,
  }),
  who: operation({
    label: "who.here",
    input: z.null(),
    depends: { req: transport.request.required, id: execution.optional },
    run: ({ req, id }) => `${req.headers.get("x-who")} ${id.present ? id.value : "none"}`,
  }),
  hooked: operation({
    label: "hooked.here",
    input: api.hooked.input,
    run: (_, { input }) => ({ text: input.name }),
  }),
};

const { hook } = transport;

type Way = "full" | "linked";
const ways: Way[] = ["full", "linked"];

/** `gone` is an address the list names and no service has. */
const linkedAs = (way: Way) => ({
  routes: way === "full" ? [] : ["gone", ...Object.keys(implement)],
});

const closers: Array<() => unknown> = [];

afterEach(async () => {
  for (const c of closers.splice(0).reverse()) await c();
});

/** One server on both wires; `spans` and `logs` are what it observed, `started` what hooks saw. */
async function boot(way: Way, alone = false, maxBody?: number) {
  const spans: string[] = [];
  const logs: Observe.Log[] = [];
  const started: string[] = [];
  const onStart = operation({
    label: "hook.start",
    input: hook.start,
    run: () => void started.push("hooked"),
  });
  const hooked = { run: implement.hooked, onStart: [onStart] };
  const web = httpServer.server({ path: "/rpc", services: [api as never], maxBody });
  const socket = alone
    ? wsServer.server({ path: "/rpc", services: [api as never] })
    : wsServer.server({ server: web });
  const scope = await createScope({
    observe: withTrace({ export: (s) => void spans.push(s.name), log: (l) => void logs.push(l) }),
    capsules: [
      shortcuts(linkedAs(way)),
      serve({ port: 0, websocket: socket, handlers: alone ? [] : [web] }),
      api({ implement: { ...implement, hooked } }),
      ...(alone ? [] : [web]),
      socket,
    ],
  }).ready;
  closers.push(() => scope.close());

  const { host } = scope.resolve(serve.url).get()!;
  spans.length = 0;
  return { scope, spans, logs, started, host };
}

type Asked = { a: string; t: string; m?: Record<string, string> };

const post = async (host: string, { a, t, m }: Asked, headers: Record<string, string> = {}) => {
  const reply = await fetch(`http://${host}/rpc/${a}`, {
    method: "POST",
    body: t,
    headers: { "x-meta": JSON.stringify(m ?? {}), "x-who": "Ada", ...headers },
  });
  return {
    status: reply.status,
    type: reply.headers.get("content-type"),
    text: await reply.text(),
  };
};

/** Every answer of one socket, in one frame out, by message id. */
const sendAll = async (host: string, asked: readonly Asked[]) => {
  const socket = new WebSocket(`ws://${host}/rpc`, { headers: { "x-who": "Ada" } } as never);
  closers.push(() => socket.close());
  await new Promise((r) => (socket.onopen = r));

  const got: { i: number }[] = [];
  const all = new Promise<void>((done) => {
    socket.onmessage = (e) => {
      got.push(...(JSON.parse(String(e.data)) as { i: number }[]));
      if (got.length === asked.length) done();
    };
  });
  socket.send(JSON.stringify(asked.map((one, i) => ({ i, ...one }))));
  await all;

  return got.sort((a, b) => a.i - b.i);
};

const ada = JSON.stringify({ name: "Ada" });

const calls: Asked[] = [
  { a: "greet", t: ada },
  { a: "greet", t: ada, m: { execution: "run-7" } },
  { a: "greet", t: ada, m: { execution: "not an id!" } },
  { a: "greet", t: JSON.stringify({ name: "" }) },
  { a: "greet", t: "{ not json" },
  { a: "greet", t: "" },
  { a: "greet", t: JSON.stringify({ name: "Ada", more: 1 }) },
  { a: "boom", t: ada },
  { a: "wrong", t: ada },
  { a: "who", t: "null" },
  { a: "who", t: "null", m: { execution: "run-8" } },
  { a: "hooked", t: ada },
  { a: "nope", t: ada },
  { a: "gone", t: ada },
];

const steps = ["http.serve", "ws.serve", "rpc.answer", "rpc call invalid"];

/**
 * The app's lines and the failures. Left out: the line of each transport run, for which a linked
 * call writes one line when its input is bad; times, stacks, and which capsule wrote the line.
 */
const linesOf = (logs: readonly Observe.Log[]) =>
  logs
    .filter(({ message }) => !steps.includes(message))
    .map(({ level, message, attributes }) => {
      const {
        stack: _,
        ms: __,
        capsule: ___,
        ...rest
      } = Object(attributes) as Record<string, unknown>;
      return [level, message, rest];
    });

test("over HTTP, a linked address answers and logs as the full path does", async () => {
  const seen = await Promise.all(
    ways.map(async (way) => {
      const { host, logs } = await boot(way);
      const replies = [];
      for (const each of calls) replies.push(await post(host, each));
      return { replies, logs: linesOf(logs) };
    }),
  );

  expect(seen[0]!.replies[0]).toMatchObject({
    status: 200,
    text: '{"ok":true,"value":{"text":"Hello, Ada."}}',
  });
  expect(seen[1]).toEqual(seen[0]!);
});

test("over a socket, a linked address answers and logs as the full path does", async () => {
  const seen = await Promise.all(
    ways.flatMap((way) =>
      [false, true].map(async (alone) => {
        const { host, logs } = await boot(way, alone);
        const replies = [];
        for (const each of calls) replies.push(...(await sendAll(host, [each])));
        return { replies, logs: linesOf(logs) };
      }),
    ),
  );

  expect(seen[0]!.replies[0]).toEqual({ i: 0, t: '{"ok":true,"value":{"text":"Hello, Ada."}}' });
  for (const each of seen.slice(1)) expect(each).toEqual(seen[0]!);
});

test("a guard refuses a linked POST as it refuses the full one", async () => {
  const guards: Record<string, string>[] = [
    { origin: "https://evil.example" },
    { "x-meta": "no json" },
    { "x-meta": "[]" },
    { "x-meta": '{"a":1}' },
    { "x-meta": JSON.stringify({ a: "b".repeat(2050) }) },
    { "x-input": "{}" },
  ];
  const seen = await Promise.all(
    ways.map(async (way) => {
      const { host, spans } = await boot(way);
      const statuses = [];
      for (const each of guards) {
        statuses.push((await post(host, { a: "greet", t: ada }, each)).status);
      }
      return { statuses, spans };
    }),
  );

  expect(seen[0]).toEqual({ statuses: [403, 400, 400, 400, 431, 404], spans: [] });
  expect(seen[1]).toEqual(seen[0]!);
});

test("a linked call is one run: the app's operation, with no transport step around it", async () => {
  const names = async (way: Way) => {
    const { host, spans, scope } = await boot(way);
    await post(host, calls[0]!);
    await sendAll(host, [calls[0]!]);

    const called = [...spans];
    await scope.close();
    return called;
  };

  expect(await names("linked")).toEqual(["greet.here", "greet.here"]);
});

test("an address with a hook keeps the full path, also when the file lists it", async () => {
  const { host, spans, started, scope } = await boot("linked");
  await post(host, { a: "hooked", t: ada });
  await scope.close();

  expect(started).toEqual(["hooked"]);
  expect(spans).toContain("rpc.answer");
});

test("a traced call keeps its caller's trace on the linked path", async () => {
  const trace = "0af7651916cd43dd8448eb211c80319c";
  const traceOf = async (way: Way) => {
    const ids = new Set<string>();
    const web = httpServer.server({
      path: "/rpc",
      services: [api as never],
    });
    const scope = await createScope({
      observe: withTrace({ export: (s) => void (s.name === "greet.here" && ids.add(s.traceId)) }),
      capsules: [
        shortcuts(linkedAs(way)),
        serve({ port: 0, handlers: [web] }),
        api({ implement }),
        web,
      ],
    }).ready;

    const { host } = scope.resolve(serve.url).get()!;
    await post(host, { ...calls[0]!, m: { traceparent: `00-${trace}-b7ad6b7169203331-01` } });
    await scope.close();
    return [...ids];
  };

  expect(await Promise.all(ways.map(traceOf))).toEqual([[trace], [trace]]);
});

test("a linked call opens and closes one session, also with a caller's id", async () => {
  const sessions = async (way: Way) => {
    const seen = { open: 0, closed: 0 };

    const count = capsule({
      label: "count",
      hooks: {
        session: async (event) => {
          seen.open++;
          const end = await event.next();
          seen.closed++;
          return end;
        },
      },
    });
    const web = httpServer.server({
      path: "/rpc",
      services: [api as never],
    });
    const scope = await createScope({
      capsules: [
        shortcuts(linkedAs(way)),
        serve({ port: 0, handlers: [web] }),
        api({ implement }),
        web,
        count,
      ],
    }).ready;
    const { host } = scope.resolve(serve.url).get()!;
    const atStart = seen.open;
    for (const each of calls.slice(0, 2)) await post(host, each);
    await scope.close();
    return { open: seen.open - atStart, closed: seen.closed - atStart };
  };

  expect(await sessions("linked")).toEqual({ open: 2, closed: 2 });
});

test("a linked call with a bad input leaves one line, so it does not vanish from the logs", async () => {
  const { host, logs } = await boot("linked");
  await post(host, { ...calls[3]!, m: { execution: "run-9" } });

  expect(logs.map((l) => [l.level, l.message, l.attributes])).toEqual([
    [30, "rpc call invalid", { capsule: "http.server", address: "greet", execution: "run-9" }],
  ]);
});

test("a linked address refuses a body over the cap, and a watch gets the full path's answer", async () => {
  const seen = await Promise.all(
    ways.map(async (way) => {
      const { host } = await boot(way, false, 64);
      const big = await post(host, { a: "greet", t: JSON.stringify({ name: "a".repeat(80) }) });
      const watch = await post(host, calls[0]!, { accept: "text/event-stream" });
      return { big: big.status, watch };
    }),
  );

  expect(seen[0]!.big).toBe(413);
  expect(seen[1]).toEqual(seen[0]!);
});

test("a close waits for the linked call in flight, which still answers", async () => {
  const slow = operation({
    label: "slow.here",
    input: api.greet.input,
    run: async (_, { input }) => {
      await new Promise((r) => setTimeout(r, 40));
      return { text: input.name };
    },
  });
  const answerOf = async (way: Way) => {
    const web = httpServer.server({ path: "/rpc", services: [api as never] });
    const scope = await createScope({
      capsules: [
        shortcuts(linkedAs(way)),
        serve({ port: 0, handlers: [web] }),
        api({ implement: { ...implement, greet: slow } }),
        web,
      ],
    }).ready;

    const { host } = scope.resolve(serve.url).get()!;
    const reply = post(host, calls[0]!);
    await new Promise((r) => setTimeout(r, 15));
    const end = await scope.close();
    return { reply: await reply, end };
  };

  const seen = await Promise.all(ways.map(answerOf));
  expect(seen[0]!.reply.text).toBe('{"ok":true,"value":{"text":"Ada"}}');
  expect(seen[1]).toEqual(seen[0]!);
});

test("a transaction commits before the reply, rolls back after a throw, and a commit may fail", async () => {
  const ends = async (way: Way) => {
    const seen: string[] = [];
    let isFull = false;
    const work = resource({
      label: "work",
      target: "session",
      factory: (_, { defer }) => {
        defer((end) => {
          seen.push(end.status);
          if (isFull) throw new Error("disk is full");
        });
        return { put: () => void seen.push("put") };
      },
    });
    const saves = operation({
      label: "greet.saves",
      input: api.greet.input,
      depends: { work },
      run: async ({ work }, { input }) => {
        work.put();
        if (input.name === "bad") throw new Error("no");
        return { text: input.name };
      },
    });
    const web = httpServer.server({ path: "/rpc", services: [api as never] });
    const socket = wsServer.server({ server: web });
    const scope = await createScope({
      capsules: [
        shortcuts(linkedAs(way)),
        serve({ port: 0, websocket: socket, handlers: [web] }),
        api({ implement: { ...implement, greet: saves } }),
        web,
        socket,
      ],
    }).ready;
    closers.push(() => scope.close());

    const { host } = scope.resolve(serve.url).get()!;
    for (const name of ["good", "bad", "late"]) {
      const asked = { a: "greet", t: JSON.stringify({ name }) };
      isFull = name === "late";
      seen.push((await post(host, asked)).text);
      seen.push(String(Object((await sendAll(host, [asked]))[0]).t));
    }
    return seen;
  };

  const full = await ends("full");
  const twice = (...one: string[]) => [...one, ...one];
  const failed = '{"ok":false,"kind":"failed","payload":{}}';
  expect(full).toEqual([
    ...twice("put", "success", '{"ok":true,"value":{"text":"good"}}'),
    ...twice("put", "failed", failed),
    ...twice("put", "success", failed),
  ]);
  expect(await ends("linked")).toEqual(full);
});

test("a linked call after the scope closed answers 503, as the full path does", async () => {
  const statusOf = async (way: Way) => {
    const web = httpServer.server({ path: "/rpc", services: [api as never] });
    const scope = await createScope({
      capsules: [shortcuts(linkedAs(way)), api({ implement }), web],
    }).ready;
    const door = scope.resolve(web);
    await scope.close();

    const asked = new Request("http://a.example/rpc/greet", {
      method: "POST",
      body: ada,
      headers: { "x-meta": "{}" },
    });
    return (await door.fetch(asked, scope, null as never))?.status;
  };

  expect(await Promise.all(ways.map(statusOf))).toEqual([503, 503]);
});

test("a linked message after the scope closed answers 503", async () => {
  const answerOf = async (way: Way) => {
    const socket = wsServer.server({ path: "/rpc", services: [api as never] });
    const scope = await createScope({
      capsules: [shortcuts(linkedAs(way)), api({ implement }), socket],
    }).ready;
    const door = scope.resolve(socket);
    const bun = Bun.serve({
      port: 0,
      websocket: door.websocket as never,
      fetch: (r, b) => door.upgrade(r, scope, b as never) ?? undefined,
    });
    closers.push(() => bun.stop(true));

    const tab = new WebSocket(`ws://localhost:${bun.port}/rpc`);
    await new Promise((r) => (tab.onopen = r));
    const answer = new Promise((r) => (tab.onmessage = (e) => r(JSON.parse(String(e.data)))));
    await scope.close();
    tab.send(JSON.stringify([{ i: 1, ...calls[0] }]));
    return answer;
  };

  expect(await Promise.all(ways.map(answerOf))).toEqual([[{ i: 1, e: 503 }], [{ i: 1, e: 503 }]]);
});

test("a closed scope the operation itself asks is its failure, not a 503", async () => {
  const other = createScope();
  await other.close();
  const asks = operation({
    label: "greet.asks",
    input: api.greet.input,
    run: async (_, { input }) => other.run(implement.greet, { input }),
  });
  const answerOf = async (way: Way) => {
    const web = httpServer.server({ path: "/rpc", services: [api as never] });
    const scope = await createScope({
      capsules: [
        shortcuts(linkedAs(way)),
        serve({ port: 0, handlers: [web] }),
        api({ implement: { ...implement, greet: asks } }),
        web,
      ],
    }).ready;
    closers.push(() => scope.close());
    const { host } = scope.resolve(serve.url).get()!;
    return post(host, calls[0]!);
  };

  const full = await answerOf("full");
  expect(full).toMatchObject({ status: 200, text: '{"ok":false,"kind":"failed","payload":{}}' });
  expect(await answerOf("linked")).toEqual(full);
});

test("the text of a kept answer is made once", async () => {
  let checked = 0;
  const lists = rpc({
    list: {
      input: z.null(),
      output: z.array(z.number()).refine(() => ++checked > 0),
    },
  });
  const list = operation({ label: "list.here", input: z.null(), run: () => [1, 2] });
  const web = httpServer.server({ path: "/rpc", services: [lists] });
  const scope = await createScope({
    capsules: [
      shortcuts({ routes: ["list"], keeps: [[list]] }),
      serve({ port: 0, handlers: [web] }),
      lists({ implement: { list } }),
      web,
    ],
  }).ready;
  closers.push(() => scope.close());

  const { host } = scope.resolve(serve.url).get()!;
  for (let i = 0; i < 3; i++) {
    expect(await post(host, { a: "list", t: "null" })).toMatchObject({
      text: '{"ok":true,"value":[1,2]}',
    });
  }
  expect(checked).toBe(1);
});

test("a POST to an address with no Content-Length, or past a small cap, is counted: 413", async () => {
  const web = httpServer.server({ path: "/rpc", services: [api as never], maxBody: 64 });
  const scope = await createScope({
    capsules: [
      shortcuts(linkedAs("linked")),
      serve({ port: 0, handlers: [web] }),
      api({ implement }),
      web,
    ],
  }).ready;
  closers.push(() => scope.close());

  const { host } = scope.resolve(serve.url).get()!;
  const long = JSON.stringify({ name: "a".repeat(80) });
  const chunked = new ReadableStream({
    start(out) {
      out.enqueue(new TextEncoder().encode(long));
      out.close();
    },
  });
  const statusOf = async (body: BodyInit) => {
    const init = { method: "POST", body, headers: { "x-meta": "{}" }, duplex: "half" };
    return (await fetch(`http://${host}/rpc/greet`, init)).status;
  };
  expect([await statusOf(ada), await statusOf(long), await statusOf(chunked)]).toEqual([
    200, 413, 413,
  ]);
});

test("an address Bun would read as a pattern takes no other address's call", async () => {
  const contract = { input: named, output: text };
  const odd = rpc({ ":any": contract, "*": contract, "all/*": contract });
  const web = httpServer.server({ path: "/rpc", services: [odd] });
  const { greet } = implement;
  const scope = await createScope({
    capsules: [
      serve({ port: 0, handlers: [web] }),
      odd({ implement: { ":any": greet, "*": greet, "all/*": greet } }),
      web,
    ],
  }).ready;
  closers.push(() => scope.close());

  const { host } = scope.resolve(serve.url).get()!;
  const statuses = [];
  for (const a of [":any", "all/*", "nope", "nope/more", "all/more"]) {
    statuses.push((await post(host, { a, t: ada })).status);
  }
  expect(statuses).toEqual([200, 200, 404, 404, 404]);
});

test("a handler in front of the rpc handler still sees each POST first", async () => {
  const front = capsule({
    label: "front",
    hooks: {
      async start({ next }) {
        await next();
        return { fetch: () => new Response("front") };
      },
    },
  });
  const web = httpServer.server({ path: "/rpc", services: [api as never] });
  const scope = await createScope({
    capsules: [serve({ port: 0, handlers: [front, web] }), api({ implement }), front, web],
  }).ready;
  closers.push(() => scope.close());

  const { host } = scope.resolve(serve.url).get()!;
  expect((await post(host, calls[0]!)).text).toBe("front");
});
