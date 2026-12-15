#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
source=$PWD
out=$(bash ../proof/materialize.sh)
cp ../screen/inspect.sh "$out/"
cd "$out"
patch --batch -s -p1 < "$source/../retry/retry.patch"
patch --batch -s -p1 < "$source/../screen/read.patch"
patch --batch -s -p1 < "$source/worklist.patch"
printf '%s\n' "$out"
