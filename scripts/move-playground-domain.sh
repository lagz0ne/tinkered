#!/usr/bin/env bash
# One time: moves playground.tini.works from the old Dokploy Compose app to the Application
# `tinkered-playground` (Duke, 2026-12-24). The new app gets the address first, so both answer.
# Then the old app stops. If the page stops answering, the old app starts again.
set -euo pipefail

: "${DOKPLOY_URL:?the Dokploy API base, such as http://dokploy:3000}"
: "${DOKPLOY_TOKEN_FILE:?the file that holds the Dokploy API key}"
: "${OLD_COMPOSE_ID:?the compose id of the old app}"
host=playground.tini.works
name=tinkered-playground
key="$(cat "$DOKPLOY_TOKEN_FILE")"
api() { curl -fsS -H "x-api-key: $key" -H "content-type: application/json" "$@"; }
post() { api -X POST "$DOKPLOY_URL/api/$1" -d "$2" >/dev/null; }
old() { post "compose.$1" "$(jq -n --arg id "$OLD_COMPOSE_ID" '{composeId: $id}')"; }

app="$(api "$DOKPLOY_URL/api/project.all" |
  jq -r --arg name "$name" '[.. | objects | select(.applicationId? and .name? == $name) | .applicationId][0] // empty')"
[ -n "$app" ] || { echo "Dokploy has no application $name" >&2; exit 1; }

if api "$DOKPLOY_URL/api/domain.byApplicationId?applicationId=$app" | jq -e --arg host "$host" 'any(.[]; .host == $host)' >/dev/null; then
  echo "$host is on $name already"
  exit 0
fi

# The same address settings as the old app has.
domain="$(api "$DOKPLOY_URL/api/domain.byComposeId?composeId=$OLD_COMPOSE_ID" |
  jq -c --arg host "$host" --arg app "$app" '.[] | select(.host == $host) |
    {applicationId: $app, domainType: "application", host, path: (.path // "/"), port: 80, https, certificateType, customCertResolver}
    | with_entries(select(.value != null))')"
[ -n "$domain" ] || { echo "the old app has no $host" >&2; exit 1; }
post domain.create "$domain"
echo "$host is on both apps"
sleep 20

old stop
echo "the old app stops"
missed=0
for _ in $(seq 1 40); do
  if curl -fsS -m 4 "https://$host/" 2>/dev/null | grep -q "<main"; then missed=0; else missed=$((missed + 1)); fi
  if [ "$missed" -ge 3 ]; then
    old start
    echo "$host did not answer 3 times: the old app starts again" >&2
    exit 1
  fi
  sleep 1
done
echo "$host is on $name"
