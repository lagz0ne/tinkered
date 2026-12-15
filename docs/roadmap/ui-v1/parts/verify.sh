#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")"
export TRIAL="$PWD"
cd "$(cat work.path)"
if ! grep -q 'measure.sh' browser-requests.sh; then
  sed -i '/^shot decision/i source "$TRIAL/measure.sh"' browser-requests.sh
fi
for MODE in plain layered; do
  export MODE
  if [ "$MODE" = plain ]; then
    sed -i 's|import "./components.css";|import "./desk.css";|' packages/ui/src/view.tsx
  else
    printf '%s\n' '@import "./desk.css" layer(components);' > packages/ui/src/components.css
    sed -i 's|import "./desk.css";|import "./components.css";|' packages/ui/src/view.tsx
  fi
  (cd apps/requests; vp build) >"$TRIAL/$MODE-build.log" 2>&1
  bash check-browser.sh requests >"$TRIAL/$MODE-browser.log" 2>&1
  cp "logs/requests-$MODE.png" "$TRIAL/$MODE.png"
  cat "$TRIAL/$MODE.json"
done
jq -e -s '.[0].buyer.color=="rgb(47, 91, 69)" and .[1].buyer.color=="rgb(29, 78, 216)" and .[1].buyer.full and .[1].buyer.height=="48px" and .[1].buyer.radius=="12px" and .[1].reviewer==.[0].reviewer and .[1].reviewer.color=="rgb(47, 91, 69)" and (.[1].reviewer.full|not)' "$TRIAL/plain.json" "$TRIAL/layered.json"
bash validate.sh packages/ui
bash validate.sh apps/requests
