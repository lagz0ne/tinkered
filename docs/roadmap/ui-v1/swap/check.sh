#!/usr/bin/env bash
# Compare the same controls and tasks on two views of one private package.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
packed=$(cd "${1:?Give the folder from packed/check.sh}" && pwd)
case ${2:-} in ""|--browser) ;; *) exit 2 ;; esac
(cd "$packed" && sha256sum --quiet -c logs/dist.sha256)
run=$(mktemp -d)
echo "Swap check in $run"
for view in bundled register; do
  mkdir -p "$run/$view"/{apps,logs}
  cd "$run/$view"
  cp "$packed"/{package.json,pnpm-workspace.yaml,validate.sh} .
  ln -s "$packed/node_modules" node_modules
  if [[ ${2:-} == --browser ]]; then
    cp "$packed"/{browser-*.sh,check-browser.sh} .
    sed -i "/^shot decision$/r $here/recovery.sh" browser-requests.sh
    sed -i "/^shot assign$/r $here/recovery.sh" browser-repair.sh
    sed -i "s/nested-proof-/swap-proof-/" browser-common.sh
    if grep -q 'fill .*Q-217' browser-requests.sh; then
      patch --batch -s -p1 < "$here/../packed/quote.patch"
    fi
    # Use the same part and accessibility hooks, independent of CSS.
    sed -i -e 's/\.tk-row-head/button[aria-expanded]/g' \
      -e 's/\.tk-row/[data-tk=row]/g' -e 's/\.tk-chip/button[aria-pressed]/g' browser-*.sh
  fi
  for app in requests repair; do
    echo "Check $view in $app"
    cp -R "$packed/apps/$app" apps/
    (
      cd "apps/$app"
      cp "$packed/apps/requests/tests/compare.ts" tests/
      cp "$here/../discovery/discovery.test.ts.txt" tests/discovery.test.ts
      patch --batch -s -p1 < "$here/controls.patch"
      if [[ $view == register ]]; then
        cp "$here/register.tsx.txt" src/register.tsx
        cp "$here/register.css.txt" src/register.css
        sed -i 's|@tinkered/ui/view|../src/register|' cmds/client.tsx tests/compare.ts
        if grep -E "^import " src/register.tsx | grep -vE '"(react|@tinkered/react|@tinkered/ui(/contract)?|[.]/register[.]css)";$'; then exit 1; fi
        grep -q 'from "../src/register"' cmds/client.tsx
        grep -q 'from "../src/register"' tests/compare.ts
      fi
      node node_modules/@tinkered/cli/dist/cli.mjs graph --write
    )
    TRIAL_JSON="$PWD/logs/screens.json" bash validate.sh "apps/$app"
    sha256sum --quiet -c "$packed/logs/dist.sha256"
    echo "evidence: $PWD/logs/$app.xml"
    if [[ ${2:-} == --browser ]]; then
      bash check-browser.sh "$app"
      echo "evidence: $PWD/logs/$app-mobile.png"
    fi
  done
  test -s logs/screens.json
done
bash "$here/missing.sh" "$run"
