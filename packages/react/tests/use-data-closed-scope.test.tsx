import { keyedResource, keyedData, createScope, data, resource, tag } from "@tinkered/core";
import type { Scope } from "@tinkered/core";
import { StrictMode, Suspense, useLayoutEffect } from "react";
import { expect, test } from "vitest";
import { render } from "vitest-browser-react";
import { cdp } from "vitest/browser";

import { ScopeProvider, useData } from "@/index";

import { deferred } from "./support/deferred";

const count = data({ label: "closed.count", initial: 1 });

function Count(): React.ReactElement {
  return <p>{`count:${useData(count)}`}</p>;
}

function Doubled(): React.ReactElement {
  return <p>{`doubled:${useData(count, (n) => n * 2)}`}</p>;
}

type Task = { project: string; id: string };

const tasks = keyedData({
  label: "closed.tasks",
  mode: "keyed",
  key: (t: Task) => ({ project: t.project, id: t.id }),
});

function Panel(props: { project: string }): React.ReactElement {
  const list = useData(tasks.where({ project: props.project }));
  return <p>{`${props.project}:${list.map((t) => t.id).join()}`}</p>;
}

const viewer = tag<string>({ label: "closed.viewer" });

const counted = keyedResource({
  label: "closed.counted",
  config: { viewer: viewer.required },
  depends: (c) => ({ rows: tasks.where({ project: c.viewer }) }),
  factory: ({ rows }) => ({ size: rows.get().length }),
});

function Size(props: { project: string }): React.ReactElement {
  return <p>{`size:${useData(counted({ viewer: props.project })).size}`}</p>;
}

/** Collects each error that reaches the page, as React reports an uncaught render error, and
 * keeps it from failing the run. `stop` removes the listener. */
function collectPageErrors(): { errors: unknown[]; stop: () => void } {
  const errors: unknown[] = [];
  const receive = (event: ErrorEvent): void => {
    errors.push(event.error);
    event.preventDefault();
  };
  window.addEventListener("error", receive, true);
  return { errors, stop: () => window.removeEventListener("error", receive, true) };
}

/** A sibling that closes `scope` in its layout effect: after React commits, before the passive
 * effects where `useData` subscribes. `closing` receives the close. */
function closerOf(scope: Scope.Handle, closing: Promise<Scope.Result>[]): () => null {
  return function Closer(): null {
    useLayoutEffect(() => {
      closing.push(scope.close({ graceful: true }));
    }, []);
    return null;
  };
}

test(
  "useData releases the old value when a view unmounts during its first suspended render",
  { tags: "react" },
  async () => {
    const scope = createScope();
    const cell = data({ label: "row", initial: { id: 0 } });
    const controller = scope.controller(cell);
    controller.set({ id: 1 });
    const gate = deferred<void>();
    let old!: WeakRef<{ id: number }>;
    function View(): null {
      old = new WeakRef(useData(cell));
      throw gate.promise;
    }
    const screen = await render(
      <StrictMode>
        <ScopeProvider scope={scope}>
          <Suspense fallback="waiting">
            <View />
          </Suspense>
        </ScopeProvider>
      </StrictMode>,
    );

    await expect.element(screen.getByText("waiting")).toBeVisible();
    await screen.unmount();
    controller.set({ id: 2 });
    await cdp().send("HeapProfiler.collectGarbage");

    try {
      expect(old.deref()).toBeUndefined();
    } finally {
      gate.resolve();
      await scope.close();
    }
  },
);

test("a scope that closes before useData subscribes reports no error", async () => {
  const scope = createScope();
  const page = collectPageErrors();
  const closing: Promise<Scope.Result>[] = [];
  const Closer = closerOf(scope, closing);

  try {
    const screen = await render(
      <ScopeProvider scope={scope}>
        <Count />
        <Doubled />
        <Closer />
      </ScopeProvider>,
    );
    await expect.element(screen.getByText("count:1")).toBeVisible();
    await expect.element(screen.getByText("doubled:2")).toBeVisible();
  } finally {
    page.stop();
  }

  expect(page.errors).toEqual([]);
  expect((await closing[0])?.status).toBe("success");
});

test("useData keeps each written value when the scope closes before it subscribes", async () => {
  const scope = createScope();
  scope.controller(count).set(2);
  scope.controller(tasks).set({ project: "p1", id: "a" });
  const page = collectPageErrors();
  const closing: Promise<Scope.Result>[] = [];
  const Closer = closerOf(scope, closing);

  try {
    const screen = await render(
      <ScopeProvider scope={scope}>
        <Count />
        <Doubled />
        <Panel project="p1" />
        <Closer />
      </ScopeProvider>,
    );
    await expect.element(screen.getByText("count:2")).toBeVisible();
    await expect.element(screen.getByText("doubled:4")).toBeVisible();
    await expect.element(screen.getByText("p1:a")).toBeVisible();
  } finally {
    page.stop();
  }

  expect(page.errors).toEqual([]);
  expect((await closing[0])?.status).toBe("success");
});

test("a replacement reader keeps the written value when the last reader leaves during close", async () => {
  const scope = createScope();
  scope.controller(count).set(2);
  const closing: Promise<Scope.Result>[] = [];
  const Closer = closerOf(scope, closing);
  const screen = await render(
    <StrictMode>
      <ScopeProvider scope={scope}>
        <Count key="first" />
      </ScopeProvider>
    </StrictMode>,
  );

  await screen.rerender(
    <StrictMode>
      <ScopeProvider scope={scope}>
        <Count key="next" />
        <Closer />
      </ScopeProvider>
    </StrictMode>,
  );

  await expect.element(screen.getByText("count:2")).toBeVisible();
  expect((await closing[0])?.status).toBe("success");
});

test("a where read keeps its value when its keyed cell already has a watcher at the close", async () => {
  const scope = createScope();
  scope.controller(tasks).set({ project: "p1", id: "a" });
  scope.controller(tasks).set({ project: "p2", id: "b" });
  const page = collectPageErrors();
  const closing: Promise<Scope.Result>[] = [];
  const Closer = closerOf(scope, closing);

  try {
    const screen = await render(
      <ScopeProvider scope={scope}>
        <Panel project="p1" />
      </ScopeProvider>,
    );
    await screen.rerender(
      <ScopeProvider scope={scope}>
        <Panel project="p1" />
        <Panel project="p2" />
        <Closer />
      </ScopeProvider>,
    );
    await expect.element(screen.getByText("p1:a")).toBeVisible();
    await expect.element(screen.getByText("p2:b")).toBeVisible();
  } finally {
    page.stop();
  }

  expect(page.errors).toEqual([]);
  expect((await closing[0])?.status).toBe("success");
});

test("a keyed resource read keeps its value when another reader holds its entry at the close", async () => {
  const scope = createScope();
  scope.controller(tasks).set({ project: "p1", id: "a" });
  const page = collectPageErrors();
  const closing: Promise<Scope.Result>[] = [];
  const Closer = closerOf(scope, closing);

  try {
    const screen = await render(
      <ScopeProvider scope={scope}>
        <Size project="p1" />
      </ScopeProvider>,
    );
    await screen.rerender(
      <ScopeProvider scope={scope}>
        <Size project="p1" />
        <Size project="p1" />
        <Closer />
      </ScopeProvider>,
    );
    await expect.element(screen.getByText("size:1").nth(1)).toBeVisible();
  } finally {
    page.stop();
  }

  expect(page.errors).toEqual([]);
  expect((await closing[0])?.status).toBe("success");
});
