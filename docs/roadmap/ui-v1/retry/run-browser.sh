set -eu
cd "$(dirname "$0")"
(cd "$(cat work.path)"/apps/requests && vp build) >build.log 2>&1
result=0
for mode in "$@"; do
  if bash browser.sh "$mode" >"$mode.log" 2>&1; then echo "$mode: pass"; else tail -8 "$mode.log"|cut -c1-110; echo "$mode: fail"; result=1; fi
done
exit "$result"
