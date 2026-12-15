#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p logs
export TRIAL_JSON="$PWD/logs/screen-$$.json"
cd apps/requests
vp test run tests/screen.test.ts -t 'View comparison false' >&2
cat "$TRIAL_JSON"
