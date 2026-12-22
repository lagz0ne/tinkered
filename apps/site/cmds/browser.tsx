import { createRouter, RouterProvider } from "@tanstack/react-router";
import { http } from "@tinkered/bun/client";
import { createScope } from "@tinkered/core";
import { ScopeProvider } from "@tinkered/react";
import { createRoot } from "react-dom/client";

import { TinkerError, TinkerNotFound } from "~/base/fallbacks";
import { abortReasons } from "~/components/errors";
import { telemetry } from "~/components/telemetry";

import { bench } from "@/bench";
import { guide } from "@/guide";
import { stackblitz } from "@/open";
import { play } from "@/play";
import { routeTree } from "@/routes";
import { Pending } from "@/shell";

/** The tab's one root. A real page hide, or a hot swap of this module, closes it. */
const stop = new AbortController();

const app = createScope({
  signal: stop.signal,
  capsules: [
    telemetry.browser({ service: "tinker-site-browser", console }),
    // The guide is read by plain POST (ADR 0215): a page of the guide opens no socket.
    // The sea page opens its own socket, in its own scope.
    http.client({ url: `${location.origin}/rpc` }),
    guide.api({ remote: http.client }),
    bench({ timer: performance }),
    play({ storage: localStorage, debounce: 250, wasm: "/esbuild.wasm", inbox: window }),
    stackblitz(),
  ],
});

window.addEventListener("pagehide", (event) => {
  if (!event.persisted) stop.abort(abortReasons.closed);
});

import.meta.hot?.dispose(async () => {
  stop.abort(abortReasons.closed);
  await app.closed;
});

const router = createRouter({
  routeTree,
  context: { scope: app },
  scrollRestoration: true,
  defaultErrorComponent: TinkerError,
  // The shell shows at once; a page whose loader waits shows Pending after a moment.
  defaultPendingComponent: Pending,
  defaultPendingMs: 150,
  defaultNotFoundComponent: TinkerNotFound,
  Wrap: ({ children }) => <ScopeProvider scope={app}>{children}</ScopeProvider>,
});

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}

createRoot(document.getElementById("app")!).render(<RouterProvider router={router} />);
