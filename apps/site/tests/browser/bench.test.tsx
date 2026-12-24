import { createScope } from "@tinkered/core";
import { ScopeProvider } from "@tinkered/react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { expect, test } from "vite-plus/test";

import { bench } from "@/bench";
import { mountBatch, prepare, report, writeBatch } from "@/bench/harness";
import { BenchPage } from "@/bench/page";
import { N, run } from "@/bench/state";
import { subjects } from "@/bench/subjects";
import { versions } from "@/bench/versions";

test("the page identifies each installed version before the run and after sorting", async () => {
  await using scope = await createScope({ capsules: [bench({ timer: { now: () => 0 } })] }).ready;
  const container = document.createElement("div");
  const root = createRoot(container);
  const libs = scope.resolve(subjects).map((create) => create());
  try {
    flushSync(() =>
      root.render(
        <ScopeProvider scope={scope}>
          <BenchPage />
        </ScopeProvider>,
      ),
    );
    for (const version of Object.values(versions)) expect(container.textContent).toContain(version);

    const input = libs.map((lib, i) => ({
      lib,
      rerenders: 1,
      live: null,
      k: 1,
      update: [libs.length - i],
      fanout: [1],
      mount: [1],
    }));
    const result = scope.run(report, { input });
    expect(result.versions).toEqual(versions);
    flushSync(() => scope.controller(run).set({ kind: "done", report: result }));
    expect(Array.from(container.querySelectorAll("article h3"), (h) => h.textContent)).toEqual(
      libs.toReversed().map((lib) => `${lib.name} ${lib.version}`),
    );
  } finally {
    root.unmount();
    for (const lib of libs) await lib.close?.();
  }
});

test("each candidate starts the samples with the same values and renders every write", async () => {
  let tick = 0;
  await using scope = await createScope({ capsules: [bench({ timer: { now: () => ++tick } })] })
    .ready;
  for (const create of scope.resolve(subjects)) {
    const lib = create();
    try {
      const s = scope.run(prepare, { input: lib });
      try {
        expect(lib.read(0), lib.name).toEqual({ slice: s.k - (s.k % N), shared: 0 });
        for (const fan of [false, true]) {
          const elapsed = scope.run(writeBatch, { input: { s, count: N, fan } });
          expect(elapsed, lib.name).toBe(1);
        }
        expect(lib.read(0), lib.name).toEqual({ slice: s.k - N - (s.k % N), shared: s.k });
      } finally {
        s.live?.unmount();
      }
      expect(scope.run(mountBatch, { input: { lib, count: 2 } })).toBe(1);
    } finally {
      await lib.close?.();
    }
  }
}, 30000);
