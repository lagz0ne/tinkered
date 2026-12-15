#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
proof=$(realpath "${1:?pass the path to proof/materialize.sh}")
source=$PWD
out=$(mktemp -d)
echo "Retry trial at $out"
cp browser.sh run-browser.sh "$out/"
cd "$out"
bash "$proof" >work.path
work=$(cat work.path)
cd "$work"
sha256sum -c shared.sha256
patch -p1 <"$source/retry.patch"
vp install --frozen-lockfile
mkdir -p logs
for project in packages/ui apps/requests apps/repair; do
  bash validate.sh "$project"
done
cd "$out"
bash run-browser.sh returned gone stale needs
cd "$work"
bash check-browser.sh requests
bash check-browser.sh repair
