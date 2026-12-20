import type { Observe, Scope } from "@tinkered/core";
import { transport } from "@tinkered/core";

import { idOff } from "./codec";
import type { TextIn, TextServe, TextStream } from "./codec";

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

/** A refusal before the body is read closes the connection (RFC 9110 15.5.14). */
const refused = { connection: "close" };

const answered = { "content-type": "application/json", "cache-control": "no-store" };

const streaming = { "content-type": "text/event-stream", "cache-control": "no-store" };

/** One SSE event (WHATWG HTML 9.2): each line of the text on its own `data:` line. */
const eventOf = (name: string, text: string) =>
  `${name ? `event: ${name}\n` : ""}data: ${text.split("\n").join("\ndata: ")}\n\n`;

/** The guards, in the order of the comment at the top: the meta, or the refusal. */
const admit = async (req: Request, origin: string, max: number) => {
  const h = req.headers;
  const meta: unknown = await Promise.resolve(h.get("x-meta") ?? "")
    .then(JSON.parse)
    .catch(() => null);
  const guards: [boolean, number][] = [
    [[null, origin].includes(h.get("origin")), 403],
    [isTextRecord(meta), 400],
    [String(h.get("x-meta")).length <= 2048, 431],
    [!(Number(h.get("content-length")) > max), 413],
  ];

  const status = guards.find(([ok]) => !ok)?.[1];
  if (status) return new Response(null, { status, headers: refused });
  return idOff(meta as Record<string, string>);
};

type Own = {
  serve: TextServe;
  serveStream: TextStream;
  /** Aborts at `serve`'s close: each watch ends, and its stream is cut (a `link` fault). */
  going: AbortSignal;
  log: Observe.Logger;
  maxBody: number;
};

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

  return async (req: Request, scope: Scope.Handle, address: string, origin: string) => {
    const admitted = await admit(req, origin, own.maxBody);
    if (admitted instanceof Response) return admitted;

    const text = await req.text();
    const watching = String(req.headers.get("accept")).includes("text/event-stream");
    const trace = traceparentOf(admitted.meta.traceparent);
    const tags = [request(req), requestStop(watching ? own.going : req.signal)];
    const session = await Promise.resolve()
      .then(() => scope.createSession({ trace, tags }))
      .catch(() => null);
    if (!session) return new Response(null, { status: 503 });

    const input = { address, text, ...admitted };
    if (watching) return new Response(watchOf(session, input, req), { headers: streaming });

    const reply = await session.run(own.serve, { input }).finally(() => session.close());
    if (reply === null) return new Response(null, { status: 404 });
    return new Response(reply, { headers: answered });
  };
};
