import {
  createRequestHandler,
  renderSsrHtmlResponse,
  RouterServer,
} from "@tanstack/react-router/ssr/server";
import { serve } from "@tinkered/bun";
import { createScope, operation, transport } from "@tinkered/core";
import { ScopeProvider } from "@tinkered/react";
import { renderToString } from "react-dom/server";

import type { Routes } from "~/components/requests/index.server";

import { pageCapsules, pageRouter } from "./page";
import { preloads, shell } from "./pages";

/**
 * Draws the first screen of a route on the server (TanStack Router's SSR). The page has the tab's
 * own capsules, on a root of its own, and its loaders call this server over rpc, as a tab does.
 * The router sends each loader's answer in the HTML, so the tab does not ask again.
 */
const drawPage = operation({
  label: "page.draw",
  depends: { request: transport.request.required, url: serve.url },
  run: async ({ request, url }, { log }) => {
    const rpc = new URL("/rpc", url.get() ?? request.url).href;
    const scope = createScope({ capsules: pageCapsules({ url: rpc }) });

    try {
      const ready = await scope.ready;
      const answer = createRequestHandler({
        request,
        createRouter: () => pageRouter(scope),
      });
      return await answer(({ router, responseHeaders }) => {
        // Each load asks again, so a deploy reaches the next one.
        responseHeaders.set("cache-control", "no-cache");
        const code = router.state.matches.flatMap((match) => preloads[match.routeId] ?? []);
        const links = code.map((path) => `<link rel="modulepreload" href="${path}">`);

        // The started scope: the draw waits for nothing.
        const html = renderToString(
          <ScopeProvider scope={ready}>
            <RouterServer router={router} />
          </ScopeProvider>,
        );
        // A function, not a string: a `$&` in the page is text, not a pattern.
        const drawn = shell
          // The router writes the doctype itself.
          .replace(/^<!doctype html>/i, "")
          .replace("</head>", () => `${links.join("")}</head>`)
          .replace('<div id="app"></div>', () => `<div id="app">${html}</div>`);

        return renderSsrHtmlResponse({ router, responseHeaders, render: () => drawn });
      });
    } catch (error) {
      // The page still works: the tab draws it, as in dev.
      log.error("page.draw failed", { error: String(error) });
      return new Response(shell, { headers: { "content-type": "text/html; charset=utf-8" } });
    } finally {
      await scope.close();
    }
  },
});

/** The route table's row for pages. In dev no page reaches it: Vite serves it, and the tab draws. */
export const pageRows = { "GET /*": drawPage } satisfies Routes;
