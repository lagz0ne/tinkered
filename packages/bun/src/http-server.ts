import { capsule, data, operation, tag, transport } from "@tinkered/core";
import type { Scope } from "@tinkered/core";

import { coding, given, json, serveText } from "./codec";
import type { Held, StreamIn, TextIn, TextServe, TextStream } from "./codec";
import { directsOf, linked } from "./direct";
import type { Direct, Linked } from "./direct";
import { isWatch, overHttp } from "./over-http";
import type { Handler } from "./serve";
import { Tools } from "./tools";

const { kept, protocol } = transport;

type Codec = transport.Codec;
type Service = transport.Service;

// The rpc server over HTTP (ADR 0215): calls as POST, watches as SSE, for `http.client`. It owns
// the path and the route table. The socket attaches to it, as the `ws` package's
// `new WebSocketServer({ server })` and Vite's `server.hmr.server` attach to an HTTP server:
//
//   const rpc = http.server({ path: "/rpc", services });
//   serve({ websocket: ws.server({ server: rpc }), handlers: [rpc] });
//
// A guest-only app installs `http.server` alone. The wire and its guards: `over-http.ts`.

type ServerConfig = {
  path: string;
  services: readonly Service[];
  codec?: Codec;
  origin?: string | null;
  maxBody?: number;
  strict?: boolean;
  /** The app's `tinker.linked.ts`: each address it lists is one run (ADR 0218). */
  linked?: Linked | null;
};

/** What the server's start gives: a `serve` handler, and the table a socket attaches to. */
export type HttpDoor = Handler;

/** What a socket attached to this server reads: its path, route table, codec and origin. */
export type HttpTable = Held & {
  path: string;
  origin: string;
  directs: ReadonlyMap<string, Direct>;
};

/** Makes one HTTP rpc server. */
export function createHttp() {
  const path = tag<string>({ label: "http.path" });
  const codec = tag<Codec>({ label: "http.codec", default: json });
  const services = tag<readonly Service[]>({ label: "http.services" }).required;
  const strict = tag<boolean>({ label: "http.strict", default: true });
  /** The public origin a request comes from; unset, the request URL's own (see ws.server). */
  const origin = tag<string | null>({ label: "http.origin", default: null });
  /** The largest body, the value's text, in bytes (1 MiB). */
  const maxBody = tag<number>({ label: "http.maxBody", default: 1_048_576 });

  const serve = operation({
    label: "http.serve",
    input: given<TextIn>(),
    run: (): Promise<string | null> => {
      throw new Error("http: no server here");
    },
  }) as TextServe;

  const serveStream = operation({
    label: "http.serveStream",
    input: given<StreamIn>(),
    run: (): Promise<boolean> => {
      throw new Error("http: no server here");
    },
  }) as TextStream;

  const held = data<Held | null>({ label: "transport.server", initial: null });
  /** Exported: a socket attached to this server reads it (ADR 0215). Set at start. */
  const table = data<HttpTable | null>({ label: "http.table", initial: null });

  const server = capsule({
    label: "http.server",
    govern: { serve, serveStream },
    config: { path: path.required, origin, codec, services, strict, maxBody, linked },
    exports: { table },
    hooks: {
      async start({ config, load, next, raise, log }): Promise<HttpDoor> {
        const allowed = config.origin === null ? "" : String(URL.parse(config.origin)?.origin);
        if (!/^(https?:\/\/|$)/.test(allowed)) {
          raise("MissingConfig", { label: "http.server", key: "origin" });
        }
        const p = await load(protocol, kept);
        const routes = p.routesOf(config.services, raise as never, log, config.strict);
        const own = { side: { routes }, codec: config.codec, protocol: p };
        load(held, kept).set(own);
        await next();
        const directs = directsOf(
          config.linked,
          routes,
          coding(config.codec, "server", { log }),
          log,
          (one) => one.plainRuns && load(one.plainRuns, kept).get(),
        );
        load(table, kept).set({ ...own, path: config.path, origin: allowed, directs });

        /** Aborts at `serve`'s close: each watch ends, and its stream is cut (a `link` fault). */
        const going = new AbortController();
        const plain = overHttp({
          serve,
          serveStream,
          going: going.signal,
          log,
        });
        const under = `${config.path}/`;
        const isOwn = (from: string, url: string) => from === new URL(allowed, url).origin;

        /** How an address answers; `max` when no one held the body to it yet. */
        const replyOf = (address: string) => {
          const one = directs.get(address);
          return (req: Request, scope: Scope.Handle, max?: number) => {
            // Bytes go on the socket server's own POST: none is taken here.
            if (req.headers.has("x-input")) return new Response(null, { status: 404 });
            return one && !isWatch(req)
              ? plain.direct(req, scope, one, isOwn, max)
              : plain.full(req, scope, address, isOwn, max);
          };
        };
        const fetch = async (req: Request, scope: Scope.Handle) => {
          const url = new URL(req.url);
          if (req.method !== "POST" || !url.pathname.startsWith(under)) return;
          const address = decodeURIComponent(url.pathname.slice(under.length));
          return replyOf(address)(req, scope, config.maxBody);
        };
        /** Each address with a plain name: Bun reads `:` and `*` in a route as a pattern. */
        const posts = () =>
          Object.fromEntries(
            [...routes.keys()]
              .filter((address) => /^[\w.~-]+$/.test(address))
              .map((address) => [under + address, replyOf(address)]),
          );

        /** Ends every watch at `serve`'s close; the calls in flight still answer. */
        const close = () => going.abort();
        return { fetch, posts, close, maxBody: config.maxBody };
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

/** The default HTTP rpc server. */
export const http = createHttp();
