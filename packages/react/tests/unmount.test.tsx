import { createScope, data, resource } from "@tinkered/core";
import { StrictMode } from "react";
import { expect, test } from "vite-plus/test";
import { cdp } from "vite-plus/test/browser";
import { render } from "vitest-browser-react";

import { ScopeProvider, useData, useResource, type Query } from "@/index";

import { deferred } from "./support/deferred";

test("a pending query releases its handle when its view unmounts", async () => {
  const scope = createScope();
  const gate = deferred<number>();
  const slow = resource({ label: "shared", factory: () => gate.promise });
  let pending!: WeakRef<Query.Handle<number>>;
  function View(): null {
    pending = new WeakRef(useResource(slow, { suspense: false }));
    return null;
  }
  const screen = await render(
    <StrictMode>
      <ScopeProvider scope={scope}>
        <View />
      </ScopeProvider>
    </StrictMode>,
  );

  await screen.unmount();
  await cdp().send("HeapProfiler.collectGarbage");

  try {
    expect(pending.deref()).toBeUndefined();
  } finally {
    gate.resolve(1);
    await scope.close();
  }
});

test("a raw cell releases its old value after the last view unmounts", async () => {
  const scope = createScope();
  const cell = data({ label: "row", initial: { id: 0 } });
  const controller = scope.controller(cell);
  controller.set({ id: 1 });
  const old = new WeakRef(controller.get());
  function View(): null {
    useData(cell);
    return null;
  }
  const screen = await render(
    <StrictMode>
      <ScopeProvider scope={scope}>
        <View />
        <View />
      </ScopeProvider>
    </StrictMode>,
  );

  await screen.unmount();
  controller.set({ id: 2 });
  controller.watch(() => undefined)();
  await cdp().send("HeapProfiler.collectGarbage");

  try {
    expect(old.deref()).toBeUndefined();
  } finally {
    await scope.close();
  }
});
