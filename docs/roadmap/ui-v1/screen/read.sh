#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
source=$PWD
work=$(bash ../proof/materialize.sh)
echo "$work" >&2
cp inspect.sh "$work/"
cd "$work"
patch -s -p1 < "$source/../retry/retry.patch"
patch -s -p1 < "$source/read.patch"
vp install --frozen-lockfile >&2
bash inspect.sh
