#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")"
proof=$(realpath "${1:?path to materialize.sh}")
out=$(mktemp -d)
cp prepare.sh verify.sh scope.sh measure.sh "$out/"
echo "Trial folder $out"
cd "$out"
for path in work scope; do
  bash "$proof" > "$path.path"
  (
    cd "$(cat "$path.path")"
    vp install --frozen-lockfile
    cd apps/requests
    vp add -D tailwindcss@4.3.5 @tailwindcss/vite@4.3.5
  )
done
bash prepare.sh
bash verify.sh
bash scope.sh
