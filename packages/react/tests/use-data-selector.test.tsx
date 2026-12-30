import { keyedData, capsule, createScope, data, withCapsules } from "@tinkered/core";
import { Suspense, useState } from "react";
import { expect, test } from "vitest";
import { render } from "vitest-browser-react";

import { ScopeProvider, useData } from "@/index";

import { deferred } from "./support/deferred";

const box = data({ label: "box", initial: { a: 1, b: 1 } });

function SliceA({ onRender }: { onRender: () => void }): React.ReactElement {
  const a = useData(box, (v) => v.a);
  onRender();
  return <p>a:{a}</p>;
}

function SliceB(): React.ReactElement {
  return <p>b:{useData(box, (v) => v.b)}</p>;
}

const pickA = (v: { a: number; b: number }): { a: number } => ({ a: v.a });

function SliceStable({ onSeen }: { onSeen: (slice: object) => void }): React.ReactElement {
  const slice = useData(box, pickA);
  onSeen(slice);
  return <p>sa:{slice.a}</p>;
}

function SliceObj({ onRender }: { onRender: () => void }): React.ReactElement {
  const slice = useData(
    box,
    (v) => ({ a: v.a }),
    (x, y) => x.a === y.a,
  );
  onRender();
  return <p>obj-a:{slice.a}</p>;
}

const sbox = data({ label: "sbox", initial: { a: 1, b: 1 } });
const pickS = (v: { a: number; b: number }): { a: number } => ({ a: v.a });

function SliceOpts({ onRender }: { onRender: () => void }): React.ReactElement {
  const [slice] = useData(sbox, pickS, { isEqual: (x, y) => x.a === y.a, writable: true });
  onRender();
  return <p>opts-a:{slice.a}</p>;
}

test("a selector with an options object applies its isEqual", async () => {
  const scope = createScope();
  scope.controller(sbox).set({ a: 1, b: 1 });
  let renders = 0;

  const screen = await render(
    <ScopeProvider scope={scope}>
      <SliceOpts
        onRender={() => {
          renders += 1;
        }}
      />
    </ScopeProvider>,
  );

  await expect.element(screen.getByText("opts-a:1")).toBeVisible();
  const afterMount = renders;

  scope.controller(sbox).update((v) => ({ ...v, b: 5 }));
  await expect.element(screen.getByText("opts-a:1")).toBeVisible();
  expect(renders).toBe(afterMount);

  scope.controller(sbox).update((v) => ({ ...v, a: 2 }));
  await expect.element(screen.getByText("opts-a:2")).toBeVisible();
  expect(renders).toBeGreaterThan(afterMount);

  await scope.close();
});

function AlwaysEqual({ onRender }: { onRender: () => void }): React.ReactElement {
  const [value] = useData(sbox, { isEqual: () => true, writable: true });
  onRender();
  return <p>ae-a:{value.a}</p>;
}

test("an isEqual of always-true never re-renders on cell updates", async () => {
  const scope = createScope();
  scope.controller(sbox).set({ a: 1, b: 1 });
  let renders = 0;

  const screen = await render(
    <ScopeProvider scope={scope}>
      <AlwaysEqual
        onRender={() => {
          renders += 1;
        }}
      />
    </ScopeProvider>,
  );

  await expect.element(screen.getByText("ae-a:1")).toBeVisible();
  const afterMount = renders;

  scope.controller(sbox).update((v) => ({ ...v, a: 2 }));
  await expect.element(screen.getByText("ae-a:1")).toBeVisible();
  expect(renders).toBe(afterMount);

  await scope.close();
});

test("useData with only isEqual reads the raw value", async () => {
  const scope = createScope();
  const count = data({ label: "count-eq", initial: 4 });

  function Raw(): React.ReactElement {
    const [value] = useData(count, { isEqual: Object.is, writable: true });
    return <p>raw:{value}</p>;
  }

  const screen = await render(
    <ScopeProvider scope={scope}>
      <Raw />
    </ScopeProvider>,
  );

  await expect.element(screen.getByText("raw:4")).toBeVisible();
  scope.controller(count).set(9);
  await expect.element(screen.getByText("raw:9")).toBeVisible();

  await scope.close();
});

test("a selector starts fresh after a raw read and follows later changes", async () => {
  const scope = createScope();
  const sameParity = (x: { a: number }, y: { a: number }) => x.a % 2 === y.a % 2;
  function View({ raw }: { raw: boolean }): React.ReactElement {
    const value = raw ? useData(box).b : useData(box, pickA, sameParity).a;
    return <p>value:{value}</p>;
  }
  const view = (raw: boolean) => (
    <ScopeProvider scope={scope}>
      <View raw={raw} />
    </ScopeProvider>
  );
  const screen = await render(view(false));

  await screen.rerender(view(true));
  scope.controller(box).set({ a: 3, b: 9 });
  await expect.element(screen.getByText("value:9")).toBeVisible();
  await screen.rerender(view(false));

  await expect.element(screen.getByText("value:3")).toBeVisible();
  scope.controller(box).set({ a: 4, b: 9 });
  await expect.element(screen.getByText("value:4")).toBeVisible();
  await scope.close();
});

test(
  "a suspended raw read leaves the current selector's slice intact",
  { tags: "react" },
  async () => {
    const scope = createScope();
    const gate = deferred<void>();
    function View({ raw }: { raw: boolean }): React.ReactElement {
      const value = raw ? useData(box) : useData(box, pickA, alwaysTrue);
      if (raw) throw gate.promise;
      return <p>kept:{value.a}</p>;
    }
    const view = (raw: boolean) => (
      <ScopeProvider scope={scope}>
        <Suspense fallback="waiting">
          <View raw={raw} />
        </Suspense>
      </ScopeProvider>
    );
    const screen = await render(view(false));

    scope.controller(box).set({ a: 2, b: 1 });
    await screen.rerender(view(true));
    await expect.element(screen.getByText("waiting")).toBeVisible();
    await screen.rerender(view(false));

    await expect.element(screen.getByText("kept:1")).toBeVisible();
    gate.resolve();
    await scope.close();
  },
);

test("re-renders only when the selected slice changes", async () => {
  const scope = createScope();
  let renders = 0;

  const screen = await render(
    <ScopeProvider scope={scope}>
      <SliceA
        onRender={() => {
          renders += 1;
        }}
      />
      <SliceB />
    </ScopeProvider>,
  );

  await expect.element(screen.getByText("a:1")).toBeVisible();
  await expect.element(screen.getByText("b:1")).toBeVisible();
  const afterMount = renders;

  scope.controller(box).update((v) => ({ ...v, b: 2 }));
  await expect.element(screen.getByText("b:2")).toBeVisible();
  expect(renders).toBe(afterMount);

  scope.controller(box).update((v) => ({ ...v, a: 2 }));
  await expect.element(screen.getByText("a:2")).toBeVisible();
  expect(renders).toBeGreaterThan(afterMount);

  await scope.close();
});

const alwaysTrue = (): boolean => true;

function SliceKept({ onSeen }: { onSeen: (slice: object) => void }): React.ReactElement {
  const slice = useData(sbox, pickS, alwaysTrue);
  onSeen(slice);
  return <p>kept:{slice.a}</p>;
}

test("a kept slice survives a raw change and two parent re-renders", async () => {
  const scope = createScope();
  scope.controller(sbox).set({ a: 1, b: 1 });
  const seen: object[] = [];

  function Parent(): React.ReactElement {
    const [n, setN] = useState(0);
    return (
      <button type="button" onClick={() => setN((x) => x + 1)}>
        bump {n}
        <SliceKept onSeen={(slice) => seen.push(slice)} />
      </button>
    );
  }

  const screen = await render(
    <ScopeProvider scope={scope}>
      <Parent />
    </ScopeProvider>,
  );

  await expect.element(screen.getByText("kept:1")).toBeVisible();
  scope.controller(sbox).update((v) => ({ ...v, b: 2 }));
  await expect.element(screen.getByText("kept:1")).toBeVisible();
  await screen.getByRole("button").click();
  await expect.element(screen.getByText("bump 1")).toBeVisible();
  await screen.getByRole("button").click();
  await expect.element(screen.getByText("bump 2")).toBeVisible();

  expect(seen.length).toBeGreaterThan(2);
  expect(seen[seen.length - 1]).toBe(seen[0]);

  await scope.close();
});

test("a stable object selector without isEqual keeps its result identity across a parent re-render", async () => {
  const scope = createScope();
  const seen: object[] = [];

  function Parent(): React.ReactElement {
    const [n, setN] = useState(0);
    return (
      <button type="button" onClick={() => setN((x) => x + 1)}>
        bump {n}
        <SliceStable onSeen={(slice) => seen.push(slice)} />
      </button>
    );
  }

  const screen = await render(
    <ScopeProvider scope={scope}>
      <Parent />
    </ScopeProvider>,
  );

  await expect.element(screen.getByText("sa:1")).toBeVisible();
  await screen.getByRole("button").click();
  await expect.element(screen.getByText("bump 1")).toBeVisible();

  expect(seen.length).toBeGreaterThan(1);
  expect(seen[seen.length - 1]).toBe(seen[0]);

  await scope.close();
});

test("a new inline selector after a parent re-render shows its output and still follows the cell", async () => {
  const scope = createScope();

  function Swapper({ pick }: { pick: "a" | "b" }): React.ReactElement {
    const value = useData(box, (v) => (pick === "a" ? v.a : v.b));
    return <p>picked:{value}</p>;
  }

  function Parent(): React.ReactElement {
    const [pick, setPick] = useState<"a" | "b">("a");
    return (
      <button type="button" onClick={() => setPick("b")}>
        pick:{pick}
        <Swapper pick={pick} />
      </button>
    );
  }

  const screen = await render(
    <ScopeProvider scope={scope}>
      <Parent />
    </ScopeProvider>,
  );

  await expect.element(screen.getByText("picked:1")).toBeVisible();
  scope.controller(box).update((v) => ({ ...v, b: 9 }));
  await expect.element(screen.getByText("picked:1")).toBeVisible();

  await screen.getByRole("button").click();
  await expect.element(screen.getByText("pick:b")).toBeVisible();
  await expect.element(screen.getByText("picked:9")).toBeVisible();

  scope.controller(box).update((v) => ({ ...v, b: 10 }));
  await expect.element(screen.getByText("picked:10")).toBeVisible();

  await scope.close();
});

function SliceSwapped({
  equal,
}: {
  equal: (x: { a: number }, y: { a: number }) => boolean;
}): React.ReactElement {
  const slice = useData(sbox, pickS, equal);
  return <p>swapped:{slice.a}</p>;
}

test("a swapped-in isEqual applies from the next render", async () => {
  const scope = createScope();
  scope.controller(sbox).set({ a: 1, b: 1 });
  const always = alwaysTrue;
  const never = (): boolean => false;

  function Parent(): React.ReactElement {
    const [equal, setEqual] = useState<() => boolean>(() => always);
    return (
      <button type="button" onClick={() => setEqual(() => never)}>
        swap
        <SliceSwapped equal={equal} />
      </button>
    );
  }

  const screen = await render(
    <ScopeProvider scope={scope}>
      <Parent />
    </ScopeProvider>,
  );

  await expect.element(screen.getByText("swapped:1")).toBeVisible();
  scope.controller(sbox).update((v) => ({ ...v, a: 2 }));
  await expect.element(screen.getByText("swapped:1")).toBeVisible();
  await screen.getByRole("button").click();
  await expect.element(screen.getByText("swapped:2")).toBeVisible();

  await scope.close();
});

test("a custom isEqual suppresses re-render for a new slice it treats as equal", async () => {
  const scope = createScope();
  let renders = 0;

  const screen = await render(
    <ScopeProvider scope={scope}>
      <SliceObj
        onRender={() => {
          renders += 1;
        }}
      />
      <SliceB />
    </ScopeProvider>,
  );

  await expect.element(screen.getByText("obj-a:1")).toBeVisible();
  const afterMount = renders;

  scope.controller(box).update((v) => ({ ...v, b: 3 }));
  await expect.element(screen.getByText("b:3")).toBeVisible();
  expect(renders).toBe(afterMount);

  await scope.close();
});

test("two views of the same keyed cell keep the selected slice", async () => {
  const rows = keyedData({ label: "rows", mode: "keyed", key: (row: string) => row });
  const list = capsule({ label: "list", exports: { rows, alias: rows } });
  const scope = createScope({ capsules: withCapsules([list]) });
  const pick = (values: readonly string[]) => ({ count: values.length });
  const seen: object[] = [];
  function View({ source }: { source: typeof list.rows }): null {
    seen.push(useData(source, pick));
    return null;
  }
  const view = (source: typeof list.rows) => (
    <Suspense>
      <ScopeProvider scope={scope}>
        <View source={source} />
      </ScopeProvider>
    </Suspense>
  );
  const screen = await render(view(list.rows));
  const first = seen.at(-1);

  await screen.rerender(view(list.alias));

  expect(seen.at(-1)).toBe(first);
  await scope.close();
});

test("a new cell with an inline selector shows and follows that cell", async () => {
  const scope = createScope();
  scope.controller(sbox).set({ a: 2, b: 2 });

  function Picked({ cell }: { cell: typeof box }): React.ReactElement {
    return <p>cell-a:{useData(cell, (v) => v.a)}</p>;
  }

  const screen = await render(
    <ScopeProvider scope={scope}>
      <Picked cell={box} />
    </ScopeProvider>,
  );
  await expect.element(screen.getByText("cell-a:1")).toBeVisible();
  await screen.rerender(
    <ScopeProvider scope={scope}>
      <Picked cell={sbox} />
    </ScopeProvider>,
  );
  await expect.element(screen.getByText("cell-a:2")).toBeVisible();

  scope.controller(sbox).set({ a: 3, b: 3 });

  await expect.element(screen.getByText("cell-a:3")).toBeVisible();
  await scope.close();
});
