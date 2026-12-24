import { createScope } from "@tinkered/core";
import { ScopeProvider } from "@tinkered/react";
import { createRoot } from "react-dom/client";

import { abortReasons } from "~/components/errors";

import { bench } from "@/bench";
import { BenchPage } from "@/bench/page";

// The benchmark, in the frame of `/bench`. `scripts/bench.ts` builds it with React itself: the
// stores it compares are React stores. The rest of the site draws with Preact.

const stop = new AbortController();
const app = createScope({ signal: stop.signal, capsules: [bench({ timer: performance })] });

window.addEventListener("pagehide", (event) => {
  if (!event.persisted) stop.abort(abortReasons.closed);
});

const scope = await app.ready;

createRoot(document.getElementById("root")!).render(
  <ScopeProvider scope={scope}>
    <BenchPage />
  </ScopeProvider>,
);
