import { capsule, data, operation, tag, transport } from "@tinkered/core";
import type { Capsule, Data, Scope, Tag } from "@tinkered/core";
import type { Server, ServerWebSocket, WebSocketHandler } from "bun";

import { frameMax } from "./client";
import { coding, given, idOff, json, serveText } from "./codec";
import type { Held, StreamIn, TextIn, TextServe, TextStream } from "./codec";
import { directsOf, idOf, linked, runDirect } from "./direct";
import type { Direct, Linked } from "./direct";
import type { HttpDoor, HttpTable } from "./http-server";
import { Tools } from "./tools";

const { kept, protocol, request, requestStop, traceparentOf } = transport;

/** Where an attached socket reads its HTTP server's table. */
const attached = { role: "handler", explain: "The HTTP server the socket attaches to" } as const;

type BytesLimit = transport.BytesLimit;
type Codec = transport.Codec;
type Service = transport.Service;

/** True for an object of string values only: the `x-meta` header of a bytes POST. */
const isTextRecord = (v: unknown): v is Record<string, string> =>
  typeof v === "object" &&
  v !== null &&
  !Array.isArray(v) &&
  Object.values(v).every((each) => typeof each === "string");

/**
 * An answer before the body is read closes the connection (RFC 9110 15.5.14): the client may
 * still be sending the body, and Bun's graceful `stop` would wait on it.
 */
const refused = { connection: "close" };

/** The 503 for `maxUploads`: it closes too, and says when to try again. */
const refusedBusy = { connection: "close", "retry-after": "1" };

/** A bytes POST's JSON reply: never cached. */
const answered = { "content-type": "application/json", "cache-control": "no-store" };

/** The same reply when the implementation left the body unread: it closes too. */
const answeredUnread = { ...answered, connection: "close" };

/**
 * A bytes POST's answer once its implementation ran. A body not read to its end (`drained` unset)
 * closes the connection: the client may still be sending it.
 */
function answerOf(reply: string | null, body: { over: boolean; drained: boolean }) {
  if (body.over) return new Response(null, { status: 413, headers: refused });
  if (reply === null) {
    return new Response(null, { status: 404, headers: body.drained ? undefined : refused });
  }
  return new Response(reply, { headers: body.drained ? answered : answeredUnread });
}

// The WebSocket transport, server side: one socket per client, on Bun's own WebSocket.
// Frames are JSON arrays of messages (see the client). Each call and each watch runs in its own
// session of the scope, as an HTTP request does, with the upgrade request bound. The answers and
// pushes of one tick go out as one frame per socket, so one write's keys arrive together (F35).
//
// Guards (OWASP WebSocket cheat sheet, Bun limits, tRPC maxBatchSize):
// - the Origin check at upgrade: a browser sends cookies on a cross-site upgrade (CSWSH);
// - a frame over `maxPayload`, or not an array of at most 32 messages, closes the socket;
// - a slow reader past `maxPayload` of unsent bytes is closed, not buffered without end;
// - more than `maxWatches` live watches answers that watch with 429;
// - a socket quiet for 60 s is closed (Bun pings it first).
//
// Bytes come on their own POST, `<path>/<address>`, for a key with a bytes field only. Before it
// reads one byte (Fastify's bodyLimit, under-pressure, OWASP file upload cheat sheet):
// - 404 for a key with no bytes field: nothing else takes a POST;
// - 403 for a foreign Origin; 400 with no `x-input`, a header a cross-site form cannot set
//   without a CORS preflight, and this server answers no preflight;
// - 431 for `x-input` or `x-meta` over 2 KiB; 415 for a type the key does not list;
// - 413 when Content-Length says more than the key's max;
// - 503 with Retry-After when `maxUploads` POSTs run already.
// Then the implementation gets the body lazily: the stream is read only when it reads, counted
// (413 once past the max, whatever Content-Length said), and cut at `uploadDeadline`. The onStart
// hooks run first, so a refused call never reads the body; an unread body is cancelled.

/**
 * A client that offers permessage-deflate gets it (RFC 7692): one shared compressor, no context
 * kept between frames. A frame under this many UTF-16 units goes as is: deflate does not pay
 * below it (the `ws` package's threshold).
 */
const compressFrom = 1024;

/** Standalone: its own path and services. Attached: `server`, an `http.server` (ADR 0215). */
type ServerConfig = (
  | {
      path: string;
      services: readonly Service[];
      codec?: Codec;
      origin?: string | null;
      /** The app's `tinker.linked.ts` (ADR 0218). Attached, the HTTP server's own is used. */
      linked?: Linked | null;
    }
  | { server: Capsule.Binding<HttpDoor> }
) & {
  maxPayload?: number;
  maxWatches?: number;
  maxUploads?: number;
  uploadDeadline?: number;
  strict?: boolean;
};

type Msg = { i: number; a?: string; t?: string; m?: Record<string, string>; w?: 1; x?: 1 };

/** What each socket holds: its upgrade request, scope, live watches, this tick's frame, steps. */
type Socket = {
  req: Request;
  scope: Scope.Handle;
  gone: AbortController;
  watches: Map<number, AbortController>;
  out: unknown[];
  emit: (ws: ServerWebSocket<Socket>, message: unknown) => void;
  pusher: (ws: ServerWebSocket<Socket>, i: number) => (text: string) => void;
  one: (ws: ServerWebSocket<Socket>, m: Msg) => Promise<unknown>;
  run: (ws: ServerWebSocket<Socket>, m: Msg) => Promise<unknown>;
  direct: (ws: ServerWebSocket<Socket>, m: Msg, one: Direct) => Promise<unknown>;
  sessionOf: (
    meta: TextIn["meta"],
    stop: AbortSignal,
    more?: Tag.Binding<unknown>[],
  ) => Promise<Scope.Handle | null>;
  watch: (
    ws: ServerWebSocket<Socket>,
    m: Msg,
    left: AbortSignal,
    serve: () => Promise<boolean | undefined>,
  ) => Promise<unknown>;
};

/** Makes one WebSocket server. */
export function createWs() {
  const path = tag<string>({ label: "ws.path" });
  /**
   * The HTTP rpc server the socket attaches to (ADR 0215): its path, route table, codec and
   * origin, as the `ws` package's `new WebSocketServer({ server })` attaches to an HTTP server.
   */
  const attach = tag<Capsule.Binding<HttpDoor, { table: Data.Cell<HttpTable | null> }>>({
    label: "ws.server.server",
  }).optional;
  const codec = tag<Codec>({ label: "ws.codec", default: json });
  const services = tag<readonly Service[]>({ label: "ws.services" }).optional;
  const strict = tag<boolean>({ label: "ws.strict", default: true });
  /** The public origin a socket comes from. Unset, it is the request URL's own origin; behind a
   * TLS proxy that is `http://<host>`, so the app binds its public `https` origin here. */
  const origin = tag<string | null>({ label: "ws.origin", default: null });
  /** The largest frame in, and the most unsent bytes out, per socket (1 MiB). */
  const maxPayload = tag<number>({
    label: "ws.maxPayload",
    default: 1_048_576,
    parse: (raw) => {
      if (!Number.isSafeInteger(raw) || Number(raw) <= 0) {
        throw new TypeError("not a positive whole number of bytes");
      }
      return Number(raw);
    },
  });
  const maxWatches = tag<number>({ label: "ws.maxWatches", default: 256 });
  /** The most bytes POSTs at once, on this server. */
  const maxUploads = tag<number>({ label: "ws.maxUploads", default: 8 });
  /** The most time a bytes POST may take, in ms (5 min). */
  const uploadDeadline = tag<number>({ label: "ws.uploadDeadline", default: 300_000 });

  const serve = operation({
    label: "ws.serve",
    input: given<TextIn>(),
    run: (): Promise<string | null> => {
      throw new Error("ws: no server here");
    },
  }) as TextServe;

  const serveStream = operation({
    label: "ws.serveStream",
    input: given<StreamIn>(),
    run: (): Promise<boolean> => {
      throw new Error("ws: no server here");
    },
  }) as TextStream;

  /**
   * A bytes POST's body: the request's stream, read once and only when the implementation reads
   * it, counted (`over` once past `max`, whatever Content-Length said) and cut at `stop`.
   * `drained` once it was read to its end.
   */
  const bodyOf = operation({
    label: "ws.body",
    input: given<{ req: Request; max: number; type: string; stop: AbortSignal }>(),
    run: (_, { input: { req, max, type, stop } }) => ({
      type,
      read: false,
      seen: 0,
      over: false,
      drained: false,
      stream(): ReadableStream<Uint8Array> {
        if (this.read) throw new TypeError("The body was read already.");
        this.read = true;
        const counted = new TransformStream<Uint8Array, Uint8Array>({
          transform: (chunk, out) => {
            this.seen += chunk.byteLength;
            if (this.seen <= max) return out.enqueue(chunk);
            this.over = true;
            out.error(new RangeError("The body is over its max."));
          },
          flush: () => {
            this.drained = true;
          },
        });
        return (req.body ?? new Blob().stream()).pipeThrough(counted, { signal: stop });
      },
      bytes() {
        return new Response(this.stream()).bytes();
      },
      text() {
        return new Response(this.stream()).text();
      },
      arrayBuffer() {
        return new Response(this.stream()).arrayBuffer();
      },
    }),
  });

  /**
   * The guards of a bytes POST, before a byte is read: the first that fails answers, in the order
   * of the comment at the top. Else the call's text, meta and type, read off the headers.
   */
  const admit = operation({
    label: "ws.admit",
    input: given<{ req: Request; limit?: BytesLimit; origin: string; busy: boolean }>(),
    run: async (_, { input: { req, limit = { max: 0, types: [] }, origin, busy } }) => {
      const h = Object.fromEntries(req.headers) as Record<string, string | undefined>;
      const type = String(h["content-type"]).split(";")[0]!.trim().toLowerCase();
      const meta = await Promise.resolve(h["x-meta"] ?? "{}")
        .then(JSON.parse)
        .catch(() => null);
      const guards: [boolean, number][] = [
        [limit.max > 0, 404],
        [[undefined, origin].includes(h.origin), 403],
        [h["x-input"] !== undefined, 400],
        [String(h["x-input"]).length <= 2048 && String(h["x-meta"]).length <= 2048, 431],
        [isTextRecord(meta), 400],
        [limit.types.includes(type), 415],
        [!(Number(h["content-length"]) > limit.max), 413],
        [!busy, 503],
      ];
      const status = guards.find(([ok]) => !ok)?.[1];
      if (!status) {
        return { text: String(h["x-input"]), meta: meta as Record<string, string>, type };
      }

      return new Response(null, { status, headers: status === 503 ? refusedBusy : refused });
    },
  });

  const held = data<Held | null>({
    label: "transport.server",
    initial: null,
  });

  /**
   * The server. Its start gives `{ upgrade, websocket }`: the host calls `upgrade` from its fetch
   * (undefined: not this path; null: upgraded, Bun owns the request now) and passes `websocket`
   * to `Bun.serve`.
   */
  const server = capsule({
    label: "ws.server",
    govern: { serve, serveStream },
    config: {
      path: path.optional,
      server: attach,
      origin,
      codec,
      services,
      strict,
      maxPayload,
      maxWatches,
      maxUploads,
      uploadDeadline,
      linked,
    },
    hooks: {
      async start({ config, load, next, raise, log }) {
        const p = await load(protocol, kept);
        const side = load(held, kept);
        /** The route table, path, codec and origin: the socket's own, or its HTTP server's. */
        const tableOf = (base: Omit<HttpTable, "protocol">) => {
          const routes = base.side.routes;
          side.set({ side: base.side, codec: base.codec, protocol: p });
          return {
            path: base.path,
            allowed: base.origin,
            routes,
            directs: base.directs,
            /** The addresses that take bytes, with their limits, from the service that owns each. */
            uploadsAt: new Map(
              [...routes].flatMap(([address, one]) => {
                const limit = one.uploads?.[address];
                return limit ? [[address, limit] as const] : [];
              }),
            ),
          };
        };
        const alone = (at: string, list: readonly Service[]) => {
          const allowed = config.origin === null ? "" : String(URL.parse(config.origin)?.origin);
          if (!/^(https?:\/\/|$)/.test(allowed)) {
            raise("MissingConfig", { label: "ws.server", key: "origin" });
          }
          const routes = p.routesOf(list, raise as never, log, config.strict);
          return tableOf({
            side: { routes },
            codec: config.codec,
            path: at,
            origin: allowed,
            directs: new Map(),
          });
        };

        /** Alone: every service has started by now, so each says which addresses are one run. */
        const withDirects = (all: ReturnType<typeof tableOf> | null) => {
          if (!all) return null;
          const code = coding(config.codec, "server", { log });
          const plainOf = (one: Service) => one.plainRuns && load(one.plainRuns, kept).get();
          return { ...all, directs: directsOf(config.linked, all.routes, code, log, plainOf) };
        };

        const { server: base, path: at, services: list } = config;
        if (!base.present && !(at.present && list.present)) {
          raise("MissingConfig", { label: "ws.server", key: at.present ? "services" : "path" });
        }
        let table = at.present && list.present ? alone(at.value, list.value) : null;
        /** Attached: the HTTP server has started once a request comes, so it is read then. */
        // Attached: the load checks at once that its HTTP server is installed (CapsuleMissing),
        // in any order; the table is read at the first request, once that server has started.
        const door = base.present ? load(base.value.table, attached) : null;
        const now = () => (table ??= tableOf(door!.get()!));
        await next();
        table = withDirects(table);

        /** Aborts at `serve`'s close: each watch ends, and its socket's 1001 ends it as link. */
        const going = new AbortController();

        /** The status that refuses a message before its run: 400 bad, 429 full. */
        const refusalOf = (own: Socket, m: Msg) => {
          if (typeof m.a !== "string" || typeof m.t !== "string") return 400;
          return m.w && own.watches.size >= config.maxWatches ? 429 : undefined;
        };

        const upgrade = (
          req: Request,
          scope: Scope.Handle,
          bun: Server<Socket>,
        ): Response | null | undefined => {
          const url = new URL(req.url);
          const { path: where, allowed } = now();
          if (url.pathname !== where) return undefined;
          if (![null, new URL(allowed, url).origin].includes(req.headers.get("origin"))) {
            return new Response(null, { status: 403 });
          }

          // Per socket: its request, scope, live watches, this tick's frame, and its steps.
          const own: Socket = {
            req,
            scope,
            gone: new AbortController(),
            watches: new Map(),
            out: [],
            /** Queues one message; the first of a tick schedules the frame. */
            emit(ws, message) {
              if (own.gone.signal.aborted || own.out.push(message) > 1) return;
              // setImmediate, not setTimeout(0): Bun waits at least 1 ms for a timer (measured: +1.1 ms
              // and +11% CPU on a lone call). The answers of one tick still go as one frame.
              setImmediate(() => {
                if (own.gone.signal.aborted) return;
                const frame = JSON.stringify(own.out.splice(0));
                ws.send(frame, frame.length >= compressFrom);
              });
            },
            pusher(ws, i) {
              return (t: string) => own.emit(ws, { i, t });
            },
            /** One message: a stop, or a call or watch that fits. */
            async one(ws, m) {
              if (m.x) return own.watches.get(m.i)?.abort();

              const refused = refusalOf(own, m);
              if (refused) return own.emit(ws, { i: m.i, e: refused });
              const linkedTo = m.w ? undefined : now().directs.get(String(m.a));
              return linkedTo ? own.direct(ws, m, linkedTo) : own.run(ws, m);
            },
            /**
             * A call or a watch, in its own session of the scope. A watch's stop is kept before the
             * first await, so a stop in the same frame finds it.
             */
            async run(ws, m) {
              const { meta, execution } = idOff(Object(m.m));
              // Only a watch has a stop of its own: a call ends with its answer, or with the socket.
              const stop = m.w ? new AbortController() : undefined;
              if (stop) own.watches.set(m.i, stop);
              const left = AbortSignal.any(
                stop ? [stop.signal, own.gone.signal, going.signal] : [own.gone.signal],
              );
              const session = await own.sessionOf(meta, left);
              if (!session) return (own.watches.delete(m.i), own.emit(ws, { i: m.i, e: 503 }));

              const input = { address: String(m.a), text: String(m.t), meta, execution };
              if (!m.w) {
                const reply = await session.run(serve, { input }).finally(() => session.close());
                return own.emit(ws, reply === null ? { i: m.i, e: 404 } : { i: m.i, t: reply });
              }
              const push = own.pusher(ws, m.i);
              const served = () => session.run(serveStream, { input: { ...input, left, push } });
              return own.watch(ws, m, left, served).finally(() => session.close());
            },
            /** A call as one run (ADR 0218), in a session of the socket's request. */
            async direct(ws, m, one) {
              const { meta, execution } = idOff(Object(m.m));
              const asked = one.read(String(m.t), execution);
              if ("reply" in asked) return own.emit(ws, { i: m.i, t: asked.reply });

              const session = await own.sessionOf(meta, own.gone.signal, idOf(execution));
              if (!session) return own.emit(ws, { i: m.i, e: 503 });
              return own.emit(ws, {
                i: m.i,
                t: await runDirect(one, session, asked.input, execution),
              });
            },
            /**
             * A session of the socket's request, or none once the scope closes. Its caller goes on
             * a turn later, so a stop in the same frame as its watch is read first.
             */
            async sessionOf(meta, stop, more = []) {
              try {
                const trace = traceparentOf(meta.traceparent);
                return scope.createSession({
                  trace,
                  tags: [request(req), requestStop(stop), ...more],
                });
              } catch {
                return null;
              }
            },
            /**
             * A watch, until its key ends, its stop, or the socket's end. One stopped while its
             * session opened serves nothing (ADR 0090: an aborted signal starts no body): its key
             * would wait on a `closed` that aborted before it looked.
             */
            async watch(ws, m, left, served) {
              await Promise.resolve(left.aborted || served())
                .then((found) => {
                  // A watch that `close` ended says nothing: its socket's 1001 ends it as link.
                  if (going.signal.aborted) return;
                  own.emit(ws, found ? { i: m.i, end: 1 } : { i: m.i, e: 404 });
                })
                .catch((error) => {
                  log.error("ws stream failed", { address: m.a, cause: String(error) });
                  own.emit(ws, { i: m.i, end: 1 });
                })
                .finally(() => own.watches.delete(m.i));
            },
          };
          return bun.upgrade(req, { data: own }) ? null : new Response(null, { status: 426 });
        };

        /** The bytes POSTs running now. */
        let uploading = 0;

        /**
         * A bytes POST: undefined when it is not one (not this path), else the reply. The guards
         * run in the order of the comment at the top; the body is read only by the implementation.
         */
        const post = async (req: Request, scope: Scope.Handle): Promise<Response | undefined> => {
          const url = new URL(req.url);
          const { path: where, allowed, uploadsAt } = now();
          const address = decodeURIComponent(url.pathname.slice(where.length + 1));
          const limit = uploadsAt.get(address);
          if (req.method !== "POST" || !url.pathname.startsWith(`${where}/`)) return;
          // Attached, a key with no bytes is its HTTP server's call: `serve` asks that next.
          if (!limit && door) return;

          const busy = uploading >= config.maxUploads;
          const origin = new URL(allowed, url).origin;
          const admitted = await scope.run(admit, { input: { req, limit, origin, busy } });
          if (admitted instanceof Response) return admitted;

          const { text, type } = admitted;
          const { meta, execution } = idOff(admitted.meta);
          const stop = AbortSignal.any([req.signal, AbortSignal.timeout(config.uploadDeadline)]);
          const trace = traceparentOf(meta.traceparent);
          const tags = [request(req), requestStop(stop)];
          const session = await Promise.resolve()
            .then(() => scope.createSession({ trace, tags }))
            .catch(() => null);
          if (!session) return new Response(null, { status: 503, headers: refused });

          uploading += 1;
          const body = session.run(bodyOf, { input: { req, max: limit!.max, type, stop } });
          const reply = await session
            .run(serve, { input: { address, text, meta, body, execution } })
            .finally(() => {
              uploading -= 1;
              // An unread body is cancelled; a read one is locked, and its cancel is a no-op.
              void req.body?.cancel().catch(() => undefined);
              return session.close();
            });
          return answerOf(reply, body);
        };

        const websocket: WebSocketHandler<Socket> = {
          maxPayloadLength: config.maxPayload,
          backpressureLimit: config.maxPayload,
          closeOnBackpressureLimit: true,
          idleTimeout: 60,
          sendPings: true,
          perMessageDeflate: true,
          message(ws, frame) {
            const all = Promise.resolve(typeof frame === "string" ? frame : "")
              .then((text) => JSON.parse(text) as Msg[])
              .catch(() => null);
            void all.then((msgs) => {
              const fits =
                Array.isArray(msgs) &&
                msgs.length <= frameMax &&
                msgs.every((m) => Number.isSafeInteger(Object(m).i));
              if (!fits) return ws.close(1008, "bad frame");
              for (const m of msgs) {
                void ws.data
                  .one(ws, m)
                  .catch((error) => log.error("ws message failed", { error: String(error) }));
              }
            });
          },
          close(ws) {
            ws.data.gone.abort(new Error("socket closed"));
          },
        };
        /** The largest body any key takes: `serve` caps the socket handler's body at it. */
        let largest: number | undefined;
        const maxBodyOf = () =>
          (largest ??= Math.max(
            0,
            ...[...now().routes.values()]
              .flatMap((one) => Object.values(one.uploads ?? {}))
              .map((l) => l.max),
          ));
        /** Its own path, and each address below it with a bytes key; alone, every address. */
        const takes = (at: string) => {
          const { path: where, uploadsAt } = now();
          if (at === where || !at.startsWith(`${where}/`)) return at === where;
          return !door || uploadsAt.has(decodeURIComponent(at.slice(where.length + 1)));
        };
        /** The handler `serve` asks: the socket's path, then a bytes POST; else not ours. */
        const fetch = async (req: Request, scope: Scope.Handle, bun: Server<never>) => {
          const upgraded = upgrade(req, scope, bun as never);
          return upgraded === undefined ? post(req, scope) : upgraded;
        };
        /** Ends every watch at `serve`'s close; the calls in flight still answer. */
        const close = () => going.abort();
        return {
          upgrade,
          post,
          fetch,
          takes,
          websocket,
          close,
          get maxBody() {
            return maxBodyOf();
          },
        };
      },
      /** Every run of the scope passes here: one that is not this transport's reads `target` only. */
      run(event): unknown {
        const { target: op, call: invocation } = event;
        if (op !== serve && op !== serveStream) return event.next();

        const own = event.load(held, kept).get()!;
        const input = (invocation?.input ?? invocation?.rawInput) as StreamIn;
        return serveText(own, new Tools(event), op === serve, input);
      },
    },
  });

  return {
    server: server as unknown as Omit<typeof server, never> & {
      (values: ServerConfig): ReturnType<typeof server>;
    },
  };
}

/** The default WebSocket server. */
export const ws = createWs();
