import { createScope, resource } from "@tinkered/core";
import { Suspense } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { expect, test } from "vite-plus/test";
import { cdp } from "vite-plus/test/browser";

import { ScopeProvider, useResource } from "@/index";

import { deferred } from "./support/deferred";

test.each(["success", "error", "pending", "suspense"])(
  "a mounted query releases its previous value after refetch to %s",
  async (mode) => {
    const scope = createScope();
    const gate = deferred<{ id: number }>();
    let old!: WeakRef<{ id: number }>;
    let refetch!: () => void;
    let fresh = false;
    const item = resource({
      label: "item",
      factory: () => {
        if (!fresh) {
          const value = { id: 1 };
          old = new WeakRef(value);
          return Promise.resolve(value);
        }
        if (mode === "error") throw new Error("offline");
        return mode === "pending" ? gate.promise : { id: 2 };
      },
    });
    function View(): React.ReactElement {
      if (fresh && mode === "suspense") return <p>{useResource(item).id}</p>;
      const query = useResource(item, { suspense: false });
      refetch = query.refetch;
      return <p>{query.data?.id ?? query.status}</p>;
    }
    const page = document.createElement("div");
    const root = createRoot(page);
    const render = () =>
      root.render(
        <ScopeProvider scope={scope}>
          <Suspense fallback="waiting">
            <View />
          </Suspense>
        </ScopeProvider>,
      );

    try {
      flushSync(render);
      await expect.poll(() => page.textContent).toBe("1");
      fresh = true;
      flushSync(refetch);
      flushSync(render);
      await cdp().send("HeapProfiler.collectGarbage");

      expect(page.textContent).toBe(mode === "success" || mode === "suspense" ? "2" : mode);
      expect(old.deref()).toBeUndefined();
    } finally {
      root.unmount();
      gate.resolve({ id: 2 });
      await scope.close();
    }
  },
);
