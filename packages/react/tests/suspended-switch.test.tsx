import { createScope, data, operation } from "@tinkered/core";
import { startTransition, Suspense } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { expect, test } from "vitest";

import { ScopeProvider, useData, useRun, type Run } from "@/index";

import { deferred } from "./support/deferred";

test(
  "a suspended selector switch keeps the visible slice live and ignores other writes",
  { tags: "react" },
  async () => {
    const scope = createScope();
    const box = data({ label: "box", initial: { a: 1, b: 1 } });
    const cell = scope.controller(box);
    const gate = deferred<void>();
    const waiting = deferred<void>();
    const page = document.createElement("div");
    const root = createRoot(page);
    let renders = 0;
    function View({ next }: { next: boolean }): React.ReactElement {
      const value = useData(box, next ? (v) => v.b : (v) => v.a);
      if (next) {
        waiting.resolve();
        throw gate.promise;
      }
      renders++;
      return <p>{value}</p>;
    }
    const render = (next: boolean) =>
      root.render(
        <ScopeProvider scope={scope}>
          <Suspense fallback="waiting">
            <View next={next} />
          </Suspense>
        </ScopeProvider>,
      );

    try {
      flushSync(() => render(false));
      startTransition(() => render(true));
      await waiting.promise;
      const before = renders;
      flushSync(() => cell.set({ a: 1, b: 2 }));
      const after = renders;
      flushSync(() => cell.set({ a: 3, b: 2 }));

      expect(after).toBe(before);
      expect(page.textContent).toBe("3");
    } finally {
      root.unmount();
      gate.resolve();
      await scope.close();
    }
  },
);

test.each(["operation", "callbacks"])(
  "a suspended change of %s keeps the visible run and its callback",
  { tags: "react" },
  async (change) => {
    const scope = createScope();
    const result = deferred<number>();
    const first = operation({ label: "first", run: () => result.promise });
    const other = operation({ label: "other", run: () => result.promise });
    const gate = deferred<void>();
    const waiting = deferred<void>();
    const page = document.createElement("div");
    const root = createRoot(page);
    const seen: number[] = [];
    let active!: Run.Handle<number, void>;
    function View({ next }: { next: boolean }): React.ReactElement {
      const run = useRun(next && change === "operation" ? other : first, {
        onSuccess: (value) => seen.push(next ? -value : value),
      });
      if (next) {
        waiting.resolve();
        throw gate.promise;
      }
      active = run;
      return <p>{run.status}</p>;
    }
    const render = (next: boolean) =>
      root.render(
        <ScopeProvider scope={scope}>
          <Suspense fallback="waiting">
            <View next={next} />
          </Suspense>
        </ScopeProvider>,
      );

    try {
      flushSync(() => render(false));
      flushSync(() => active.run());
      startTransition(() => render(true));
      await waiting.promise;
      result.resolve(7);

      await expect.poll(() => page.textContent).toBe("success");
      expect(seen).toEqual([7]);
    } finally {
      root.unmount();
      gate.resolve();
      await scope.close();
    }
  },
);
