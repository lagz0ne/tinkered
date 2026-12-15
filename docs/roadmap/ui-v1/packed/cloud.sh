#!/usr/bin/env bash
# Use the fresh build and a new room for each pair of tabs.
set -euo pipefail
cd "${1:?pass the folder from check.sh}"
(cd apps/cloud && HOST=127.0.0.1 PORT=0 exec bun cmds/server.ts) > logs/cloud-host.log 2>&1 &
pid=$!
trap 'kill "$pid" 2>/dev/null || true; wait "$pid" || true' EXIT
for n in {1..100}; do
  if grep -q '^tasks on ' logs/cloud-host.log; then break; fi
  sleep .1
done
PREVIEW_URL=$(sed -n 's|^tasks on \(http://127\.0\.0\.1:[0-9]*\)/$|\1|p' logs/cloud-host.log)
test -n "$PREVIEW_URL" || { cat logs/cloud-host.log; exit 1; }
export PREVIEW_URL
for host in worker ws; do
  for flow in conflict nested exercise; do
    echo "$host $flow"
    bash "$flow.sh" "$host" > "logs/$host-$flow.log" 2>&1 || {
      tail -15 "logs/$host-$flow.log"
      exit 1
    }
  done
done
