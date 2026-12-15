#!/usr/bin/env bash
# Run the pinned tasks against the private package from this checkout.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$here/../../../.." && pwd)
ui=$repo/packages/ui
case ${1:-} in ""|--browser) ;; *) echo 'usage: bash check.sh [--browser]' >&2; exit 2;; esac

(cd "$ui" && vp run build)
run=$(bash "$here/../nested/materialize.sh")
echo "Worklist check in $run"
cd "$run"
mkdir logs
# Drop the trial source before installing the tarball. pnpm resolves workspace versions.
mv packages/ui trial
(cd "$ui" && pnpm pack --pack-destination "$run/logs" > "$run/logs/pack.log")
mv logs/*.tgz logs/ui.tgz
tar -tzf logs/ui.tgz package/dist/index.mjs > /dev/null
sed -i 's|"@tinkered/ui": "workspace:\*"|"@tinkered/ui": "file:../../logs/ui.tgz"|' apps/*/package.json
# Use the release that pnpm packed into the UI dependency list.
tar -xOf logs/ui.tgz package/package.json > logs/ui.json
version=$(node -p 'require("./logs/ui.json").dependencies["@tinkered/core"]')
[[ $version =~ ^[0-9]+[.][0-9]+[.][0-9]+$ ]]
sed -i -E "s|(\"@tinkered/[a-z]+\": \")0[.]48[.]0\"|\\1$version\"|" apps/*/package.json
# pnpm checks the old lock before resolving the new pins in the copy.
if [ "$version" != 0.48.0 ]; then
  sed -i "/@tinkered.*@0[.]48[.]0'/ { p; s/@0[.]48[.]0'/@$version'/; }" pnpm-workspace.yaml
fi
# Keep one UI install for the three apps. The fourth has no view peers.
base=$(node -p 'require("./logs/ui.json").devDependencies["@base-ui/react"]')
[[ $base =~ ^[0-9]+[.][0-9]+[.][0-9]+$ ]]
sed -i "/^  \"dependencies\": {/a\    \"@base-ui/react\": \"$base\"," apps/*/package.json
# Install a fourth consumer with no React peers.
headless="$run/logs/headless"
mkdir "$headless"
cp logs/ui.tgz "$headless/"
cp pnpm-workspace.yaml "$headless/"
cat > "$headless/package.json" <<'JSON'
{
  "name": "headless",
  "private": true,
  "type": "module",
  "dependencies": {
    "@tinkered/ui": "file:ui.tgz",
    "zod": "4.6.2"
  }
}
JSON
vp install --no-frozen-lockfile > logs/install.log 2>&1
(
  cd "$headless"
  vp install > "$run/logs/headless.log" 2>&1
  node --input-type=module <<'JS'
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { worklist } from "@tinkered/ui";
import { inspect } from "@tinkered/ui/inspect";
import { checkCorrection } from "@tinkered/ui/testing";
const fromView = createRequire(import.meta.resolve("@tinkered/ui/view"));
for (const name of ["react", "@tinkered/react", "@base-ui/react/input"]) {
  assert.throws(() => fromView.resolve(name), { code: "MODULE_NOT_FOUND" });
}
assert.ok(worklist.send && inspect && checkCorrection);
JS
)
node --input-type=module <<'JS'
import assert from "node:assert/strict";
import { realpathSync } from "node:fs";
import { createRequire } from "node:module";
const dirs = ["requests", "repair", "cloud"].map(app => {
  const require = createRequire(process.cwd() + "/apps/" + app + "/package.json");
  const dir = realpathSync("apps/" + app + "/node_modules/@tinkered/ui");
  assert.equal(require("@tinkered/ui/package.json").private, true);
  const fromUi = createRequire(require.resolve("@tinkered/ui"));
  assert.equal(fromUi.resolve("@tinkered/core"), require.resolve("@tinkered/core"));
  assert.equal(fromUi.resolve("@base-ui/react/input"), require.resolve("@base-ui/react/input"));
  for (const entry of ["", "/view", "/contract", "/inspect", "/testing", "/style.css"]) {
    assert.ok(require.resolve("@tinkered/ui" + entry).startsWith(dir + "/dist/"));
  }
  return dir;
});
assert.equal(new Set(dirs).size, 1);
JS
grep -q '@base-ui/react/input' apps/requests/node_modules/@tinkered/ui/dist/view.mjs
find -L apps/requests/node_modules/@tinkered/ui/dist -type f -print0 |
  sort -z | xargs -0 sha256sum > logs/dist.sha256
# Pin the two result names that changed since the trial.
patch --batch -s -p1 < "$here/results.patch"
# The CLI sees declarations at this boundary. Pin the three differences.
patch --batch -s -p1 < "$here/dist-graph.patch"
for app in requests repair cloud; do
  if [ "$app" != cloud ]; then
    sed -i '1i import "@tinkered/ui/style.css";' "apps/$app/cmds/client.tsx"
  fi
  echo "Check $app"
  bash validate.sh "apps/$app"
  sha256sum --quiet -c logs/dist.sha256
done
bash inspect.sh > logs/screens.json
echo "evidence: $run/logs/screens.json"
if [ "${1:-}" = --browser ]; then
  patch --batch -s -p1 < "$here/quote.patch"
  bash check-browser.sh requests
  bash check-browser.sh repair
  bash "$here/cloud.sh" "$run"
fi
