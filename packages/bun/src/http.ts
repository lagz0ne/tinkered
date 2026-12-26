import { capsule, data, operation, tag, transport } from "@tinkered/core";

import { coding, json, withId } from "./codec";
import { Tools } from "./tools";

const { callInput, kept, lost, protocol, watchInput } = transport;

type Call = transport.Call;
type ClientSide = transport.ClientSide;
type Codec = transport.Codec;
type Exit = transport.Exit;
type MetaOp = transport.MetaOp;
type Protocol = transport.Protocol;
type RenewOp = transport.RenewOp;
type Reply = transport.Reply;
type Watch = transport.Watch;

// The HTTP transport, client side (ADR 0215): no socket. As tRPC httpLink beside wsLink, an app
// picks it per feature at install: a guest page, a network that blocks WebSocket, a first call
// that must not wait for a socket to open.
//
//   call   POST <url>/<address>   body: the value's text   x-meta: the meta   reply: the text
//   watch  the same POST, `accept: text/event-stream`: one `data:` event per push, then
//          `event: end` (the stream ended) or `event: missing` (no such key)
//   bytes  the same POST, `x-input`: the value's text, the bytes as the body (as ws.client)
//
// The server is `ws.server` with `http: true`: one route table, two wires. A watch reads the stream
// with fetch, not EventSource: fetch sends `x-meta`, and EventSource's own retry would fight
// remoteData's back-off. A stream cut before its end is a `link` fault; remoteData asks again.

type ClientConfig = {
  /** The server's rpc path, as `https://host/rpc`. */
  url: string;
  /** Headers on each request (Bun only: a browser sends its own cookies; a test sets them). */
  headers?: Readonly<Record<string, string>>;
  codec?: Codec;
  meta?: MetaOp;
  renew?: RenewOp;
};

type Got = { ok: true; text: string } | Exit;

/**
 * How a request ends with no text (ADR 0141): a value, never a throw. A 404 is the server's
 * `missing`. A fetch that rejects is the network (MDN: a TypeError), so a link that may have
 * sent; over HTTP a status may come after the run (a 500), so only a 404 says nothing ran.
 */
const exitOf = (status: number | null): Exit =>
  status === 404 ? { ok: false, kind: "missing" } : { ok: false, kind: "link", sent: true };

/** Reads SSE events (WHATWG HTML 9.2) from a body: each event's name and its joined `data:`. */
async function* eventsOf(body: ReadableStream<Uint8Array>) {
  const decoder = new TextDecoder();
  let rest = "";
  for await (const chunk of body) {
    rest += decoder.decode(chunk, { stream: true });
    const blocks = rest.split("\n\n");
    rest = blocks.pop()!;
    for (const block of blocks) {
      const lines = block.split("\n");
      const name = lines.find((l) => l.startsWith("event: "))?.slice(7) ?? "";
      const value = lines
        .filter((l) => l.startsWith("data: "))
        .map((l) => l.slice(6))
        .join("\n");
      yield { name, value };
    }
  }
}

/** Makes one HTTP client. */
export function createHttp() {
  const url = tag<string>({ label: "http.url" });
  const headers = tag<Readonly<Record<string, string>>>({ label: "http.headers", default: {} });
  const keys = {
    codec: tag<Codec>({ label: "http.codec", default: json }),
    meta: tag<MetaOp>({ label: "http.meta" }).optional,
    renew: tag<RenewOp>({ label: "http.renew" }).optional,
  };

  /** One POST to `<url>/<address>`: its reply, or null when the network failed. */
  const post = (
    to: { url: string; headers: Readonly<Record<string, string>> },
    address: string,
    own: { text: string; m: Record<string, string>; signal: AbortSignal; body?: Blob },
    accept?: string,
  ) =>
    fetch(`${to.url}/${address}`, {
      method: "POST",
      credentials: "same-origin",
      headers: {
        ...to.headers,
        "x-meta": JSON.stringify(own.m),
        ...(accept ? { accept } : {}),
        ...(own.body
          ? { "content-type": own.body.type, "x-input": own.text }
          : { "content-type": "application/json" }),
      },
      body: own.body ?? own.text,
      signal: own.signal,
    }).catch(() => null);

  /** A reply's text, or the exit when it has none. */
  const textOf = async (answer: Response | null): Promise<Got> => {
    if (!answer?.ok) {
      void answer?.body?.cancel();
      return exitOf(answer?.status ?? null);
    }
    return answer.text().then(
      (t) => ({ ok: true as const, text: t }),
      () => exitOf(null),
    );
  };

  /** A watch's stream: each `data:` event to `push`, until `end`, `missing` or a cut. */
  const pushed = async (body: ReadableStream<Uint8Array>, push: (text: string) => void) => {
    for await (const { name, value } of eventsOf(body)) {
      if (name === "end") return { ok: true as const };
      if (name === "missing") return exitOf(404);
      push(value);
    }
    return exitOf(null); // cut before its end
  };

  /**
   * A watch's answer: its pushes until it ends, or the exit. A reader that left (the signal)
   * cut the stream on purpose: the server ends the watch, and the end is `ok`.
   */
  const watched = async (
    answer: Response | null,
    signal: AbortSignal,
    push: (text: string) => void,
  ): Promise<{ ok: true } | Exit> => {
    if (signal.aborted) return { ok: true };
    const stream = answer?.ok ? answer.body : null;
    if (!stream) return textOf(answer).then(() => exitOf(answer?.status ?? null));

    const end = await pushed(stream, push).catch(() => exitOf(null));
    return signal.aborted ? { ok: true } : end;
  };

  const send = operation({
    label: "http.send",
    input: callInput,
    depends: { protocol, url: url.required, headers, codec: keys.codec },
    run: async ({ protocol, url, headers, codec }, ctx): Promise<Reply> => {
      const { input, signal } = ctx;
      const { encode, replyOf } = coding(codec, "client", ctx);
      const text = encode(input.address, input.value);
      if (!text.ok) return text; // nothing is sent

      const m = withId({ ...input.meta, ...protocol.traceparent(ctx.obs.span) }, input.execution);
      const body = input.body as Blob | undefined;
      const asked = { text: text.value, m, signal, body };

      const got = await textOf(await post({ url, headers }, input.address, asked));
      return got.ok ? replyOf(input.address, got.text) : lost(got);
    },
  });

  const open = operation({
    label: "http.open",
    input: watchInput,
    depends: { protocol, url: url.required, headers, codec: keys.codec },
    run: async ({ protocol, url, headers, codec }, ctx): Promise<{ ok: true } | Reply> => {
      const { input, signal } = ctx;
      const { encode, replyOf } = coding(codec, "client", ctx);
      const text = encode(input.address, input.value);
      if (!text.ok) return text; // nothing is sent

      const m = { ...input.meta, ...protocol.traceparent(ctx.obs.span) };
      const asked = { text: text.value, m, signal };

      const answer = await post({ url, headers }, input.address, asked, "text/event-stream");
      const push = (t: string) => input.push(replyOf(input.address, t));
      const end = await watched(answer, signal, push);
      return end.ok ? end : lost(end);
    },
  });

  /** What rpc and remoteData run: a value out, the reply (or the pushes) back. */
  const call = operation({
    label: "http.call",
    input: callInput,
    run: (): Promise<Reply> => {
      throw new Error("http: no transport here");
    },
  }) as Call;

  const watch = operation({
    label: "http.watch",
    input: watchInput,
    run: (): Promise<void> => {
      throw new Error("http: no transport here");
    },
  }) as Watch;

  const held = data<{ side: ClientSide; protocol: Protocol } | null>({
    label: "transport.client",
    initial: null,
  });

  /** The client: `call` and `watch`, for rpc and remoteData. */
  const client = capsule({
    label: "http",
    config: { url: url.required, headers, ...keys },
    exports: { call, watch },
    hooks: {
      async start({ config, load, next }) {
        const p = await load(protocol, kept);
        load(held, kept).set({
          protocol: p,
          side: { send, open, meta: p.given(config.meta), renew: p.given(config.renew) },
        });
        return next();
      },
      /** Every run of the scope passes here: one that is not this transport's reads `target` only. */
      run(event): unknown {
        const { target: op, call: invocation } = event;
        if (op !== call && op !== watch) return event.next();

        const { side, protocol: p } = event.load(held, kept).get()!;
        const hook = op === call ? new Tools(event) : new Tools(event, event.signal);
        const input = (invocation?.input ?? invocation?.rawInput) as never;
        return op === call ? p.callOver(side, hook, input) : p.watchOver(side, hook, input);
      },
    },
  });

  return {
    client: client as unknown as Omit<typeof client, never> & {
      readonly call: Call;
      readonly watch: Watch;
      (values: ClientConfig): ReturnType<typeof client>;
    },
  };
}

/** The default HTTP client. */
export const http = /* @__PURE__ */ createHttp();
