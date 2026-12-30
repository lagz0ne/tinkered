import { operation } from "@/main";
import { execFileSync } from "node:child_process";

import { expect, test } from "vitest";

/** The built file, as an app loads it. */
const core = new URL("../dist/index.mjs", import.meta.url).href;

const page = `
  delete globalThis.TextEncoder;
  const { createScope, data, operation } = await import(${JSON.stringify(core)});
  const count = data({ label: "count", initial: 1 });
  const add = operation({
    label: "add",
    depends: { count: count.controller },
    run: ({ count }) => (count.set(count.get() + 1), count.get()),
  });
  console.log(createScope({}).run(add));
`;

/** Lynx draws the first screen in an engine that has no `TextEncoder`. */
test("Core loads and runs in an engine that has no TextEncoder", () => {
  const args = ["--input-type=module", "--eval", page];
  expect(execFileSync(process.execPath, args, { encoding: "utf8" })).toBe("2\n");
});
