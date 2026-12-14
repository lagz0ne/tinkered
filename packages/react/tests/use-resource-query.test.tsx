import type { Resource } from "@tinkered/core";
import { createScope, resource } from "@tinkered/core";
import { Activity, StrictMode, useState } from "react";
import { expect, test } from "vite-plus/test";
import { render } from "vitest-browser-react";

import { ScopeProvider, useResource, type Query } from "@/index";

import { Catch } from "./support/boundary";
import { deferred } from "./support/deferred";

function Local<T>({ handle }: { handle: Resource.Handle<T> }): React.ReactElement {
  const q = useResource(handle, { suspense: false });
  return (
    <div>
      <button type="button" onClick={() => q.refetch()}>
        refetch
      </button>
      <p>status:{q.status}</p>
      <p>data:{q.status === "success" ? String(q.data) : "-"}</p>
      <p>error:{q.status === "error" ? String(q.error) : "-"}</p>
    </div>
  );
}

test("suspense:false renders pending then success without a Suspense boundary", async () => {
  const scope = createScope();
  const gate = deferred<number>();
  const slow = resource({ label: "slow", factory: () => gate.promise });

  const screen = await render(
    <ScopeProvider scope={scope}>
      <Local handle={slow} />
    </ScopeProvider>,
  );

  await expect.element(screen.getByText("status:pending")).toBeVisible();
  gate.resolve(42);
  await expect.element(screen.getByText("status:success")).toBeVisible();
  await expect.element(screen.getByText("data:42")).toBeVisible();

  await scope.close();
});

function Flags<T>({
  label,
  handle,
}: {
  label: string;
  handle: Resource.Handle<T>;
}): React.ReactElement {
  const q = useResource(handle, { suspense: false });
  const flags = [q.isPending, q.isSuccess, q.isError].map(Number).join("");
  return (
    <p>
      {label}:{flags}
    </p>
  );
}

test("a query reports its status through one flag at a time", async () => {
  const scope = createScope();
  const gate = deferred<number>();
  const slow = resource({ label: "slow-flags", factory: () => gate.promise });
  const fail = resource({ label: "fail-flags", factory: () => Promise.reject(new Error("nope")) });

  const screen = await render(
    <ScopeProvider scope={scope}>
      <Flags label="slow" handle={slow} />
      <Flags label="fail" handle={fail} />
    </ScopeProvider>,
  );

  await expect.element(screen.getByText("slow:100")).toBeVisible();
  await expect.element(screen.getByText("fail:001")).toBeVisible();
  gate.resolve(1);
  await expect.element(screen.getByText("slow:010")).toBeVisible();

  await scope.close();
});

test("a refetch drops the settled build: pending shows, never stale data", async () => {
  const scope = createScope();
  const gateA = deferred<number>();
  const gateB = deferred<number>();
  let build = 0;
  const raced = resource({
    label: "raced-query",
    factory: () => {
      build += 1;
      return build === 1 ? gateA.promise : gateB.promise;
    },
  });

  const screen = await render(
    <ScopeProvider scope={scope}>
      <Local handle={raced} />
    </ScopeProvider>,
  );

  await expect.element(screen.getByText("status:pending")).toBeVisible();
  gateA.resolve(1);
  await expect.element(screen.getByText("data:1")).toBeVisible();
  await screen.getByRole("button", { name: "refetch" }).click();
  await expect.element(screen.getByText("status:pending")).toBeVisible();
  await expect.element(screen.getByText("data:-")).toBeVisible();
  gateB.resolve(2);
  await expect.element(screen.getByText("data:2")).toBeVisible();

  await scope.close();
});

test("suspense:false reports a synchronous build as success at once", async () => {
  const scope = createScope();
  const quick = resource({ label: "quick", factory: () => 7 });

  const screen = await render(
    <ScopeProvider scope={scope}>
      <Local handle={quick} />
    </ScopeProvider>,
  );

  await expect.element(screen.getByText("status:success")).toBeVisible();
  await expect.element(screen.getByText("data:7")).toBeVisible();

  await scope.close();
});

test("suspense:false reports a synchronous failure locally and refetches it", async () => {
  const scope = createScope();
  let failing = true;
  const flaky = resource({
    label: "sync-flaky",
    factory: () => {
      if (failing) throw new Error("sync failure");
      return 7;
    },
  });
  const screen = await render(
    <ScopeProvider scope={scope}>
      <Catch fallback={() => <p>boundary</p>}>
        <Local handle={flaky} />
      </Catch>
    </ScopeProvider>,
  );

  await expect.element(screen.getByText("status:error")).toBeVisible();
  failing = false;
  await screen.getByRole("button", { name: "refetch" }).click();
  await expect.element(screen.getByText("data:7")).toBeVisible();
  await scope.close();
});

test("a refetch after switching handles rebuilds the current one fresh", async () => {
  const scope = createScope();
  let builds = 0;
  const mk = (label: string): Resource.Handle<Promise<number>> =>
    resource({ label, factory: () => Promise.resolve((builds += 1)) });
  const one = mk("rh-one");
  const two = mk("rh-two");

  function Switcher(): React.ReactElement {
    const [handle, setHandle] = useState(one);
    return (
      <div>
        <button type="button" onClick={() => setHandle(two)}>
          switch
        </button>
        <Local handle={handle} />
      </div>
    );
  }

  const screen = await render(
    <ScopeProvider scope={scope}>
      <Switcher />
    </ScopeProvider>,
  );

  await expect.element(screen.getByText("data:1")).toBeVisible();
  await screen.getByRole("button", { name: "switch" }).click();
  await expect.element(screen.getByText("data:2")).toBeVisible();
  await screen.getByRole("button", { name: "refetch" }).click();
  await expect.element(screen.getByText("data:3")).toBeVisible();
  expect(builds).toBe(3);

  await scope.close();
});

test("a second refetch builds a third generation", async () => {
  const scope = createScope();
  let builds = 0;
  const counted = resource({
    label: "counted-refetch",
    factory: () => Promise.resolve((builds += 1)),
  });

  const screen = await render(
    <ScopeProvider scope={scope}>
      <Local handle={counted} />
    </ScopeProvider>,
  );

  await expect.element(screen.getByText("status:success")).toBeVisible();
  await expect.element(screen.getByText("data:1")).toBeVisible();
  await screen.getByRole("button", { name: "refetch" }).click();
  await expect.element(screen.getByText("data:2")).toBeVisible();
  await screen.getByRole("button", { name: "refetch" }).click();
  await expect.element(screen.getByText("data:3")).toBeVisible();
  expect(builds).toBe(3);

  await scope.close();
});

test("suspense:false keeps a failed build in error (no boundary) and refetch builds a fresh generation", async () => {
  const scope = createScope();
  let builds = 0;
  const flaky = resource({
    label: "flaky",
    factory: () => {
      builds += 1;
      return builds === 1 ? Promise.reject(new Error("first-fail")) : Promise.resolve(builds);
    },
  });

  const screen = await render(
    <ScopeProvider scope={scope}>
      <Catch fallback={() => <p>boundary</p>}>
        <Local handle={flaky} />
      </Catch>
    </ScopeProvider>,
  );

  await expect.element(screen.getByText("status:error")).toBeVisible();
  await expect.element(screen.getByText("error:Error: first-fail")).toBeVisible();
  await expect.element(screen.getByText("boundary")).not.toBeInTheDocument();

  await screen.getByRole("button", { name: "refetch" }).click();
  await expect.element(screen.getByText("status:success")).toBeVisible();
  await expect.element(screen.getByText("data:2")).toBeVisible();
  expect(builds).toBe(2);

  await scope.close();
});

test("a parent render keeps the local query handle when its state did not change", async () => {
  const scope = createScope();
  const answer = resource({ label: "stable-query", factory: () => 42 });
  const seen: { query?: Query.Handle<number> } = {};

  function View(): React.ReactElement {
    seen.query = useResource(answer, { suspense: false });
    return <p>{seen.query.data}</p>;
  }

  const screen = await render(
    <ScopeProvider scope={scope}>
      <View />
    </ScopeProvider>,
  );

  const first = seen.query;
  await screen.rerender(
    <ScopeProvider scope={scope}>
      <View />
    </ScopeProvider>,
  );

  expect(seen.query).toBe(first);
  expect((await scope.close({ graceful: true })).status).toBe("success");
});

test("an async query with no value leaves pending when it succeeds", async () => {
  const scope = createScope();
  const gate = deferred<void>();
  const empty = resource({ label: "empty-query", factory: () => gate.promise });
  try {
    const screen = await render(
      <ScopeProvider scope={scope}>
        <Local handle={empty} />
      </ScopeProvider>,
    );
    await expect.element(screen.getByText("status:pending")).toBeVisible();
    gate.resolve();
    await expect.element(screen.getByText("status:success")).toBeVisible();
  } finally {
    gate.resolve();
    expect((await scope.close({ graceful: true })).status).toBe("success");
  }
});

function Marker({ handle }: { handle: Resource.Handle<Promise<number>> }): React.ReactElement {
  return <p>marker:{useResource(handle, { suspense: false }).status}</p>;
}

test("a hidden query and a late reader both see the shared failure", async () => {
  const scope = createScope();
  const gate = deferred<number>();
  const slow = resource({ label: "shared-query", factory: () => gate.promise });
  const view = <Local handle={slow} />;
  const tree = (mode: "visible" | "hidden", joined: boolean) => (
    <StrictMode>
      <ScopeProvider scope={scope}>
        <Activity mode={mode}>{view}</Activity>
        <Flags label="live" handle={slow} />
        {joined && <Marker handle={slow} />}
      </ScopeProvider>
    </StrictMode>
  );
  const screen = await render(tree("visible", false));
  await screen.rerender(tree("hidden", true));

  gate.reject(new Error("offline"));
  await expect.element(screen.getByText("live:001")).toBeVisible();
  await expect.element(screen.getByText("marker:error")).toBeVisible();
  await screen.rerender(tree("visible", true));

  await expect.element(screen.getByText("error:Error: offline")).toBeVisible();
  await scope.close();
});

test("builds dropped by refetch that settle after the newest one never replace its result", async () => {
  const scope = createScope();
  const gates = [deferred<number>(), deferred<number>(), deferred<number>()];
  let builds = 0;
  const raced = resource({ label: "late-query", factory: () => gates[builds++]!.promise });
  const markerGate = deferred<number>();
  const marker = resource({ label: "late-marker", factory: () => markerGate.promise });
  const screen = await render(
    <ScopeProvider scope={scope}>
      <Local handle={raced} />
      <Marker handle={marker} />
    </ScopeProvider>,
  );
  await screen.getByRole("button", { name: "refetch" }).click();
  await expect.poll(() => builds).toBe(2);
  await screen.getByRole("button", { name: "refetch" }).click();
  await expect.poll(() => builds).toBe(3);
  gates[2]!.resolve(3);
  await expect.element(screen.getByText("data:3")).toBeVisible();

  gates[0]!.resolve(1);
  gates[1]!.reject(new Error("dropped"));
  markerGate.resolve(0);

  await expect.element(screen.getByText("marker:success")).toBeVisible();
  await expect.element(screen.getByText("status:success")).toBeVisible();
  await expect.element(screen.getByText("data:3")).toBeVisible();
  await scope.close();
});
