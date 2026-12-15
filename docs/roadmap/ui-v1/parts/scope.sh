#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")"
export TRIAL="$PWD"
export MODE=scope
cd "$(cat scope.path)"
mkdir -p logs
if ! grep -q tailwindcss apps/requests/vite.config.ts; then
sed -i '1i import tailwindcss from "@tailwindcss/vite";
 /defineConfig({/a\  plugins: [tailwindcss()],
' apps/requests/vite.config.ts
sed -i '/<head>/a\    <link rel="stylesheet" href="./host.css" />' apps/requests/index.html
fi
cat >apps/requests/host.css <<'CSS'
@import "tailwindcss" source(none);

[data-tk="intake"] button[type="submit"] {
  @apply w-full rounded-xl bg-[#1d4ed8] min-h-12;
}
CSS
grep -q "measure.sh" browser-requests.sh || sed -i '/^shot decision/i source "$TRIAL/measure.sh"' browser-requests.sh
(cd apps/requests; vp fmt vite.config.ts host.css index.html)
(cd apps/requests; node node_modules/@tinkered/cli/dist/cli.mjs check --write)
bash validate.sh apps/requests
bash check-browser.sh requests >"$TRIAL/$MODE-browser.log" 2>&1
cp "logs/requests-$MODE.png" "$TRIAL/$MODE.png"
cp apps/requests/host.css "$TRIAL/host.css"
bash hash.sh | diff -u shared.sha256 -
cmp apps/requests/cmds/client.tsx apps/repair/cmds/client.tsx
cmp "$TRIAL/scope.json" "$TRIAL/layered.json"
echo "Same computed controls, original UI and page"
