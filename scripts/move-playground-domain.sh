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
else
  # The same address settings as the old app has.
  domain="$(api "$DOKPLOY_URL/api/domain.byComposeId?composeId=$OLD_COMPOSE_ID" |
    jq -c --arg host "$host" --arg app "$app" '.[] | select(.host == $host) |
      {applicationId: $app, domainType: "application", host, path: (.path // "/"), port: 80, https, certificateType, customCertResolver}
      | with_entries(select(.value != null))')"
  [ -n "$domain" ] || { echo "the old app has no $host" >&2; exit 1; }
  post domain.create "$domain"
  echo "$host is on both apps"
  sleep 20
fi

# The old container needs about 10 s to stop, and until then the proxy still sends requests to it.
# So the page has 45 s to answer 10 times in a row.
old stop
echo "the old app stops"
end=$((SECONDS + 45))
answers=0
while [ "$SECONDS" -lt "$end" ]; do
  # Not `curl | grep -q`: grep stops at the match, curl then fails, and pipefail counts a miss.
  html="$(curl -fsS -m 4 "https://$host/" 2>/dev/null || true)"
  if [[ "$html" == *"<main"* ]]; then answers=$((answers + 1)); else answers=0; fi
  if [ "$answers" -ge 10 ]; then
    echo "$host is on $name"
    exit 0
  fi
  sleep 1
done
old start
echo "$host did not answer for 45 s: the old app starts again" >&2
exit 1
