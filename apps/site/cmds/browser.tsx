import { RouterProvider } from "@tanstack/react-router";
import { RouterClient } from "@tanstack/react-router/ssr/client";
import { createScope } from "@tinkered/core";
import { ScopeProvider } from "@tinkered/react";
import { createRoot, hydrateRoot } from "react-dom/client";

import { abortReasons } from "~/components/errors";
import { telemetry } from "~/components/telemetry";

import { bench } from "@/bench";
import { stackblitz } from "@/open";
import { play } from "@/play";
import { vendor } from "@/play/vendor";

import { pageCapsules, pageRouter } from "./page";

/** The tab's one root. A real page hide, or a hot swap of this module, closes it. */
const stop = new AbortController();

const app = createScope({
  signal: stop.signal,
  capsules: [
    telemetry.browser({ service: "tinker-site-browser", console }),
    // The sea page opens its own socket, in its own scope.
    ...pageCapsules({ url: `${location.origin}/rpc` }),
    bench({ timer: performance }),
    play({ storage: localStorage, debounce: 250, wasm: vendor["esbuild"] ?? null, inbox: window }),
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

const box = document.getElementById("app")!;

// `$_TSR` is what the server's draw left for the router: each loader's answer.
if ("$_TSR" in window) {
  // The server's HTML stays on screen; React takes it over once the scope is up.
  const ready = await app.ready;
  hydrateRoot(
    box,
    <ScopeProvider scope={ready}>
      <RouterClient router={pageRouter(app)} />
    </ScopeProvider>,
  );
} else {
  createRoot(box).render(
    <ScopeProvider scope={app}>
      <RouterProvider router={pageRouter(app)} />
    </ScopeProvider>,
  );
}
