import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterAll, afterEach, expect, test, vi } from "vitest";

import { main } from "@/index";

/** This package's folder: an app links its `node_modules`, with TypeScript and Core. */
const at = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url));

const folders: string[] = [];

afterAll(() => {
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});

afterEach(() => vi.unstubAllGlobals());

/** A fresh folder that holds only these files. */
function folderOf(files: Record<string, string>) {
  const folder = mkdtempSync(join(tmpdir(), "tinker-calls-"));
  folders.push(folder);
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), text);
  }
  return folder;
}

/** An app of one op, with this `tinker.json`. */
function appOf(config: unknown) {
  const folder = folderOf({
    "tinker.json": JSON.stringify(config),
    "tsconfig.json": JSON.stringify({ extends: at("base/tsconfig.json"), include: ["src"] }),
    "src/ping.ts": `import { operation } from "@tinkered/core";\nexport const ping = operation({ label: "ping", run: () => "pong" });\n`,
  });
  symlinkSync(at("node_modules"), join(folder, "node_modules"));
  return folder;
}

const graphIsList =
  "`graph.rules` is a list of { writes or uses, calls, except }; a `*` is a whole part";

const budgetsAre = '`budgets` maps a `.html` or `.ts` entry to { limit: "<n> KB", reason }';
const typesAre = '`types` is "bun", "tsc" or "tsrs"';
const stagesAre = "`stages` is a list of command names, such as `easel-world`";
const why = { limit: "10 KB", reason: "Why." };

test.each<[config: unknown, reason: string]>([
  [null, "the file is not an object"],
  [{ plain: null }, "`plain` and `page` are objects"],
  [{ graph: { rules: [{ calls: "a.b", writes: 5 }] } }, graphIsList],
  [{ graph: { rules: [{ calls: "a.b", writes: "a.*" }, { calls: "a.b" }] } }, graphIsList],
  [{ graph: { rules: [{ calls: "a.b", writes: "a..b" }] } }, graphIsList],
  [{ stages: "world" }, stagesAre],
  [{ stages: ["world", "rm -rf"] }, stagesAre],
  [{ stages: ["world", 5] }, stagesAre],
  [{ types: "tsgo" }, typesAre],
  [{ types: true }, typesAre],
  [{ budgets: ["index.html"] }, budgetsAre],
  [{ budgets: { "index.html": "10 KB" } }, budgetsAre],
  [{ budgets: { "index.html": why, "main.js": why } }, budgetsAre],
  [{ budgets: { "main.tsx.snap": why } }, budgetsAre],
  [{ budgets: { maints: why } }, budgetsAre],
  [{ budgets: { "main.ts": { ...why, limit: 10 } } }, budgetsAre],
  [{ budgets: { "main.ts": { ...why, limit: ["10 KB"] } } }, budgetsAre],
  [{ budgets: { "main.ts": { ...why, limit: "10 KB each" } } }, budgetsAre],
  [{ budgets: { "main.ts": { ...why, limit: "about 10 KB" } } }, budgetsAre],
  [{ budgets: { "main.ts": { ...why, limit: "1.25 KB" } } }, budgetsAre],
  [{ budgets: { "main.ts": { limit: "10 KB" } } }, budgetsAre],
  [{ budgets: { "main.ts": { ...why, reason: ["Why."] } } }, budgetsAre],
])("the graph stops on a tinker.json of the wrong shape: %j", (config, reason) => {
  expect(main(["graph", appOf(config)], "/")).toEqual({
    code: 2,
    out: "",
    err: `tinker.json: ${reason}\n`,
  });
});

test("the graph reads each part of a good tinker.json", () => {
  const folder = appOf({
    types: "tsc",
    stages: ["easel-world", "world.2"],
    budgets: {
      "index.html": why,
      "cmds/main.ts": { ...why, limit: "12.5 KB" },
      "cmds/page.tsx": why,
    },
    graph: { rules: [{ calls: "a.b", writes: "a.*", except: { ping: "Why." } }] },
  });

  expect(main(["graph", folder], "/")).toMatchObject({ code: 0, err: "" });
});

test("a tinker.json that is no JSON, and a file by the old name, stop the graph", () => {
  const broken = folderOf({ "tinker.json": "{ tests:" });
  const old = folderOf({ "tinker-analyze.json": "{}" });

  expect(main(["graph", broken], "/").err).toBe("tinker.json: the file is not JSON\n");
  expect(main(["graph", old], "/").err).toBe(
    "tinker-analyze.json: rename this file to tinker.json\n",
  );
});

test("under Bun on Windows, a command that reads the graph says that it needs Node", () => {
  const versions = { ...process.versions, bun: "1.5.0" };
  const windows = { versions: { value: versions }, platform: { value: "win32" } };
  vi.stubGlobal("process", Object.create(process, windows));

  expect(main(["graph", appOf({})], "/")).toEqual({
    code: 2,
    out: "",
    err: "tinker graph needs Node: on Windows the TypeScript 7 API cannot run under Bun. Run `tinker graph` without `--bun`.\n",
  });
});

test("a flag's value may hold a dash, and may not start with one", () => {
  const usage = "usage: tinker upgrade [root] [--from <version>]";

  expect(main(["upgrade", "/nowhere", "--from", "1.0.0-beta.1"], "/")).toEqual({
    code: 2,
    out: "",
    err: "tinker upgrade: no folder at /nowhere\n",
  });
  expect(main(["upgrade", "/nowhere", "--from", "-beta"], "/")).toEqual({
    code: 2,
    out: "",
    err: `tinker upgrade: --from needs a value.\n${usage}\nMore: tinker upgrade --help\n`,
  });
});

test("a command with no root runs in the caller's folder", () => {
  const folder = appOf({});

  expect(main(["pins"], folder).out).toBe(
    "tinker pins: tinker.json has no `tests` command, so no test can pin a fact.\n",
  );
  expect(main(["graph"], folder).out).toMatch(/^ping exits\{/);
  expect(main(["graph", "src"], folder).code).toBe(0);
});

test("help reads the command after a flag", () => {
  expect(main(["help", "--all", "graph"], "/")).toEqual(main(["graph", "--help"], "/"));
});

test("a cached newer version shows on pins, and never on a skill call", () => {
  const cache = folderOf({
    "tinker/latest.json": JSON.stringify({ version: "0.38.0", checkedAt: 0 }),
  });
  const self = {
    version: "0.37.0",
    env: { XDG_CACHE_HOME: cache },
    registry: "data:application/json,{}",
    now: 0,
  };
  const folder = appOf({});

  expect(main(["pins", folder], "/", self).out).toMatch(/^tinker 0\.38\.0 is out/);
  expect(main(["skill", "list"], folder, self).out).toMatch(/^(?!tinker 0)/);
});

/** An app that has one package, `@tinkered/kit`, with this text as its one skill. */
function kitOf(files: Record<string, string>, ...skill: string[]) {
  const kit = "node_modules/@tinkered/kit";
  return folderOf({
    "package.json": JSON.stringify({
      dependencies: { "@tinkered/kit": "1.0.0" },
      intent: { skills: ["@tinkered/*"] },
    }),
    [`${kit}/package.json`]: JSON.stringify({
      name: "@tinkered/kit",
      version: "1.0.0",
      keywords: ["tanstack-intent"],
      repository: { type: "git", url: "git+https://github.com/lagz0ne/tinkered.git" },
    }),
    [`${kit}/skills/kit/SKILL.md`]: [
      "---",
      "name: kit",
      "description: Use for a kit.",
      "---",
      "",
      ...skill,
      "",
    ].join("\n"),
    ...files,
  });
}

/** The lines a check prints for `fetch` in a page of an app with this skill. */
const fixFrom = (...skill: string[]) => {
  const folder = kitOf({ "src/a.ts": `fetch("/api");\n` }, ...skill);
  const lines = main(["check", folder], "/").out.split("\n");
  return lines.slice(1, lines.indexOf(""));
};

const noSkill = ["  No skill you have teaches this rule: run `tinker skill list`."];
const more = "  more: tinker skill load @tinkered/kit#kit";
const head = "### HIGH: `fetch` on the page [tinker/one-wire]";

test("a fix is the Right paragraph of the rule's section, up to a blank line", () => {
  expect(fixFrom(head, "", "Right: a", "b", "   ", "c")).toEqual(["  Right: a", "  b", more]);
  expect(fixFrom("One.", head, "Right: a", "## Next", "Right: b")).toEqual(["  Right: a", more]);
  expect(fixFrom(head, "Right: a", "    ### HIGH: b [tinker/one-wire]", "", "c")).toEqual([
    "  Right: a",
    "      ### HIGH: b [tinker/one-wire]",
    more,
  ]);
});

test("a Right paragraph that ends in a colon takes the block after it, a fence whole", () => {
  expect(
    fixFrom(head, "Right: do:", "", "  ```ts", "  one();", "", "  two();", "  ```", "", "c"),
  ).toEqual(["  Right: do:", "    ```ts", "    one();", "  ", "    two();", "    ```", more]);
  expect(fixFrom(head, "Right: do: ", "", "- one", "", "- two")).toEqual([
    "  Right: do: ",
    "  - one",
    more,
  ]);
  expect(fixFrom(head, "Right: say ``` now", "", "- one")).toEqual(["  Right: say ``` now", more]);
});

test("a heading that names no rule, or stands in a fence, gives no fix", () => {
  const right = ["", "Right: a"];

  for (const wrong of [
    `x ${head}`,
    `${head} x`,
    "### high: `fetch` [tinker/one-wire]",
    "### HIGH `fetch` [tinker/one-wire]",
    "### HIGH: `fetch` [tinker one-wire]",
    "### HIGH: `fetch`",
  ]) {
    expect(fixFrom("## Mistakes", "", wrong, ...right)).toEqual(noSkill);
  }
  expect(fixFrom("```md", head, ...right, "```")).toEqual(noSkill);
  expect(fixFrom(head, "Do not.")).toEqual(noSkill);
});

test("skill list names each skill, and load prints one or says why not", () => {
  const folder = kitOf({}, "# Kit");

  expect(main(["skill", "list"], folder)).toEqual({
    code: 0,
    out: "@tinkered/kit#kit\n  Use for a kit.\n\nLoad one: tinker skill load <skill>\n",
    err: "",
  });
  expect(main(["skill", "load", "@tinkered/kit#kit"], folder).out).toContain("# Kit");
  const missing = main(["skill", "load", "@tinkered/kit#none"], folder);
  expect(missing).toEqual({ code: 2, out: "", err: expect.stringContaining("none") });
});
