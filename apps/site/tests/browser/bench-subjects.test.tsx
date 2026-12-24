import { createScope } from "@tinkered/core";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { expect, test } from "vite-plus/test";

import { N } from "@/bench/state";
import { subjects } from "@/bench/subjects";
import type { Lib } from "@/bench/subjects";

function countWrite(lib: Lib, write: () => void) {
  lib.reset();
  flushSync(write);
  return lib.renders();
}

function readRows(lib: Lib) {
  return Array.from({ length: N }, (_, i) => lib.read(i));
}

test("each run starts fresh and renders both the local and shared values", async () => {
  await using scope = createScope();
  const factories = scope.resolve(subjects);
  expect(factories).toHaveLength(8);

  for (const create of [...factories, ...factories]) {
    const lib = create();
    const root = createRoot(document.createElement("div"));
    try {
      flushSync(() => root.render(lib.App()));
      const mount = lib.renders();
      const initial = readRows(lib);

      const first = countWrite(lib, () => lib.update(0, 1));
      const all = countWrite(lib, () => lib.updateShared(2));
      const last = countWrite(lib, () => lib.update(N - 1, 3));

      expect(mount, lib.name).toBe(N);
      expect(initial, lib.name).toEqual(Array(N).fill({ slice: 0, shared: 0 }));
      expect([first, all, last], lib.name).toEqual([lib.fine ? 1 : N, N, lib.fine ? 1 : N]);
      expect(readRows(lib), lib.name).toEqual([
        { slice: 1, shared: 2 },
        ...Array(N - 2).fill({ slice: 0, shared: 2 }),
        { slice: 3, shared: 2 },
      ]);
    } finally {
      root.unmount();
      await lib.close?.();
    }
  }
});
