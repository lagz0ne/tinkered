import { expect, test } from "bun:test";
import { rewriteSizeSplit } from "../src/size-split";

test("size-split codemod migrates capsules, observe, keyedData, keyedResource, serve: true and flags inline run", () => {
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
  expect(res.text).toContain("withCapsules([app, board({ serve: withRemoteDataServer() })])");
  expect(res.text).toContain("withTrace({ history: 50 })");
  expect(res.text).toContain("keyedData(");
  expect(res.text).toContain("keyedResource(");
  expect(res.text).toContain("withCapsules");
  expect(res.text).toContain("withTrace");
  expect(res.text).toContain("withRemoteDataServer");
  expect(res.byHand.length).toBe(1);
});
