import { RouterProvider } from "@tanstack/react-router";
import { hydrate } from "@tanstack/react-router/ssr/client";
import { createScope } from "@tinkered/core";
import { ScopeProvider } from "@tinkered/react";
import { options } from "preact";
import { Suspense } from "react";
import { createRoot, hydrateRoot } from "react-dom/client";

import { abortReasons } from "~/components/errors";
import { telemetry } from "~/components/telemetry";

import { stackblitz } from "@/open";
import { play } from "@/play";
import { vendor } from "@/play/vendor";

import { pageCapsules, pageRouter } from "./page";

// Preact draws in a microtask, and starts effects after the next frame. A wait that ends before the
// router's store has its subscriber then draws again and again, and no frame comes: the tab freezes.
// In a task, as React does it, the frame comes and the page hears that the wait is over.
options.debounceRendering = setTimeout;

/** The tab's one root. A real page hide, or a hot swap of this module, closes it. */
const stop = new AbortController();

const app = createScope({
  signal: stop.signal,
  capsules: [
    telemetry.browser({ service: "tinker-site-browser", console }),
    // The sea page opens its own socket, in its own scope.
    ...pageCapsules({ url: `${location.origin}/rpc` }),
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
  // The server's HTML stays on screen until the scope is up and the router has those answers. This
  // is TanStack's `RouterClient`, but it waits before the first draw: Preact cannot wait inside it.
  const router = pageRouter(app);
  const [ready] = await Promise.all([app.ready, hydrate(router)]);
  window.$_TSR?.h();
  hydrateRoot(
    box,
    <ScopeProvider scope={ready}>
      <RouterProvider router={router} />
    </ScopeProvider>,
  );
} else {
  // Preact throws at a wait with no `<Suspense>` above it: here, the start of the scope.
  createRoot(box).render(
    <Suspense>
      <ScopeProvider scope={app}>
        <RouterProvider router={pageRouter(app)} />
      </ScopeProvider>
    </Suspense>,
  );
}
