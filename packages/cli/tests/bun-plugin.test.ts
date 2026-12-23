import { join } from "node:path";

import { expect, test } from "vitest";

import { tinkerPlugin } from "@/bun-plugin";

// What the bundler gets from `tinkerPlugin` (ADR 0220), asked as Bun asks it. `build.test.ts`
// makes a whole binary with it, in a process of its own.

type Asked = { path: string; importer: string };
type Rule<Answer> = { filter: RegExp; answer: (asked: Asked) => Answer };

const root = "/app";

/** The plugin's answers: the first rule whose filter takes the path, as Bun has it. */
function asked(opened: Record<string, string[]> = {}) {
  const resolves: Rule<{ path: string } | undefined>[] = [];
  const loads: Rule<{ loader: string; contents: string }>[] = [];
  const rules = {
    onResolve: ({ filter }: { filter: RegExp }, answer: never) => resolves.push({ filter, answer }),
    onLoad: ({ filter }: { filter: RegExp }, answer: never) => loads.push({ filter, answer }),
  };
  const plugin = tinkerPlugin({ root, servers: ["cmds/host.ts"], opened }, (path) => `// ${path}`);
  void plugin.setup(rules as never);

  const first = <Answer>(all: readonly Rule<Answer>[], path: string, importer = "") =>
    all.find(({ filter }) => filter.test(path))?.answer({ path, importer });
  return {
    name: plugin.name,
    loads: loads.length,
    resolve: (path: string, importer: string) => first(resolves, path, join(root, importer))?.path,
    load: (path: string) => first(loads, join(root, path)),
  };
}

test("only the file that serves takes createScope from the linked file", () => {
  const { name, resolve } = asked();
  expect(name).toBe("tinker");

  expect(resolve("@tinkered/core", "cmds/host.ts")).toBe("/app/dist/linked.ts");
  expect(resolve("@tinkered/core", "src/mail.ts")).toBeUndefined();
  expect(resolve("@tinkered/core/linked", "cmds/host.ts")).toBeUndefined();
  expect(resolve("x/@tinkered/core", "cmds/host.ts")).toBeUndefined();
});

test("the page's files stand in for the empty ones, but not for the file that holds them", () => {
  const { resolve } = asked();

  expect(resolve("@tinkered/bun/pages", "cmds/host.ts")).toBe("/app/dist/pages.ts");
  expect(resolve("@tinkered/bun/pages", "dist/pages.ts")).toBeUndefined();
  expect(resolve("@tinkered/bun/pages/x", "cmds/host.ts")).toBeUndefined();
  expect(resolve("x/@tinkered/bun/pages", "cmds/host.ts")).toBeUndefined();
});

test("a file whose private names are linked exports them, and no other file is read", () => {
  const { load } = asked({ "src/mail.ts": ["list", "titles"], "src/view (1).tsx": ["page"] });

  expect(load("src/mail.ts")).toEqual({
    loader: "ts",
    contents: "// /app/src/mail.ts\nexport { list, titles };\n",
  });
  expect(load("src/view (1).tsx")).toEqual({
    loader: "tsx",
    contents: "// /app/src/view (1).tsx\nexport { page };\n",
  });
  for (const path of ["src/mailXts", "src/mail.ts.txt", "src/other.ts"]) {
    expect(load(path)).toBeUndefined();
  }
  expect(asked().loads).toBe(0);
});
