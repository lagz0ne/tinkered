import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { afterAll, expect, test } from "vite-plus/test";

import { main } from "@/index";

const folders: string[] = [];

afterAll(() => {
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});

/**
 * A fake `bun` on `PATH`: its install notes its words, and puts a CLI 0.38.0 in
 * `node_modules` that prints how it was started and exits 3.
 */
const tools = mkdtempSync(join(tmpdir(), "tinker-fake-bun-"));
folders.push(tools);

writeFileSync(
  join(tools, "bun"),
  [
    "#!/bin/sh",
    'echo "bun $*" >> install.log',
    "mkdir -p node_modules/@tinkered/cli/dist",
    `printf '%s' '{"name":"@tinkered/cli","version":"0.38.0","bin":{"tinker":"./dist/cli.mjs"}}' > node_modules/@tinkered/cli/package.json`,
    `printf '%s\\n' 'console.log("tinker 0.38.0: " + process.argv.slice(2).join(" ")); process.exitCode = 3;' > node_modules/@tinkered/cli/dist/cli.mjs`,
    "",
  ].join("\n"),
  { mode: 0o755 },
);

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
      "tinker upgrade: 0.36.12 to 0.38.0: 3 packages in package.json, then bun install\n" +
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

test("upgrade with no answer from the registry is exit 2", { timeout: 60_000 }, () => {
  const folder = appOf({ "bun.lock": "{}\n" });

  const { code, err } = main(["upgrade", folder], "/", {
    ...selfWith("0.38.0"),
    registry: "http://127.0.0.1:9/latest",
  });

  expect(err).toMatch(/^tinker upgrade: cannot read the latest version: .+\n$/);
  expect(read(folder, "package.json")).toBe(manifestText);
  expect(code).toBe(2);
});

test("upgrade with no lockfile, or two, is exit 2 and names them", { timeout: 60_000 }, () => {
  const none = appOf({});
  const two = appOf({ "bun.lock": "{}\n", "yarn.lock": "\n" });

  const missing = main(["upgrade", none], "/", selfWith("0.38.0"));
  const both = main(["upgrade", two], "/", selfWith("0.38.0"));

  expect([missing.code, missing.err]).toEqual([
    2,
    "tinker upgrade: no lockfile: bun.lock, bun.lockb, pnpm-lock.yaml, yarn.lock, package-lock.json\n",
  ]);
  expect([both.code, both.err]).toEqual([
    2,
    "tinker upgrade: two package managers: bun.lock, yarn.lock; keep one\n",
  ]);
});
