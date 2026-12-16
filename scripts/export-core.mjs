/**
 * Writes the public core repo (lagz0ne/tinkered-core) from one commit of this repo:
 * packages/core, plus a root that installs and builds it alone. Keeps `.git` in the
 * target, so a clone of the public repo can be the target.
 * Usage: node scripts/export-core.mjs <target> [rev]
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [target, rev = "HEAD"] = process.argv.slice(2);
if (!target) throw new Error("usage: node scripts/export-core.mjs <target> [rev]");
const PUBLIC = "https://github.com/lagz0ne/tinkered-core";
const git = (...args) => execFileSync("git", args, { maxBuffer: 1 << 28 });
const show = (path) => git("show", `${rev}:${path}`).toString();

mkdirSync(target, { recursive: true });

for (const name of readdirSync(target)) {
  if (name !== ".git") rmSync(join(target, name), { recursive: true, force: true });
}

execFileSync("tar", ["-x", "-C", target], { input: git("archive", rev, "packages/core") });

const core = join(target, "packages/core");
const pkg = JSON.parse(readFileSync(join(core, "package.json"), "utf8"));
pkg.homepage = `${PUBLIC}#readme`;
pkg.bugs = { url: `${PUBLIC}/issues` };
pkg.author = "Duke Dao";
pkg.repository = { type: "git", url: `git+${PUBLIC}.git`, directory: "packages/core" };
/** It checks the build with a tool that lives only in the private repo. */
delete pkg.scripts.size;
writeFileSync(join(core, "package.json"), `${JSON.stringify(pkg, null, 2)}\n`);

/** The workspace file, cut to Core: its catalog entries, the overrides, and the build rules. */
const used = new Set(
  Object.entries({ ...pkg.dependencies, ...pkg.devDependencies })
    .filter(([, spec]) => spec === "catalog:")
    .map(([name]) => name),
);

const lines = show("pnpm-workspace.yaml").split("\n");

/** An override that points at the catalog needs its entry too: `a>typescript: "catalog:"`. */
for (const line of lines) {
  const hit = /^  "?([^"]+?)"?: "catalog:"$/.exec(line);
  if (hit) {
    used.add(
      hit[1]
        .split(">")
        .pop()
        .replace(/(.)@.*$/, "$1"),
    );
  }
}

const out = ["packages:", "  - packages/core", ""];
let section = "";

for (const line of lines) {
  if (/^\S/.test(line)) section = line.split(":")[0];
  if (section === "packages" || section === "patchedDependencies") continue;
  if (section === "catalog" && /^  \S/.test(line)) {
    const key = line.trim().split(/:\s/)[0].replaceAll('"', "");
    if (!used.has(key)) continue;
  }
  out.push(line);
}

writeFileSync(join(target, "pnpm-workspace.yaml"), `${out.join("\n").trim()}\n`);

const root = JSON.parse(show("package.json"));

const rootPkg = {
  name: "tinkered-core-repo",
  private: true,
  type: "module",
  scripts: {
    build: "pnpm --dir packages/core build",
    test: "pnpm --dir packages/core test",
    "test:dist": "pnpm --dir packages/core test:dist",
  },
  devEngines: root.devEngines,
  engines: root.engines,
};

writeFileSync(join(target, "package.json"), `${JSON.stringify(rootPkg, null, 2)}\n`);

/** The README, with its links into the private repo taken out. */
let readme = readFileSync(join(core, "README.md"), "utf8")
  .replace(/Each release also attaches[\s\S]*?lists them\.\n\n/, "")
  .replace(/- The walk-through:[\s\S]*?`examples\/welcome`\.\n/, "");

if (readme.includes("../../")) throw new Error("README still links into the private repo");
writeFileSync(join(core, "README.md"), readme);
writeFileSync(join(target, "README.md"), readme);

const year = new Date().getFullYear();

const license = `MIT License

Copyright (c) ${year} Duke Dao

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
`;

writeFileSync(join(target, "LICENSE"), license);
writeFileSync(join(core, "LICENSE"), license);
writeFileSync(join(target, ".gitignore"), "node_modules\ndist\n.stryker-tmp\nreports\n*.log\n");

console.log(
  `core ${pkg.version} from ${git("rev-parse", "--short", rev).toString().trim()} -> ${target}`,
);
