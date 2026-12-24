#!/usr/bin/env bash
# Continuous deployment of the playground on the box (the Dokploy docker host).
# The playground workflow runs this on the self-hosted runner, after ci passed on
# main and apps/site/dist is built (the site binary). It bakes the image for HEAD, names it
# `live`, and asks Dokploy to redeploy. The Dokploy Application has a one-line Dockerfile,
# `FROM tinkered-playground:live`. Docker Swarm runs it: the new container starts first, and the
# old one stops when the new one is healthy, so the page never stops answering.
#
# Needs: docker (the host socket), curl, jq, and the Dokploy API key in a file.
# Roll back: `docker tag tinkered-playground:<older sha> tinkered-playground:live`, then redeploy.
set -euo pipefail

: "${DOKPLOY_URL:?the Dokploy API base, such as http://dokploy:3000}"
: "${DOKPLOY_TOKEN_FILE:?the file that holds the Dokploy API key}"
LIVE_URL="${LIVE_URL:-https://playground.tini.works}"
KEEP_IMAGES="${KEEP_IMAGES:-10}"
name=tinkered-playground

sha="$(git rev-parse --short=7 HEAD)"
key="$(cat "$DOKPLOY_TOKEN_FILE")"
api() { curl -fsS -H "x-api-key: $key" -H "content-type: application/json" "$@"; }
image() { docker image inspect --format '{{.Id}}' "$name:$1" 2>/dev/null || true; }

app="$(api "$DOKPLOY_URL/api/project.all" |
  jq -r --arg name "$name" '[.. | objects | select(.applicationId? and .name? == $name) | .applicationId][0] // empty')"
if [ -z "$app" ]; then
  echo "Dokploy has no application $name" >&2
  exit 1
fi
service="$(api "$DOKPLOY_URL/api/application.one?applicationId=$app" | jq -r .appName)"

# Live means: a healthy container of the app runs the binary this run built, and the public pages
# are its pages. The home page has its text: the server draws it, so it never equals
# index.html (ADR 0222).
binary="$(sha256sum apps/site/dist/server | cut -d' ' -f1)"
page="$(sha256sum apps/site/dist/client/index.html | cut -d' ' -f1)"
is_live() {
  local container
  for container in $(docker ps --filter "label=com.docker.swarm.service.name=$service" \
    --filter health=healthy --format '{{.ID}}'); do
    [ "$(docker exec "$container" sha256sum /app/server | cut -d' ' -f1)" = "$binary" ] || continue
    [ "$(curl -fsS "$LIVE_URL/index.html" 2>/dev/null | sha256sum | cut -d' ' -f1)" = "$page" ] || continue
    [[ "$(curl -fsS "$LIVE_URL/" 2>/dev/null)" == *"<main"* ]] && return 0
  done
  return 1
}

echo "build $name:$sha"
docker build -t "$name:$sha" apps/site

# Main changed something that the site does not have in it: there is nothing to deploy.
if [ "$(image live)" = "$(image "$sha")" ] && is_live; then
  docker rmi "$name:$sha" >/dev/null
  echo "already live: the site did not change in $sha"
  exit 0
fi

echo "roll $service to $name:$sha"
docker tag "$name:$sha" "$name:live"
api -X POST "$DOKPLOY_URL/api/application.redeploy" \
  -d "$(jq -n --arg id "$app" '{applicationId: $id}')" >/dev/null

for _ in $(seq 1 60); do
  if is_live; then
    echo "live: $name:$sha"
    # Keep the newest few images, so a roll back stays one tag away.
    docker images "$name" --format '{{.Tag}} {{.CreatedAt}}' | grep -v '^live ' | sort -k2 -r |
      tail -n +"$((KEEP_IMAGES + 1))" | awk -v n="$name" '{print n":"$1}' |
      xargs -r docker rmi >/dev/null 2>&1 || true
    exit 0
  fi
  sleep 5
done

echo "$name:$sha is not live after 5 minutes. To roll back, see the top of this script." >&2
exit 1
