#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
out=$(mktemp -d)
while IFS= read -r -d '' path; do
  name=${path#files/}
  mkdir -p "$out/$(dirname "$name")"
  cp "$path" "$out/${name%.txt}"
done < <(find files -type f -name '*.txt' -print0)
printf '%s\n' "$out"
