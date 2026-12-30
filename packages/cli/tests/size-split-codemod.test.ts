import { expect, test } from "vitest";

import { rewriteSizeSplitText as rewriteSizeSplit } from "@/size-split";

test("size-split codemod migrates observe, keyedData, keyedResource, serve: true and flags inline run", () => {
  const input = `import { createScope, data, resource, remoteData, capsule } from "@tinkered/core";
const items = data({ label: "items", mode: "keyed", key: (x: { id: string }) => ({ id: x.id }) });
const cache = resource({ label: "cache", mode: "keyed", key: (k: { id: string }) => k, factory: () => 1 });
const board = remoteData({ items });
const app = capsule({ label: "app", exports: { items } });
const scope = createScope({
  capsules: [app, board({ serve: true })],
  observe: { history: 50 },
});
scope.run({ depends: { items }, run: () => 1 });
`;

  const res = rewriteSizeSplit(input);
  expect(res.changed).toBe(true);
  expect(res.text).toContain("capsules: [app, board({ serve: withRemoteDataServer() })]");
  expect(res.text).toContain("withTrace({ history: 50 })");
  expect(res.text).toContain("keyedData(");
  expect(res.text).toContain("keyedResource(");
  expect(res.text).not.toContain("withCapsules");
  expect(res.text).toContain("withTrace");
  expect(res.text).toContain("withRemoteDataServer");
  expect(res.byHand.length).toBe(1);
});

test("size-split codemod adds new imports to the main core entry, not a subpath or type import", () => {
  const sub = rewriteSizeSplit(
    [
      'import { memory } from "@tinkered/core/testing";',
      'import { remoteData, data } from "@tinkered/core";',
      "const board = remoteData({});",
      "export const served = [memory, board({ serve: true })];",
    ].join("\n"),
  );
  expect(sub.text).toContain('import { memory } from "@tinkered/core/testing";');
  expect(sub.text).toContain(
    'import { remoteData, data, withRemoteDataServer } from "@tinkered/core";',
  );

  const only = rewriteSizeSplit(
    [
      'import type { Scope } from "@tinkered/core";',
      'import { memory } from "@tinkered/core/testing";',
      "export const served = [memory, board({ serve: true })];",
    ].join("\n"),
  );
  expect(only.text.split("\n")[0]).toBe('import { withRemoteDataServer } from "@tinkered/core";');
  expect(only.text).toContain('import { memory } from "@tinkered/core/testing";');
  expect(only.text).toContain('import type { Scope } from "@tinkered/core";');
});
