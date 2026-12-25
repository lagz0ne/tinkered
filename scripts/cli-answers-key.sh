#!/bin/sh
# Names the store of the answers that the cli's tests keep (ADR 0170 d22, d34).
# `tools`: what an answer depends on and its own key does not hold: the
# lockfile, our lint rules, and the packages an app of the tests links. A
# release moves only their versions, and no tool reads those.
# `key`: with the cli's code and tests too, so a new test's answers get in.
set -e
cd "$(dirname "$0")/.."
hash() { sha256sum | cut -c1-16; }

manifests=$(jq -S 'del(.version)' packages/*/package.json | hash)
linked=$(git ls-files -s -- pnpm-lock.yaml 'packages/*/src/*' ':!packages/cli/src/*' \
  packages/cli/lint packages/cli/budget packages/cli/tests/tool-memo.ts | hash)
cli=$(git ls-files -s -- packages/cli/src packages/cli/tests | hash)

echo "tools=cli-answers/$manifests-$linked/"
echo "key=cli-answers/$manifests-$linked/$cli"
