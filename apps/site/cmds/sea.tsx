import { ws } from "@tinkered/bun/client";
import { createScope } from "@tinkered/core";
import { ScopeProvider } from "@tinkered/react";
import { Suspense } from "react";
import { createRoot } from "react-dom/client";
import { z } from "zod/mini";

import { abortReasons } from "~/components/errors";

import { ocean } from "@/play/starter/ocean";
import { roomName, sea } from "@/sea/contract";
import { tide } from "@/sea/tide";

// The shared sea, one frame of `/live`: the playground's ocean as its main.tsx installs it, plus
// the sea's link and `tide({ room })`. Same view, same engine. The room comes from the link.

const room = z.catch(roomName, "lobby").parse(new URLSearchParams(location.search).get("room"));
const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
const stop = new AbortController();
const water = ocean({ cols: 20, rows: 20, frames: window, still });

const app = createScope({
  signal: stop.signal,
  capsules: [
    ws.client({
      url: `${location.origin.replace(/^http/, "ws")}/rpc`,
      keepAlive: { every: 2000, wait: 2000 },
    }),
    sea.board({ read: ws.client }),
    sea.api({ remote: ws.client }),
    water,
    tide({ room }),
  ],
});

window.addEventListener("pagehide", (event) => {
  if (!event.persisted) stop.abort(abortReasons.closed);
});

createRoot(document.getElementById("root")!).render(
  // Preact throws at a wait with no `<Suspense>` above it: here, the start of the scope.
  <Suspense>
    <ScopeProvider scope={app}>
      <water.View />
    </ScopeProvider>
  </Suspense>,
);
