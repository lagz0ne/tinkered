#!/usr/bin/env bash
# Can tinker check see a service the server forgot? Give the folder printed by packed/check.sh.
set -euo pipefail
packed=$(cd "${1:?Give the folder printed by packed/check.sh}" && pwd)
run=$(mktemp -d)
echo "Wiring check in $run"
mkdir "$run/apps" "$run/logs"
cp "$packed"/{package.json,pnpm-workspace.yaml} "$run/"
ln -s "$packed/node_modules" "$run/node_modules"
cp -R "$packed/apps/requests" "$run/apps/"
cd "$run/apps/requests"
log=$run/logs

# Replace one exact text once, or stop.
swap() {
  node -e 'const fs = require("fs"); const [f, a, b] = process.argv.slice(1);
    const t = fs.readFileSync(f, "utf8");
    if (t.split(a).length !== 2) throw new Error(f + ": not once: " + a);
    fs.writeFileSync(f, t.replace(a, () => b));' "$@"
}
tinker() { node node_modules/@tinkered/cli/dist/cli.mjs "$@"; }
stop() { echo "STOP: $1"; exit 1; }

echo "1. Old case: the socket drops api, its import goes too"
swap cmds/server.ts 'import { api, changes } from "../src/team";' 'import { changes } from "../src/team";'
swap cmds/server.ts 'services: [api, changes]' 'services: [changes]'
vp check > "$log/1-vp.log" 2>&1 || stop "vp check failed, see $log/1-vp.log"
tinker check > "$log/1-tinker.log" 2>&1 || stop "tinker check failed, see $log/1-tinker.log"
echo "   vp check OK; $(tail -1 "$log/1-tinker.log") (the gap is real)"
cp "$packed/apps/requests/cmds/server.ts" cmds/server.ts

echo "2. One list: the socket and the three tests read services"
cat >> src/serve.server.ts <<'TS'
/** The services a transport serves. The socket and every test read this one list. */
export const services = [api, changes] as const;
TS
swap cmds/server.ts $'import { api, changes } from "../src/team";\n' ''
swap cmds/server.ts 'import { installs } from' 'import { installs, services } from'
swap cmds/server.ts 'services: [api, changes]' 'services'
for test in tests/{conformance,requests,screen}.test.ts; do
  swap "$test" 'import { installs } from' 'import { installs, services } from'
  swap "$test" 'memory.server({ services: [api, changes] })' 'memory.server({ services })'
done
vp check --fix > "$log/2-fix.log" 2>&1 || stop "vp check --fix failed, see $log/2-fix.log"
tinker graph --write > "$log/2-graph.log" 2>&1
vp check > "$log/2-vp.log" 2>&1 || stop "vp check failed, see $log/2-vp.log"
tinker check > "$log/2-tinker.log" 2>&1 || stop "false alarm: tinker check failed, see $log/2-tinker.log"
echo "   vp check OK; $(tail -1 "$log/2-tinker.log")"

echo "3. Drop api from the shared list only"
swap src/serve.server.ts '[api, changes] as const' '[changes] as const'
vp check > "$log/3-vp.log" 2>&1 || stop "vp check failed, so the miss is not proven, see $log/3-vp.log"
tsc=node_modules/typescript/bin/tsc
node "$tsc" --noEmit -p . > "$log/3-tsc.log" 2>&1 || stop "types failed, see $log/3-tsc.log"
if tinker check > "$log/3-tinker.log" 2>&1; then stop "tinker check missed the dropped api"; fi
grep -q '^tinker check: tests failed' "$log/3-tinker.log" || stop "tinker check failed before its tests"
if vp test run > "$log/3-test.log" 2>&1; then stop "the tests missed the dropped api"; fi
grep -E '^ +(Test Files|Tests) +[0-9]' "$log/3-test.log"
missing=$(grep -oE 'Error: team[.](read|preview|submit): missing' "$log/3-test.log" | sort -u)
[ "$(wc -l <<< "$missing")" = 3 ] || stop "the failures do not name all three missing RPC methods"
echo "$missing"
echo "evidence: $log/3-test.log"
