import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { afterAll, expect, test } from "vitest";

import { main } from "@/index";

const folders: string[] = [];

/**
 * A registry in a Node of its own, as `main` waits for the child it starts: `/missing`
 * answers 404, `/hang` never answers. It prints its port, then a port it freed: no one
 * listens there.
 */
const registry = spawn("node", [
  "-e",
  [
    'const server = require("node:http").createServer((request, response) => {',
    '  if (request.url === "/missing") response.writeHead(404).end();',
    "});",
    'const spare = require("node:net").createServer();',
    'spare.listen(0, "127.0.0.1", () => {',
    "  const freed = spare.address().port;",
    "  spare.close();",
    '  server.listen(0, "127.0.0.1", () => console.log(server.address().port + " " + freed));',
    "});",
  ].join("\n"),
]);

const [ports] = (await once(registry.stdout, "data")) as [Buffer];
const [port, freed] = String(ports).trim().split(" ");
const host = `http://127.0.0.1:${port}`;

afterAll(() => {
  registry.kill();
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});

/**
 * A fake `bun` and a fake `pnpm` on `PATH`: an install notes its words where it runs, and puts
 * in `node_modules` the CLI version that `package.json` pins there, or in a folder of its
 * `workspaces` (0.36.12 when none pins one). `bun` puts it where it runs, `pnpm` in the folder
 * that pins it. That CLI prints how it was started, notes it in `from.log`, and exits 3.
 * A fake `yarn` installs nothing.
 */
const tools = mkdtempSync(join(tmpdir(), "tinker-fake-bun-"));
folders.push(tools);

writeFileSync(
  join(tools, "install.mjs"),
  [
    'import { mkdirSync, readFileSync, writeFileSync } from "node:fs";',
    'const read = (folder) => JSON.parse(readFileSync(folder + "/package.json", "utf8"));',
    "const specOf = ({ dependencies = {}, devDependencies = {} }) =>",
    '  devDependencies["@tinkered/cli"] ?? dependencies["@tinkered/cli"];',
    'const folders = [".", ...(read(".").workspaces ?? [])];',
    'const owner = folders.find((folder) => specOf(read(folder)) !== undefined) ?? ".";',
    'const version = /^[~^]?(\\d+\\.\\d+\\.\\d+)$/.exec(specOf(read(owner)) ?? "")?.[1] ?? "0.36.12";',
    'const into = (process.argv[2] === "member" ? owner : ".") + "/node_modules/@tinkered/cli";',
    'mkdirSync(into + "/dist", { recursive: true });',
    'const cli = { name: "@tinkered/cli", version, bin: { tinker: "./dist/cli.mjs" } };',
    'writeFileSync(into + "/package.json", JSON.stringify(cli));',
    'const said = "tinker " + version + ": ";',
    "const bin = [",
    "  'import { writeFileSync } from \"node:fs\";',",
    "  'const words = process.argv.slice(2).join(\" \");',",
    '  \'writeFileSync("from.log", words + "\\\\n");\',',
    '  "console.log(" + JSON.stringify(said) + " + words);",',
    '  "process.exitCode = 3;",',
    "];",
    'writeFileSync(into + "/dist/cli.mjs", bin.join("\\n") + "\\n");',
    "",
  ].join("\n"),
);

for (const [tool, where] of [
  ["bun", "top"],
  ["pnpm", "member"],
] as const) {
  const install = `node ${join(tools, "install.mjs")} ${where}`;
  writeFileSync(
    join(tools, tool),
    ["#!/bin/sh", `echo "${tool} $*" >> install.log`, install, ""].join("\n"),
    { mode: 0o755 },
  );
}

writeFileSync(join(tools, "yarn"), "#!/bin/sh\n", { mode: 0o755 });

/** An app on 0.36.12: two prefixes, one pin, and a package that is not Tinker's. */
const manifest = {
  name: "app",
  private: true,
  dependencies: { "@tinkered/core": "^0.36.12", react: "^19.0.0" },
  devDependencies: { "@tinkered/cli": "0.36.12", "@tinkered/react": "~0.36.12" },
};

const manifestText = `${JSON.stringify(manifest, null, 2)}\n`;

/** A fresh app with these files, in no git repo. */
function appOf(files: Record<string, string>) {
  const folder = mkdtempSync(join(tmpdir(), "tinker-upgrade-install-"));
  folders.push(folder);
  for (const [path, text] of Object.entries({ "package.json": manifestText, ...files })) {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), text);
  }
  return folder;
}

/** The test's own variables with no `GIT_` one: a commit hook sets them for another repo. */
const gitFree = Object.fromEntries(
  Object.entries(process.env).filter(([name]) => !name.startsWith("GIT_")),
);

/** A fresh workspace, a repo of its own: the app in `app`, and this lockfile at its top. */
function workspaceOf(lockfile: string) {
  const top = appOf({
    "package.json": JSON.stringify({ private: true, workspaces: ["app"] }),
    "app/package.json": manifestText,
    [lockfile]: "\n",
  });
  execFileSync("git", ["init", "-q"], { cwd: top, env: gitFree });
  return top;
}

/** A run of the 0.36.12 CLI, whose registry says npm's latest is `latest`. */
const selfWith = (latest: string) => ({
  version: "0.36.12",
  env: { PATH: `${tools}:${process.env.PATH}` },
  registry: `data:application/json,${encodeURIComponent(JSON.stringify({ version: latest }))}`,
  now: 0,
});

const read = (folder: string, path: string) => readFileSync(join(folder, path), "utf8");

test(
  "upgrade writes npm's latest into each @tinkered/* key, installs, and starts the new CLI with --from",
  { timeout: 60_000 },
  () => {
    const folder = appOf({ "bun.lock": "{}\n" });

    const { code, out } = main(["upgrade", folder], "/", selfWith("0.38.0"));

    expect(JSON.parse(read(folder, "package.json"))).toEqual({
      ...manifest,
      dependencies: { "@tinkered/core": "^0.38.0", react: "^19.0.0" },
      devDependencies: { "@tinkered/cli": "0.38.0", "@tinkered/react": "~0.38.0" },
    });
    expect(read(folder, "install.log")).toBe("bun install\n");
    expect(out).toBe(
      "tinker upgrade: 0.36.12 to 0.38.0 (3 packages)\n" +
        "ran: bun install\n" +
        "tinker 0.38.0: upgrade . --from 0.36.12\n",
    );
    expect(code).toBe(3);
  },
);

test.each([
  ["bun.lock", "bun"],
  ["pnpm-lock.yaml", "pnpm"],
])(
  "upgrade in a workspace's app installs where %s is, and starts the new CLI in the app",
  { timeout: 60_000 },
  (lockfile, tool) => {
    const top = workspaceOf(lockfile);
    const app = join(top, "app");

    const { code, out } = main(["upgrade", app], "/", selfWith("0.38.0"));

    expect(JSON.parse(read(app, "package.json"))).toEqual({
      ...manifest,
      dependencies: { "@tinkered/core": "^0.38.0", react: "^19.0.0" },
      devDependencies: { "@tinkered/cli": "0.38.0", "@tinkered/react": "~0.38.0" },
    });
    expect(read(top, "install.log")).toBe(`${tool} install\n`);
    expect(read(app, "from.log")).toBe("upgrade . --from 0.36.12\n");
    expect(out).toBe(
      "tinker upgrade: 0.36.12 to 0.38.0 (3 packages)\n" +
        `ran: ${tool} install at ${top}\n` +
        "tinker 0.38.0: upgrade . --from 0.36.12\n",
    );
    expect(code).toBe(3);
  },
);

test("upgrade on npm's latest version says it is up to date", { timeout: 60_000 }, () => {
  const folder = appOf({ "bun.lock": "{}\n" });

  const { code, out } = main(["upgrade", folder], "/", selfWith("0.36.12"));

  expect(out).toBe("tinker 0.36.12 is up to date.\n");
  expect(read(folder, "package.json")).toBe(manifestText);
  expect(code).toBe(0);
});

test.each([
  [
    "no connection",
    `http://127.0.0.1:${freed}/latest`,
    "no connection to the registry (ECONNREFUSED)",
  ],
  ["an HTTP error", `${host}/missing`, "the registry answered 404 Not Found"],
  ["no answer", `${host}/hang`, "the registry gave no answer in 10 s"],
  ["no version", "data:application/json,{}", "the registry's answer has no version"],
])(
  "upgrade with %s from the registry is exit 2 and says so",
  { timeout: 60_000 },
  (_, registry, why) => {
    const folder = appOf({ "bun.lock": "{}\n" });

    const { code, err } = main(["upgrade", folder], "/", { ...selfWith("0.38.0"), registry });

    expect(err).toBe(`tinker upgrade: cannot read the latest version: ${why}\n`);
    expect(read(folder, "package.json")).toBe(manifestText);
    expect(code).toBe(2);
  },
);

test(
  "upgrade whose install keeps the old CLI is exit 2 and names the keys that pin no version",
  { timeout: 60_000 },
  () => {
    const kept = {
      dependencies: { "@tinkered/core": ">=0.36.0" },
      devDependencies: { "@tinkered/cli": "latest", "@tinkered/react": "~0.36.12" },
    };
    const folder = appOf({ "bun.lock": "{}\n", "package.json": JSON.stringify(kept) });

    const { code, out, err } = main(["upgrade", folder], "/", selfWith("0.38.0"));

    expect(out).toBe("tinker upgrade: 0.36.12 to 0.38.0 (1 package)\nran: bun install\n");
    expect(err).toBe(
      "tinker upgrade: bun install left @tinkered/cli at 0.36.12, not 0.38.0; " +
        'these keys pin no version: @tinkered/core ">=0.36.0", @tinkered/cli "latest"\n',
    );
    expect(code).toBe(2);
  },
);

test(
  "upgrade whose install puts no CLI in node_modules is exit 2 and says so",
  { timeout: 60_000 },
  () => {
    const folder = appOf({ "yarn.lock": "\n" });

    const { code, err } = main(["upgrade", folder], "/", selfWith("0.38.0"));

    expect([code, err]).toEqual([
      2,
      "tinker upgrade: yarn install left no @tinkered/cli in node_modules\n",
    ]);
  },
);

test(
  "upgrade with a package.json that is no JSON is exit 2 in one line",
  { timeout: 60_000 },
  () => {
    const folder = appOf({ "bun.lock": "{}\n", "package.json": '{ "name": ' });

    const { code, out, err } = main(["upgrade", folder], "/", selfWith("0.38.0"));

    expect([code, out, err]).toEqual([
      2,
      "",
      `tinker upgrade: package.json at ${folder} is no JSON\n`,
    ]);
  },
);

test("upgrade with no lockfile, or two, is exit 2 and names them", { timeout: 60_000 }, () => {
  const none = appOf({});
  const two = appOf({ "bun.lock": "{}\n", "yarn.lock": "\n" });

  const missing = main(["upgrade", none], "/", selfWith("0.38.0"));
  const both = main(["upgrade", two], "/", selfWith("0.38.0"));

  expect([missing.code, missing.err]).toEqual([
    2,
    `tinker upgrade: no lockfile at ${none}: bun.lock, bun.lockb, pnpm-lock.yaml, yarn.lock, package-lock.json\n`,
  ]);
  expect([both.code, both.err]).toEqual([
    2,
    `tinker upgrade: two package managers at ${two}: bun.lock, yarn.lock; keep one\n`,
  ]);
});

test(
  "upgrade reads no lockfile above the repo's top, and none above an app in no repo",
  { timeout: 60_000 },
  () => {
    const outer = appOf({
      "bun.lock": "{}\n",
      "repo/app/package.json": manifestText,
      "bare/package.json": manifestText,
    });
    execFileSync("git", ["init", "-q"], { cwd: join(outer, "repo"), env: gitFree });
    const roots = [join(outer, "repo", "app"), join(outer, "bare")];

    const errs = roots.map((root) => main(["upgrade", root], "/", selfWith("0.38.0")).err);

    expect(errs).toEqual(
      roots.map(
        (root) =>
          `tinker upgrade: no lockfile at ${root}: bun.lock, bun.lockb, pnpm-lock.yaml, yarn.lock, package-lock.json\n`,
      ),
    );
  },
);
