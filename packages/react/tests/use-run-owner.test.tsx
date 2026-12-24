import { createScope, operation, tag, type Operation } from "@tinkered/core";
import { Activity, StrictMode, useLayoutEffect, useRef } from "react";
import { expect, test } from "vitest";
import { render } from "vitest-browser-react";

import { ScopeProvider, useRun, type Run } from "@/index";

import { deferred } from "./support/deferred";

const answer = tag<Promise<string>>({ label: "answer" });

const readAnswer = operation({
  label: "readAnswer",
  depends: { answer },
  run: ({ answer }) => answer,
});

const readOther = operation({
  label: "readOther",
  depends: { answer },
  run: ({ answer }) => answer,
});

type Seen = { run?: Run.Handle<string, void>; calls: string[] };

function View({
  op,
  seen,
}: {
  op: Operation.Handle<Promise<string>, void>;
  seen: Seen;
}): React.ReactElement {
  const run = useRun(op, { onSuccess: (value) => seen.calls.push(value) });
  seen.run = run;
  return <p>value:{run.status === "success" ? run.data : run.status}</p>;
}

test("switching providers clears the previous run state", async () => {
  const first = createScope({ tags: [answer(Promise.resolve("first"))] });
  const second = createScope({ tags: [answer(Promise.resolve("second"))] });
  const seen: Seen = { calls: [] };
  const screen = await render(
    <ScopeProvider scope={first}>
      <View op={readAnswer} seen={seen} />
    </ScopeProvider>,
  );
  if (!seen.run) throw new Error("missing run");
  await seen.run.runAsync();
  await expect.element(screen.getByText("value:first")).toBeVisible();

  await screen.rerender(
    <ScopeProvider scope={second}>
      <View op={readAnswer} seen={seen} />
    </ScopeProvider>,
  );
  await expect.element(screen.getByText("value:idle")).toBeVisible();
  await first.close();
  await second.close();
});

test("switching providers mounts the view again: the old run fires its callbacks but never shows", async () => {
  const gate = deferred<string>();
  const first = createScope({ tags: [answer(gate.promise)] });
  const second = createScope({ tags: [answer(Promise.resolve("second"))] });
  const before: Seen = { calls: [] };
  const after: Seen = { calls: [] };

  const screen = await render(
    <ScopeProvider scope={first}>
      <View op={readAnswer} seen={before} />
    </ScopeProvider>,
  );
  if (!before.run) throw new Error("missing run");

  const running = before.run.runAsync();
  await screen.rerender(
    <ScopeProvider scope={second}>
      <View op={readAnswer} seen={after} />
    </ScopeProvider>,
  );
  gate.resolve("first");

  expect(await running).toBe("first");
  await expect.element(screen.getByText("value:idle")).toBeVisible();
  expect(after.calls).toEqual([]);
  expect(before.calls).toEqual(["first"]);

  await first.close();
  await second.close();
});

test("switching operations drops late results and callbacks from the old operation", async () => {
  const gate = deferred<string>();
  const scope = createScope({ tags: [answer(gate.promise)] });
  const seen: Seen = { calls: [] };

  const screen = await render(
    <ScopeProvider scope={scope}>
      <View op={readAnswer} seen={seen} />
    </ScopeProvider>,
  );
  if (!seen.run) throw new Error("missing run");

  const running = seen.run.runAsync();
  await screen.rerender(
    <ScopeProvider scope={scope}>
      <View op={readOther} seen={seen} />
    </ScopeProvider>,
  );
  gate.resolve("old");

  await running;
  await expect.element(screen.getByText("value:idle")).toBeVisible();
  expect(seen.calls).toEqual([]);

  await scope.close();
});

test("a parent render keeps the run handle when no run changed", async () => {
  const scope = createScope({ tags: [answer(Promise.resolve("answer"))] });
  const seen: Seen = { calls: [] };

  const screen = await render(
    <ScopeProvider scope={scope}>
      <View op={readAnswer} seen={seen} />
    </ScopeProvider>,
  );
  const first = seen.run;

  await screen.rerender(
    <ScopeProvider scope={scope}>
      <View op={readAnswer} seen={seen} />
    </ScopeProvider>,
  );

  expect(seen.run).toBe(first);
  expect((await scope.close({ graceful: true })).status).toBe("success");
});

const replayed = operation({ label: "replayed-run", run: () => "done" });

function Replay(): React.ReactElement {
  const run = useRun(replayed);
  const started = useRef(false);
  useLayoutEffect(() => {
    if (!started.current) {
      started.current = true;
      run.run();
    }
  }, [run]);
  return <p>replay:{run.status}</p>;
}

test("StrictMode keeps the run from its replayed effect mount", async () => {
  const scope = createScope();
  try {
    const screen = await render(
      <StrictMode>
        <ScopeProvider scope={scope}>
          <Replay />
        </ScopeProvider>
      </StrictMode>,
    );
    await expect.element(screen.getByText("replay:success")).toBeVisible();
  } finally {
    expect((await scope.close({ graceful: true })).status).toBe("success");
  }
});

test("a cancelled run rejects with the caller's exact reason", async () => {
  const scope = createScope();
  const seen: Seen = { calls: [] };
  const stop = new AbortController();
  const reason = new Error("caller stopped");
  stop.abort(reason);

  try {
    await render(
      <ScopeProvider scope={scope}>
        <View op={readAnswer} seen={seen} />
      </ScopeProvider>,
    );

    if (!seen.run) throw new Error("missing run");
    await expect(seen.run.runAsync({ signal: stop.signal })).rejects.toBe(reason);
  } finally {
    expect((await scope.close({ graceful: true })).status).toBe("success");
  }
});

test("a run that settles while an Activity hides the view shows its result when shown again", async () => {
  const gate = deferred<string>();
  const scope = createScope({ tags: [answer(gate.promise)] });
  const seen: Seen = { calls: [] };
  const view = <View op={readAnswer} seen={seen} />;
  const shown = (mode: "visible" | "hidden") => (
    <ScopeProvider scope={scope}>
      <Activity mode={mode}>{view}</Activity>
    </ScopeProvider>
  );
  const screen = await render(shown("visible"));
  seen.run?.run();
  await expect.element(screen.getByText("value:pending")).toBeVisible();
  await screen.rerender(shown("hidden"));

  gate.resolve("late");
  await expect.poll(() => seen.calls).toEqual(["late"]);
  await screen.rerender(shown("visible"));

  await expect.element(screen.getByText("value:late")).toBeVisible();
  await scope.close();
});

type Counted = Seen & { renders: number };

/** Counts its own renders: a hidden view must not render when its run settles (ADR 0032 d2).
 * React queues a hidden view's render at low priority, so a test reads the count only after a
 * hidden `rerender`: its `act` finishes that queued render first. Without it, a wrong render is
 * not counted yet and the test passes. */
function CountedView({ seen }: { seen: Counted }): React.ReactElement {
  seen.renders += 1;
  const run = useRun(readAnswer, { onSuccess: (value) => seen.calls.push(value) });
  seen.run = run;
  return <p>counted:{run.status === "success" ? run.data : run.status}</p>;
}

test(
  "a run that settles while an Activity hides the view does not render it; the show renders the latest state",
  { tags: "react" },
  async () => {
    const gate = deferred<string>();
    const scope = createScope({ tags: [answer(gate.promise)] });
    const seen: Counted = { calls: [], renders: 0 };
    const view = <CountedView seen={seen} />;
    const shown = (mode: "visible" | "hidden") => (
      <ScopeProvider scope={scope}>
        <Activity mode={mode}>{view}</Activity>
      </ScopeProvider>
    );
    const screen = await render(shown("visible"));
    seen.run?.run();
    await expect.element(screen.getByText("counted:pending")).toBeVisible();
    await screen.rerender(shown("hidden"));
    const hiddenRenders = seen.renders;

    gate.resolve("late");
    await expect.poll(() => seen.calls).toEqual(["late"]);
    await screen.rerender(shown("hidden"));

    expect(seen.renders).toBe(hiddenRenders);
    await screen.rerender(shown("visible"));
    await expect.element(screen.getByText("counted:late")).toBeVisible();
    await scope.close();
  },
);
