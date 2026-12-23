import { createRouter } from "@tanstack/react-router";
import { http } from "@tinkered/bun/client";
import type { Scope } from "@tinkered/core";

import { TinkerError, TinkerNotFound } from "~/base/fallbacks";

import { guide } from "@/guide";
import { routeTree } from "@/routeTree.gen";
import { Pending } from "@/shell";

// The page, as both sides build it: the tab (`browser.tsx`) and the server's draw of the first
// screen (`page.server.tsx`). React keeps the server's HTML only when both draw the same.

/** What a drawn page needs. The guide is read by plain POST (ADR 0215): it opens no socket. */
export const pageCapsules = (rpc: Parameters<typeof http.client>[0]) => [
  http.client(rpc),
  guide.api({ remote: http.client }),
];

/** Each side puts its own `ScopeProvider` around it: only the root that made a scope hands it on. */
export const pageRouter = (scope: Scope.Starting) =>
  createRouter({
    routeTree,
    context: { scope },
    scrollRestoration: true,
    // A link fetches its route's code and loader on hover or focus, before the click.
    defaultPreload: "intent",
    defaultErrorComponent: TinkerError,
    // The shell shows at once; a page whose loader waits shows Pending after a moment.
    defaultPendingComponent: Pending,
    defaultPendingMs: 150,
    // The page shows as soon as it can: the router would keep Pending on screen for 500 ms.
    defaultPendingMinMs: 0,
    defaultNotFoundComponent: TinkerNotFound,
  });

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof pageRouter>;
  }
}
