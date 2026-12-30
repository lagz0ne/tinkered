import { http, serve, ws } from "@tinkered/bun";
import { createScope, withRemoteDataServer } from "@tinkered/core";

import { defineMain } from "~/base/main";
import { observeServerPanics } from "~/base/panics.server";
import { health } from "~/components/health";
import { routes } from "~/components/requests/index.server";
import { telemetry } from "~/components/telemetry/index.server";

import { guide } from "@/guide";
import { guideOps, guidePaths, guideRoutes } from "@/guide/ops.server";
import { sea } from "@/sea/contract";
import { seaOps } from "@/sea/ops.server";

import { pageRows } from "./page.server";
import { pages, paths } from "./pages";

/** The env's defaults: the dev port when `PORT` is unset. */
const defaults = { PORT: "4318" };

/** The host starts the server; importing this command opens nothing. */
export default defineMain(async ({ env, args, signal, stdout, stderr, exit }) => {
  if (args.length) {
    stderr.write("Usage: bun cmds/host.ts\n");
    exit(64);
    return { closed: Promise.resolve() };
  }

  // Behind a TLS proxy the request URL is http: calls and tab batches must come from the public
  // origin. Empty (`PUBLIC_ORIGIN=` from a compose file or an env form) counts as unset.
  const origin = env.PUBLIC_ORIGIN || undefined;
  /** A built server sends telemetry from a worker thread; dev and tests keep it on this thread. */
  const sends = {
    service: env.OTEL_SERVICE_NAME,
    tracesUrl: env.VICTORIA_TRACES_URL === undefined ? undefined : new URL(env.VICTORIA_TRACES_URL),
    logsUrl: env.VICTORIA_LOGS_URL === undefined ? undefined : new URL(env.VICTORIA_LOGS_URL),
    console: stdout,
    level: env.LOG_LEVEL === undefined ? undefined : Number(env.LOG_LEVEL),
    history: env.SPAN_HISTORY === undefined ? undefined : Number(env.SPAN_HISTORY),
    origin,
  };
  const sink =
    env.NODE_ENV === "production"
      ? telemetry.thread({ ...sends, worker: new URL("./telemetry-worker.js", import.meta.url) })
      : telemetry.server(sends);

  // One rpc path, two wires (ADR 0215): HTTP owns the path and the routes, and the socket
  // attaches to it. The guide is read over HTTP; the sea stays live on the socket.
  const rpc = http.server({ path: "/rpc", services: [guide.api, sea.board, sea.api], origin });
  const socket = ws.server({ server: rpc });
  const table = routes({
    stop: signal,
    table: {
      "GET /api/health": health,
      "POST /api/telemetry": sink.route,
      ...guideRoutes,
      ...pageRows,
    },
  });
  const app = createScope({
    signal,
    capsules: [
      serve({
        port: Number({ ...defaults, ...env }.PORT),
        pages,
        paths: [...guidePaths, ...paths],
        websocket: socket,
        handlers: [rpc, table],
        development: env.NODE_ENV !== "production",
        stdout,
      }),
      sink,
      // The guide: the server holds the pages; the page asks for them by rpc.
      guide.api({ implement: guideOps }),
      // The shared sea: each room's waves in memory; a press is a call.
      sea.board({ serve: withRemoteDataServer() }),
      sea.api({ implement: seaOps }),
      rpc,
      socket,
      table,
    ],
  });

  const live = await app.ready;
  live.onClose(observeServerPanics(exit.bind(null, 1), app.closed, stderr));
  return app;
});
