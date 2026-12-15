#!/usr/bin/env bash
# In one disposable app, leave the model intact and omit its quote control.
set -euo pipefail
green=$(cd "${1:?Give the folder from swap/check.sh}" && pwd)
broken=$(mktemp -d)
mkdir "$broken/apps"
cd "$broken"
cp "$green/register"/{package.json,pnpm-workspace.yaml} .
ln -s "$green/register/node_modules" node_modules
cp -R "$green/register/apps/requests" apps/
cd apps/requests
sed -i 's/{fields.map(/{fields.filter((f) => f.key !== "quote").map(/' src/register.tsx
grep -Fq 'f.key !== "quote"' src/register.tsx
if vp test run tests/screen.test.ts --reporter=junit --outputFile="$broken/missing.xml" > "$broken/missing.log" 2>&1; then
  echo "A missing control passed" >&2
  exit 1
fi
grep -q 'tests="2".*failures="1"' "$broken/missing.xml"
grep -q 'expected 2 to be 3' "$broken/missing.xml"
echo "evidence: $broken/missing.xml"
