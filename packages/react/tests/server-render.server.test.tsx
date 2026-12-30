import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";

import type { Data, Operation, Resource, Scope } from "@tinkered/core";
import { keyedResource, capsule, createScope, data, operation, resource, withCapsules } from "@tinkered/core";
import type { ReactNode } from "react";
import { Suspense } from "react";
import { renderToReadableStream, renderToString } from "react-dom/server";
import { prerender } from "react-dom/static";
import { expect, test } from "vitest";

import { ScopeProvider, useData, useResource, useRun, type UseData } from "@/index";

import { deferred } from "./support/deferred";

/** Bun has no `--expose-gc`; its own `Bun.gc(true)` runs a full collection. */
const bun = (globalThis as { Bun?: { gc(sync: boolean): void } }).Bun;
if (!bun) setFlagsFromString("--expose-gc");
const gc: () => void = bun ? () => bun.gc(true) : runInNewContext("gc");

/** Force collection a few times. Each yield ends the job, so pending finalizers run. */
async function collect(): Promise<void> {
  for (let i = 0; i < 10; i++) {
    gc();
    await new Promise((resolve) => setImmediate(resolve));
  }
}

function Raw({ cell }: { cell: Data.Cell<{ s: string }> }): ReactNode {
  return <p>{`raw:${useData(cell).s}`}</p>;
}

function Slice({ cell }: { cell: Data.Cell<{ s: string }> }): ReactNode {
  return <p>{`slice:${useData(cell, (v) => v.s.toUpperCase())}`}</p>;
}

function Pair({
  cell,
  keep,
}: {
  cell: Data.Cell<{ s: string }>;
  keep: (pair: UseData.Pair<{ s: string }, string>) => void;
}): ReactNode {
  const pair = useData(cell, (v) => v.s, { writable: true });
  keep(pair);
  return <p>{`pair:${pair[0]}`}</p>;
}

function Value({ handle }: { handle: Resource.Handle<unknown> }): ReactNode {
  return <p>{`value:${String(useResource(handle))}`}</p>;
}

function Local({ handle }: { handle: Resource.Handle<unknown> }): ReactNode {
  const q = useResource(handle, { suspense: false });
  return <p>{`${q.status}:${String(q.data)}`}</p>;
}

function Runner({
  op,
  keep,
}: {
  op: Operation.Handle<number, number>;
  keep: (runAsync: (...call: Scope.CallArgs<number>) => Promise<number>) => void;
}): ReactNode {
  const run = useRun(op);
  keep(run.runAsync);
  return <p>{`run:${run.status}`}</p>;
}

test("a server render reads data from the session it renders", async () => {
  const cell = data({ label: "cell", initial: { s: "init" } });
  const app = createScope();
  const session = app.createSession();
  session.controller(cell).set({ s: "sess" });
  let pair: UseData.Pair<{ s: string }, string> | undefined;

  const html = renderToString(
    <ScopeProvider scope={session}>
      <Raw cell={cell} />
      <Slice cell={cell} />
      <Pair cell={cell} keep={(p) => (pair = p)} />
    </ScopeProvider>,
  );

  expect(html).toContain("raw:sess");
  expect(html).toContain("slice:SESS");
  expect(html).toContain("pair:sess");

  pair?.[1]({ s: "next" });
  expect(session.resolve(cell)).toEqual({ s: "next" });
  expect(app.resolve(cell)).toEqual({ s: "init" });

  await session.close();
  await app.close();
});

test("a server render shows a built resource, and a suspending read waits for an async build", async () => {
  const sync = resource({ label: "sync", factory: () => 7 });
  const gate = deferred<number>();
  const slow = resource({ label: "slow", factory: () => gate.promise });
  const scope = createScope();

  expect(
    renderToString(
      <ScopeProvider scope={scope}>
        <Value handle={sync} />
      </ScopeProvider>,
    ),
  ).toContain("value:7");

  const rendering = prerender(
    <ScopeProvider scope={scope}>
      <Suspense fallback={<p>wait</p>}>
        <Value handle={slow} />
      </Suspense>
    </ScopeProvider>,
  );
  gate.resolve(9);
  const html = await new Response((await rendering).prelude).text();

  expect(html).toContain("value:9");

  await scope.close();
});

test("a server render of a non-suspending read shows success or pending", async () => {
  const sync = resource({ label: "sync", factory: () => 3 });
  const gate = deferred<number>();
  const slow = resource({ label: "slow", factory: () => gate.promise });
  const scope = createScope();

  const html = renderToString(
    <ScopeProvider scope={scope}>
      <Local handle={sync} />
      <Local handle={slow} />
    </ScopeProvider>,
  );

  expect(html).toContain("success:3");
  expect(html).toContain("pending:undefined");

  gate.resolve(0);
  await scope.close();
});

test("a server render shows an idle run, and the run still works after the render", async () => {
  const double = operation({
    label: "double",
    input: (raw) => Number(raw),
    run: (_deps, { input }) => input * 2,
  });
  const scope = createScope();
  let runAsync: ((...call: Scope.CallArgs<number>) => Promise<number>) | undefined;

  const html = renderToString(
    <ScopeProvider scope={scope}>
      <Runner op={double} keep={(r) => (runAsync = r)} />
    </ScopeProvider>,
  );

  expect(html).toContain("run:idle");
  await expect(runAsync?.({ rawInput: "21" })).resolves.toBe(42);

  await scope.close();
});

test("a server render reads a capsule's cell export, raw and sliced", async () => {
  const word = data({ label: "talk.word", initial: "hi" });
  const talk = capsule({ label: "talk", exports: { word } });
  const scope = await createScope({ capsules: withCapsules([talk]) }).ready;

  function Word(): ReactNode {
    // @ts-expect-error a capsule's cell export has no writable pair: the value comes back bare
    const bare: unknown = useData(talk.word, { writable: true });
    return (
      <p>{`${useData(talk.word)}:${useData(talk.word, (v) => v.toUpperCase())}:${String(bare)}`}</p>
    );
  }

  const html = renderToString(
    <ScopeProvider scope={scope}>
      <Word />
    </ScopeProvider>,
  );

  expect(html).toContain("hi:HI:hi");
});

test("a server render gives a pair for writable options alone", async () => {
  const cell = data({ label: "cell", initial: "init" });
  const scope = createScope();
  let pair: UseData.Pair<string, string> | undefined;

  function Views(): ReactNode {
    pair = useData(cell, { writable: true });
    return <p>{`pair:${pair[0]}`}</p>;
  }

  const html = renderToString(
    <ScopeProvider scope={scope}>
      <Views />
    </ScopeProvider>,
  );
  pair?.[1]("next");

  expect(html).toContain("pair:init");
  expect(scope.resolve(cell)).toBe("next");
  await scope.close();
});

test("a server render keeps a keyed resource until its late parts are done", async () => {
  let builds = 0;
  const origin = data({ label: "origin", initial: 0 });
  const feed = keyedResource({
    label: "feed",
    config: {},
    depends: { origin },
    factory: () => ++builds,
  });
  const gate = deferred<string>();
  const slow = resource({ label: "slow", factory: () => gate.promise });
  const scope = createScope();
  const Feed = (): ReactNode => <p>{`feed:${useData(feed)}`}</p>;
  const Late = (): ReactNode => {
    useResource(slow);
    return <Feed />;
  };

  const stream = await renderToReadableStream(
    <ScopeProvider scope={scope}>
      <Feed />
      <Suspense fallback={<p>wait</p>}>
        <Late />
      </Suspense>
    </ScopeProvider>,
  );
  await expect.poll(() => builds).toBe(1);
  await collect();
  gate.resolve("ready");
  const html = await new Response(stream).text();

  expect(html.match(/feed:\d/g)).toEqual(["feed:1", "feed:1"]);
  await scope.close();
});
