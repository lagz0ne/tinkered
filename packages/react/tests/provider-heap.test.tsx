import { createScope, type Scope } from "@tinkered/core";
import { Activity, useEffect, useLayoutEffect } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { expect, test } from "vitest";
import { render } from "vitest-browser-react";
import { cdp } from "vitest/browser";

import { ScopeProvider, SessionProvider, useScope } from "@/index";

const providers = ["SessionProvider", "ScopeProvider create"];

function provide(provider: string, view: React.ReactElement): React.ReactElement {
  return provider === "SessionProvider" ? (
    <SessionProvider>{view}</SessionProvider>
  ) : (
    <ScopeProvider create={() => createScope()}>{view}</ScopeProvider>
  );
}

/** Returns nothing, so that no caller holds the element: with Preact it holds the mounted tree. */
async function mountOnce(view: React.ReactElement): Promise<void> {
  const screen = await render(view);
  await screen.unmount();
}

test.each(providers)(
  "%s releases its closed handle after unmount without another render",
  async (provider) => {
    const parent = createScope();
    let handle!: WeakRef<Scope.Handle>;
    let closed = false;
    function View(): null {
      const scope = useScope();
      useEffect(() => {
        handle = new WeakRef(scope);
        scope.onClose(() => {
          closed = true;
        });
      }, [scope]);
      return null;
    }
    await mountOnce(
      <ScopeProvider scope={parent}>
        {provide(
          provider,
          <>
            <View />
            <SessionProvider>{null}</SessionProvider>
          </>,
        )}
      </ScopeProvider>,
    );
    await cdp().send("HeapProfiler.collectGarbage");

    try {
      expect(closed).toBe(true);
      expect(handle.deref()).toBeUndefined();
    } finally {
      await parent.close();
    }
  },
);

test.each(providers)(
  "%s gives child effects only a fresh handle when Activity shows the same element again",
  { tags: "react" },
  async (provider) => {
    const parent = createScope();
    const stale: string[] = [];
    let closed: Scope.Handle | undefined;
    let current!: Scope.Handle;
    function View(): null {
      const scope = useScope();
      useLayoutEffect(() => {
        if (scope === closed) stale.push("layout");
      }, [scope]);
      useEffect(() => {
        if (scope === closed) stale.push("effect");
        current = scope;
      }, [scope]);
      return null;
    }
    const stable = provide(provider, <View />);
    const shown = (mode: "visible" | "hidden") => (
      <ScopeProvider scope={parent}>
        <Activity mode={mode}>{stable}</Activity>
      </ScopeProvider>
    );
    const screen = await render(shown("visible"));
    const first = current;
    first.onClose(() => {
      closed = first;
    });

    await screen.rerender(shown("hidden"));
    await expect.poll(() => closed).toBe(first);
    await screen.rerender(shown("visible"));

    try {
      expect(current).not.toBe(first);
      expect(stale).toEqual([]);
    } finally {
      await screen.unmount();
      await parent.close();
    }
  },
);

test(
  "a live provider releases the first factory and session options after new props",
  { tags: "react" },
  async () => {
    const inputs: WeakRef<object>[] = [];
    function tree() {
      const create = () => createScope();
      const options = {};
      inputs.push(new WeakRef(create), new WeakRef(options));
      return (
        <ScopeProvider create={create}>
          <SessionProvider options={options}>{null}</SessionProvider>
        </ScopeProvider>
      );
    }

    const root = createRoot(document.createElement("div"));
    try {
      for (let i = 0; i < 4; i++) flushSync(() => root.render(tree()));
      await cdp().send("HeapProfiler.collectGarbage");
      expect(inputs.slice(0, 2).map((input) => input.deref())).toEqual([undefined, undefined]);
    } finally {
      root.unmount();
    }
  },
);
