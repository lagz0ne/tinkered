import type { Observe, Scope, Tag } from "@tinkered/core";
import { transport } from "@tinkered/core";

import { idOff } from "./codec";
import type { TextIn, TextServe, TextStream } from "./codec";
import { idOf, runDirect } from "./direct";
import type { Direct } from "./direct";

const { request, requestStop, traceparentOf } = transport;

// Calls and watches over HTTP, for `http.client` (ADR 0215): `ws.server` answers them when its
// `http` option is on, as Connect's one adapter answers each protocol it has on, and Phoenix's
// one socket each transport. One route table; only the wire differs.
//
//   call   POST <path>/<address>   body: the value's text   x-meta: the meta   reply: the text
//   watch  the same POST, `accept: text/event-stream`: one `data:` event per push, then
//          `event: end` (the stream ended) or `event: missing` (no such key)
//
// Guards before the body is read (OWASP CSRF cheat sheet, as the bytes POST):
// - 403 for a foreign Origin;
// - 400 with no `x-meta`: a cross-site form cannot set a header without a CORS preflight, and
//   the server answers no preflight;
// - 431 for `x-meta` over 2 KiB; 413 for a body over the socket's `maxPayload`.

/** True for an object of string values only: the `x-meta` header. */
const isTextRecord = (v: unknown): v is Record<string, string> =>
  typeof v === "object" &&
  v !== null &&
  !Array.isArray(v) &&
  Object.values(v).every((each) => typeof each === "string");

/** The `x-meta` header's pairs, or none when it is not one JSON object of strings. */
const metaOf = (text: string | null) => {
  if (text === "{}") return {};
  try {
    const meta: unknown = JSON.parse(text ?? "");
    return isTextRecord(meta) ? meta : undefined;
  } catch {
    return undefined;
  }
};

/** A refusal before the body is read closes the connection (RFC 9110 15.5.14). */
const refused = { connection: "close" };

/** Made once: a `Response` copies it, for half the cost of a plain object of headers. */
const answered = new Headers({ "content-type": "application/json", "cache-control": "no-store" });

const streaming = { "content-type": "text/event-stream", "cache-control": "no-store" };

/** One SSE event (WHATWG HTML 9.2): each line of the text on its own `data:` line. */
const eventOf = (name: string, text: string) =>
  `${name ? `event: ${name}\n` : ""}data: ${text.split("\n").join("\ndata: ")}\n\n`;

/** The guards, in the order of the comment at the top: the meta, or the refusal. */
const admit = (req: Request, isOwn: IsOwn, max?: number) => {
  const h = req.headers;
  const from = h.get("origin");
  const text = h.get("x-meta");
  const refuse = (status: number) => new Response(null, { status, headers: refused });
  if (from !== null && !isOwn(from, req.url)) return refuse(403);

  const meta = metaOf(text);
  if (!meta) return refuse(400);
  if (String(text).length > 2048) return refuse(431);
  return max !== undefined && Number(h.get("content-length")) > max ? refuse(413) : idOff(meta);
};

/** Whether an `Origin` header is this server's own, for one request's URL. */
type IsOwn = (origin: string, url: string) => boolean;

type Own = {
  serve: TextServe;
  serveStream: TextStream;
  /** Aborts at `serve`'s close: each watch ends, and its stream is cut (a `link` fault). */
  going: AbortSignal;
  log: Observe.Logger;
};

/** A request that asks for pushes, not for one reply. */
export const isWatch = (req: Request) =>
  String(req.headers.get("accept")).includes("text/event-stream");

/** The HTTP side of one server: a call or a watch for `address`, as its reply. */
export const overHttp = (own: Own) => {
  /** A watch: its pushes as SSE events, then `end` or `missing`. */
  const watchOf = (session: Scope.Handle, input: TextIn, req: Request) => {
    const left = new AbortController();
    const stop = AbortSignal.any([req.signal, left.signal, own.going]);
    const bytes = new TextEncoder();
    return new ReadableStream<Uint8Array>({
      start(out) {
        const send = (name: string, text: string) =>
          stop.aborted || out.enqueue(bytes.encode(eventOf(name, text)));
        const push = (text: string) => void send("", text);
        const served = () =>
          session.run(own.serveStream, { input: { ...input, left: stop, push } });

        void Promise.resolve(stop.aborted || served())
          .then((found) => send(found ? "end" : "missing", ""))
          .catch((error) => {
            own.log.error("http stream failed", { address: input.address, cause: String(error) });
            send("end", "");
          })
          .finally(() => {
            void session.close();
            // A reader that left cancelled the stream: nothing is left to close.
            if (!left.signal.aborted && !req.signal.aborted) out.close();
          });
      },
      cancel: () => left.abort(),
    });
  };

  /** What the request's session holds: its trace, the request, and what stops its work. */
  const optionsOf = (
    req: Request,
    meta: TextIn["meta"],
    stop: AbortSignal,
    more: readonly Tag.Binding<unknown>[] = [],
  ): Scope.Options => ({
    trace: traceparentOf(meta.traceparent),
    tags: [request(req), requestStop(stop), ...more],
  });

  /** The request's session, or none once the scope closes. */
  const sessionOf = (
    scope: Scope.Handle,
    req: Request,
    meta: Record<string, string>,
    stop: AbortSignal,
  ) => {
    try {
      return scope.createSession(optionsOf(req, meta, stop));
    } catch {
      return null;
    }
  };

  /** One run in place of three (ADR 0218), in the request's session. */
  const direct = async (
    req: Request,
    scope: Scope.Handle,
    one: Direct,
    isOwn: IsOwn,
    max?: number,
  ) => {
    const admitted = admit(req, isOwn, max);
    if (admitted instanceof Response) return admitted;
    const { meta, execution } = admitted;

    const asked = one.read(await req.text(), execution);
    if ("reply" in asked) return new Response(asked.reply, { headers: answered });
    const options = optionsOf(req, meta, req.signal, idOf(execution));
    const reply = await runDirect(one, scope, options, asked.input, execution);
    return reply === null
      ? new Response(null, { status: 503 })
      : new Response(reply, { headers: answered });
  };

  /** Three runs: the transport's, the service's with its hooks, and the operation's. */
  const full = async (
    req: Request,
    scope: Scope.Handle,
    address: string,
    isOwn: IsOwn,
    max?: number,
  ) => {
    const admitted = admit(req, isOwn, max);
    if (admitted instanceof Response) return admitted;

    const text = await req.text();
    const watching = isWatch(req);
    const session = sessionOf(scope, req, admitted.meta, watching ? own.going : req.signal);
    if (!session) return new Response(null, { status: 503 });
    const input = { address, text, ...admitted };
    if (watching) return new Response(watchOf(session, input, req), { headers: streaming });

    const reply = await session.run(own.serve, { input }).finally(() => session.close());
    if (reply === null) return new Response(null, { status: 404 });
    return new Response(reply, { headers: answered });
  };

  return { direct, full };
};
