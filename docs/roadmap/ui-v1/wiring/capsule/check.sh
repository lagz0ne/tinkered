#!/usr/bin/env bash
# Try each change in a copy. Leave the installed trial and its service lists intact.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
packed=$(cd "${1:?Give the folder printed by packed/check.sh}" && pwd)
(cd "$packed" && sha256sum --quiet -c logs/dist.sha256)
run=$(mktemp -d)
echo "Service checks in $run"
for app in requests repair; do
  src="$packed/apps/$app"
  mkdir "$run/$app"
  cd "$run/$app"
  cp -R "$src"/{cmds,src,tests,index.html,package.json,tsconfig.json,vite.config.ts,tinker.*} .
  ln -s "$src/node_modules" node_modules
  patch --batch --fuzz=0 -s -p1 < "$here/team.patch"
  patch --batch --fuzz=0 -s -p1 < "$here/$app.patch"
  log=$run/$app
  node_modules/.bin/vp check > "$log-check.log" 2>&1
  node_modules/.bin/tinker check --write > "$log-write.log" 2>&1
  node_modules/.bin/tinker check > "$log-cli.log" 2>&1
  node_modules/.bin/vp test run --reporter=junit --outputFile="$log.xml"
  bun test ./wire.bun.ts --reporter=junit --reporter-outfile="$log-ws.xml"
  echo "evidence: $log.xml"
  echo "evidence: $log-ws.xml"

  # A client install in the typed server config fails the type check.
  (
    cp -R "$run/$app" "$run/$app-role"
    cd "$run/$app-role"
    sed -i '1i import { ws } from "@tinkered/bun/client";' src/serve.server.ts
    sed -i 's/    implement: .*/    remote: ws.client,/' src/serve.server.ts
    if node_modules/.bin/tsc --noEmit > "$log-role.log" 2>&1; then exit 1; fi
    grep -qE 'src/serve.server.ts.*TS2322' "$log-role.log"
    echo "$app rejected the client role in the server config"
  )

  # A second socket in the command can bypass the tested host.
  cp -R "$run/$app" "$run/$app-bypass"
  cd "$run/$app-bypass"
  sed -i 's|import { host, socket } from "../src/mount.server";|import { ws } from "@tinkered/bun";\nimport { team } from "../src/startup";\nimport { installs } from "../src/serve.server";\nconst socket = ws.server({ ...team.socket, services: [team.services.changes] });\nconst host = [team, installs, socket] as const;|' cmds/server.ts
  node_modules/.bin/tsc --noEmit > "$log-types.log" 2>&1
  node_modules/.bin/vp test run --exclude tests/entry.test.ts > "$log-rest.log" 2>&1
  code=0
  node_modules/.bin/vp test run tests/entry.test.ts > "$log-bypass.log" 2>&1 || code=$?
  test "$code" = 1
  grep -q 'team.read: missing' "$log-bypass.log"
  echo "$app passed the other tests. The command test caught the missing service."
done
(cd "$packed" && sha256sum --quiet -c logs/dist.sha256)
