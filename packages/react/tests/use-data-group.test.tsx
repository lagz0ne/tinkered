import { keyedResource, keyedData, batch, createScope, data, resource, tag } from "@tinkered/core";
import type { Scope } from "@tinkered/core";
import { StrictMode, Suspense, use, useLayoutEffect, useState } from "react";
import { flushSync } from "react-dom";
import { hydrateRoot } from "react-dom/client";
import { expect, test } from "vitest";
import { render } from "vitest-browser-react";
import { cdp } from "vitest/browser";

import { ScopeProvider, useData } from "@/index";

import { deferred } from "./support/deferred";

type Task = { project: string; id: string; title: string };

const tasks = keyedData({
  label: "group.tasks",
  mode: "keyed",
  key: (t: Task) => ({ project: t.project, id: t.id }),
});

const title = data({ label: "group.title", initial: "board" });
const count = data({ label: "group.count", initial: 1 });
const extra = data({ label: "group.extra", initial: "more" });
const project = tag<string>({ label: "group.project" });

const size = keyedResource({
  label: "group.size",
  config: { project: project.required },
  depends: (c) => ({ rows: tasks.where({ project: c.project }) }),
  factory: ({ rows }) => ({ n: rows.get().length }),
});

const task = (p: string, id: string): Task => ({ project: p, id, title: id });

/** Renders `node` under a provider for `scope`. */
function mount(scope: Scope.Handle, node: React.ReactNode) {
  return render(<ScopeProvider scope={scope}>{node}</ScopeProvider>);
}

test("an inline group keeps one snapshot across parent re-renders", async () => {
  const scope = createScope();
  scope.controller(tasks).set(task("p1", "a"));
  const seen: object[] = [];
  let bump: () => void = () => undefined;
  function View(): React.ReactElement {
    const [n, setN] = useState(0);
    bump = () => setN(n + 1);

    const group = useData([tasks.where({ project: "p1" }), title]);
    seen.push(group);
    const [rows, name] = group;
    return <p>{`${n}:${name}:${rows.length}`}</p>;
  }
  const screen = await mount(scope, <View />);
  await expect.element(screen.getByText("0:board:1")).toBeVisible();

  bump();
  await expect.element(screen.getByText("1:board:1")).toBeVisible();

  expect(seen.at(-1)).toBe(seen[0]);
  await scope.close();
});

test("a batch that writes two sources renders the group once with both values", async () => {
  const scope = createScope();
  let renders = 0;
  function Both(): React.ReactElement {
    const [name, n] = useData([title, count]);
    renders += 1;
    return <p>{`${name}:${n}`}</p>;
  }
  const screen = await mount(scope, <Both />);
  await expect.element(screen.getByText("board:1")).toBeVisible();
  const before = renders;

  batch(() => {
    scope.controller(title).set("next");
    scope.controller(count).set(2);
  });

  await expect.element(screen.getByText("next:2")).toBeVisible();
  expect(renders).toBe(before + 1);
  await scope.close();
});

test("a pair follows a change of either source alone", async () => {
  const scope = createScope();
  function Both(): React.ReactElement {
    return <p>{useData([title, count]).join(":")}</p>;
  }
  const screen = await mount(scope, <Both />);

  scope.controller(count).set(2);
  await expect.element(screen.getByText("board:2")).toBeVisible();

  scope.controller(title).set("list");
  await expect.element(screen.getByText("list:2")).toBeVisible();
  await scope.close();
});

test("a new key in the group shows and follows the new entries", async () => {
  const scope = createScope();
  const items = scope.controller(tasks);
  items.set(task("p1", "a"));
  items.set(task("p2", "b"));
  let move: (to: string) => void = () => undefined;
  function Board(): React.ReactElement {
    const [at, setAt] = useState("p1");
    move = setAt;
    const [rows, sized] = useData([tasks.where({ project: at }), size({ project: at })]);
    return <p>{`${at}:${rows.map((t) => t.title).join()}:${sized.n}`}</p>;
  }
  const screen = await mount(scope, <Board />);
  await expect.element(screen.getByText("p1:a:1")).toBeVisible();

  move("p2");
  await expect.element(screen.getByText("p2:b:1")).toBeVisible();
  items.set(task("p2", "c"));

  await expect.element(screen.getByText("p2:b,c:2")).toBeVisible();
  await scope.close();
});

test("a group that names one cell twice gives its value in both places", async () => {
  const scope = createScope();
  function Twice(): React.ReactElement {
    const [a, b] = useData([count, count]);
    return <p>{`${a}/${b}`}</p>;
  }
  const screen = await mount(scope, <Twice />);
  await expect.element(screen.getByText("1/1")).toBeVisible();

  scope.controller(count).set(5);

  await expect.element(screen.getByText("5/5")).toBeVisible();
  await scope.close();
});

test("a group that grows from two sources to three reads the third", async () => {
  const scope = createScope();
  let grow: () => void = () => undefined;
  function View(): React.ReactElement {
    const [long, setLong] = useState(false);
    grow = () => setLong(true);

    const values = useData(long ? [title, count, extra] : [title, count]);
    return <p>{values.join(":")}</p>;
  }
  const screen = await mount(scope, <View />);
  await expect.element(screen.getByText("board:1")).toBeVisible();

  grow();
  await expect.element(screen.getByText("board:1:more")).toBeVisible();
  await scope.close();
});

test("a group that suspends its first mount keeps one array across the retries", async () => {
  const scope = createScope();
  const loads = new WeakMap<object, Promise<string>>();
  let started = 0;
  function View(): React.ReactElement {
    const group = useData([title, count, extra]);
    let load = loads.get(group);
    if (!load) {
      started++;
      load = Promise.resolve(started > 5 ? "again and again" : `loaded ${group.join(":")}`);
      loads.set(group, load);
    }
    return <p>{use(load)}</p>;
  }

  const screen = await mount(
    scope,
    <Suspense fallback="waiting">
      <View />
    </Suspense>,
  );

  await expect.element(screen.getByText("loaded board:1:more")).toBeVisible();
  expect(started).toBe(1);
  await scope.close();
});

test("a selector over the group re-renders only when its slice changes", async () => {
  const scope = createScope();
  const items = scope.controller(tasks);
  items.set(task("p1", "a"));
  let renders = 0;
  function Sum(): React.ReactElement {
    const total = useData([count, tasks.where({ project: "p1" })], ([n, rows]) => n + rows.length);
    renders += 1;
    return <p>{`sum:${total}`}</p>;
  }
  const screen = await mount(scope, <Sum />);
  await expect.element(screen.getByText("sum:2")).toBeVisible();
  const before = renders;

  batch(() => {
    scope.controller(count).set(2);
    items.delete({ project: "p1", id: "a" });
  });
  scope.controller(count).set(3);

  await expect.element(screen.getByText("sum:3")).toBeVisible();
  expect(renders).toBe(before + 1);
  await scope.close();
});

test("an isEqual over the group keeps the old slice until it says the slice changed", async () => {
  const scope = createScope();
  function Named(): React.ReactElement {
    const slice = useData(
      [title, count],
      ([name, n]) => ({ name, n }),
      (x, y) => x.name === y.name,
    );
    return <p>{`${slice.name}:${slice.n}`}</p>;
  }
  const screen = await mount(scope, <Named />);
  await expect.element(screen.getByText("board:1")).toBeVisible();

  scope.controller(count).set(9);
  await expect.element(screen.getByText("board:1")).toBeVisible();
  scope.controller(title).set("next");

  await expect.element(screen.getByText("next:9")).toBeVisible();
  await scope.close();
});

test("unmount leaves every part the group joined, a repeated one too", async () => {
  const scope = createScope();
  const items = scope.controller(tasks);
  function Parts(): null {
    useData([tasks.where({ project: "p1" }), tasks.where({ project: "p1" }), title]);
    return null;
  }
  const screen = await mount(scope, <Parts />);
  const joined = items.where({ project: "p1" });
  expect(items.where({ project: "p1" })).toBe(joined);

  await screen.unmount();

  expect(items.where({ project: "p1" })).not.toBe(joined);
  await scope.close();
});

test("a group keeps its last tuple when the scope closes before it subscribes", async () => {
  const scope = createScope();
  scope.controller(count).set(2);
  scope.controller(tasks).set(task("p1", "a"));
  const closing: Promise<Scope.Result>[] = [];
  function Closer(): null {
    useLayoutEffect(() => {
      closing.push(scope.close({ graceful: true }));
    }, []);
    return null;
  }
  function PlainPair(): React.ReactElement {
    const [name, n] = useData([title, count]);
    return <p>{`${name}:${n}`}</p>;
  }
  function Pair(): React.ReactElement {
    const [n, rows] = useData([count, tasks.where({ project: "p1" })]);
    return <p>{`pair:${n}:${rows.length}`}</p>;
  }

  const screen = await mount(
    scope,
    <>
      <PlainPair />
      <Pair />
      <Closer />
    </>,
  );

  await expect.element(screen.getByText("board:2")).toBeVisible();
  await expect.element(screen.getByText("pair:2:1")).toBeVisible();
  expect((await closing[0])?.status).toBe("success");
});

test(
  "a hydrated group that suspends and never mounts lets its entries end",
  { tags: "react" },
  async () => {
    const scope = createScope();
    const gate = deferred<void>();
    const events: string[] = [];
    const part = keyedResource({
      label: "group.part",
      config: { project: project.required },
      factory: (_deps, ctx) => {
        events.push("build");
        ctx.defer(() => {
          events.push("end");
        });
        return { name: ctx.config.project };
      },
    });
    const pending = resource({ label: "group.pending", factory: () => gate.promise });
    const slow = keyedResource({
      label: "group.slow",
      config: { project: project.required },
      depends: { pending },
      factory: () => ({}),
    });
    function View(): React.ReactElement {
      const [first] = useData([part({ project: "p1" }), slow({ project: "p1" })]);
      return <p>{first.name}</p>;
    }
    const app = (on: boolean) => (
      <ScopeProvider scope={scope}>
        {on ? (
          <Suspense fallback="waiting">
            <View />
          </Suspense>
        ) : null}
      </ScopeProvider>
    );
    const page = document.createElement("div");
    page.innerHTML = "<!--$--><p>p1</p><!--/$-->";
    const root = hydrateRoot(page, app(true));
    await expect.poll(() => events).toContain("build");

    flushSync(() => root.render(app(false)));

    try {
      await expect
        .poll(async () => {
          await cdp().send("HeapProfiler.collectGarbage");
          return events;
        })
        .toEqual(["build", "end"]);
    } finally {
      root.unmount();
      gate.resolve();
      await scope.close();
    }
  },
);

test(
  "a suspended group that never commits releases its keyed parts",
  { tags: "react" },
  async () => {
    const scope = createScope();
    const items = scope.controller(tasks);
    items.set(task("p1", "a"));
    const gate = deferred<void>();
    let old!: WeakRef<object>;
    function Stuck(): null {
      old = new WeakRef(useData([tasks.where({ project: "p1" }), count]));
      throw gate.promise;
    }
    const screen = await render(
      <StrictMode>
        <ScopeProvider scope={scope}>
          <Suspense fallback="waiting">
            <Stuck />
          </Suspense>
        </ScopeProvider>
      </StrictMode>,
    );

    await expect.element(screen.getByText("waiting")).toBeVisible();
    await screen.unmount();
    items.set(task("p1", "b"));
    await cdp().send("HeapProfiler.collectGarbage");

    try {
      expect(old.deref()).toBeUndefined();
      expect(items.where({ project: "p1" })).not.toBe(items.where({ project: "p1" }));
    } finally {
      gate.resolve();
      await scope.close();
    }
  },
);
