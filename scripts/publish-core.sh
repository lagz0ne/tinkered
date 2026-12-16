#!/usr/bin/env bash
# Push packages/core at HEAD to the public core repo (lagz0ne/tinkered-core)
# as one commit and the tag vVERSION. The copy must install, build, and pass
# its tests alone first. Needs KEY: the repo's write deploy key.
# DRY=1 does every step but the push.
set -euo pipefail
version=$1
tag="v$version"
repo=${REPO:-git@github.com:lagz0ne/tinkered-core.git}

if [ -n "${KEY:-}" ]; then
  key=$(mktemp)
  trap 'rm -f "$key"' EXIT
  printf '%s\n' "$KEY" > "$key"
  export GIT_SSH_COMMAND="ssh -i $key -o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new"
fi

if git ls-remote --exit-code --tags "$repo" "refs/tags/$tag" > /dev/null; then
  echo "$tag is in the core repo already."
  exit 0
fi

dir=$(mktemp -d)
git clone -q --depth 1 "$repo" "$dir"
node scripts/export-core.mjs "$dir" HEAD
command -v pnpm > /dev/null || npm install --global pnpm@12.4.1
(cd "$dir" && pnpm install && pnpm build && pnpm test)

cd "$dir"
export GIT_AUTHOR_NAME="Duke Dao" GIT_COMMITTER_NAME="Duke Dao"
export GIT_AUTHOR_EMAIL=15101444+lagz0ne@users.noreply.github.com
export GIT_COMMITTER_EMAIL=$GIT_AUTHOR_EMAIL
git add -A
git -c commit.gpgsign=false commit -q --allow-empty -m "Tinker core $version"
git tag "$tag"
if [ "${DRY:-}" = 1 ]; then
  git log --stat -1 | tail -5
  echo "DRY: would push main and $tag to $repo"
  exit 0
fi
git push -q origin main "$tag"
echo "Pushed $tag to $repo."
