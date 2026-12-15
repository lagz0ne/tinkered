#!/usr/bin/env bash
# Use the folder printed by packed/check.sh. Leave the three installed apps intact.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
packed=$(cd "${1:?Give the installed worklist folder}" && pwd)
(cd "$packed" && sha256sum --quiet -c logs/dist.sha256)
run=$(mktemp -d)
echo "Discovery check in $run"
mkdir "$run/apps"
cp "$packed"/{package.json,pnpm-workspace.yaml} "$run/"
ln -s "$packed/node_modules" "$run/node_modules"

for app in requests repair; do
  cp -R "$packed/apps/$app" "$run/apps/"
  cd "$run/apps/$app"
  cp "$here/discovery.test.ts.txt" tests/discovery.test.ts
  echo "Check $app"
  vp check
  node node_modules/@tinkered/cli/dist/cli.mjs graph --write
  node node_modules/@tinkered/cli/dist/cli.mjs check
  vp test run --reporter=junit --outputFile="$run/$app.xml"
  echo "evidence: $run/$app.xml"
done

node --input-type=module <<'JS'
import assert from "node:assert/strict";
import { command, field } from "@tinkered/ui/contract";
const photo = new File([Uint8Array.of(1, 2, 3)], "press.png", { type: "image/png" });
const request = { requestId: "123", action: "finish", id: "r1", version: 1 };
assert.equal(field.safeParse({ type: "file", key: "photo", label: "Photo", required: true }).success, false);
assert.equal(command.safeParse({ ...request, values: { note: "Repaired", photo } }).success, false);
assert.equal(command.safeParse({ ...request, values: { note: "Repaired", photo: "photo-4" } }).success, true);
JS
(cd "$packed" && sha256sum --quiet -c logs/dist.sha256)
