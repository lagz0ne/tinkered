import { execFileSync } from "node:child_process";

import { expect, test } from "vitest";

const page = `
  delete globalThis.TextEncoder;
  const { createScope, data, operation } = await import(${JSON.stringify(new URL("../src/main.ts", import.meta.url).href)});
  const count = data({ label: "count", initial: 1 });
  const add = operation({ label: "add", depends: { count: count.controller }, run: ({ count }) => (count.set(count.get() + 1), count.get()) });
  console.log(createScope({}).run(add));
`;

// Lynx runs the first screen in an engine that has no TextEncoder.
test("Core loads and runs in an engine that has no TextEncoder", () => {
  expect(execFileSync(process.execPath, ["-e", page], { encoding: "utf8" }).trim()).toBe("2");
});
