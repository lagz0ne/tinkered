import { keyedResource, createScope, resource, tag } from "@tinkered/core";
import { Suspense } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { expect, test } from "vitest";
import { cdp } from "vitest/browser";

import { ScopeProvider, useData, useResource } from "@/index";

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

test(
  "a suspended view that never subscribed can release its keyed build",
  { tags: "react" },
  async () => {
    const scope = createScope();
    const gate = deferred<number>();
    const route = resource({ label: "route", factory: () => gate.promise });
    const key = tag<number>({ label: "id" });
    const ends: number[] = [];

    const item = keyedResource({
      label: "row",
      config: { id: key.required },
      factory: (_, { config, defer }) => {
        defer(() => void ends.push(config.id));
        return config.id;
      },
    });

    function View({ id }: { id: number }) {
      const value = useData(item({ id }));
      if (id) useResource(route);
      return <p>{value}</p>;
    }

    const root = createRoot(document.createElement("div"));
    const render = (id: number) =>
      flushSync(() =>
        root.render(
          <ScopeProvider scope={scope}>
            <View id={0} />
            <Suspense fallback={null}>
              <View key={id} id={id} />
            </Suspense>
          </ScopeProvider>,
        ),
      );
    try {
      render(1);
      render(2);
      await expect
        .poll(async () => {
          await cdp().send("HeapProfiler.collectGarbage");
          return ends.includes(1);
        })
        .toBe(true);
      expect(ends).not.toContain(0);
    } finally {
      root.unmount();
      gate.resolve(1);
      await scope.close();
    }
    expect(ends.toSorted((a, b) => a - b)).toEqual([0, 1, 2]);
  },
);
