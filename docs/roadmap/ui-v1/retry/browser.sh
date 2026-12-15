#!/usr/bin/env bash
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
cd "$(cat "$here/work.path")"
app=requests
mode=${1:?use returned, gone, stale or needs}
case "$mode" in returned|gone|stale|needs) ;; *) exit 1;; esac
mkdir -p logs
source browser-common.sh
folder=$(mktemp -d)
server=apps/requests/src/serve.server.ts
cp "$server" "$folder/original"
cleanup(){
  if [ -n "${pid-}" ]; then kill "$pid" || :; wait "$pid" || :; fi
  cp "$folder/original" "$server"
  for u in Mia Ivy; do session "$u"; agent-browser close >/dev/null 2>&1 || :; done
}
trap cleanup EXIT
sed -i '/if (!input.requestId.trim())/i\    let lose = false;\n    if (input.action==="return") {\n      db.exec("CREATE TABLE IF NOT EXISTS attempts(body TEXT)");\n      db.prepare("INSERT INTO attempts VALUES (?)").run(JSON.stringify(input));\n      lose = db.prepare("SELECT count(*) AS n FROM attempts").get()?.n === 1;\n    }
 /if (answer.kind === "done") revision.update/i\    if (lose) { revision.update((n)=>n+1); db.exec("SELECT * FROM lost_reply"); }
' "$server"
if [ "$mode" != returned ]; then
  sed -i '/if (lose)/d' "$server"
  case "$mode" in
   gone) change="DELETE FROM records";;
   stale) change="UPDATE records SET state='Approved',version=version+1";;
   needs) change="SELECT 1";;
  esac
  sed -i "/db.exec(\"BEGIN IMMEDIATE\");/i\\    if (lose) { db.exec(\"$change\"); revision.update((n)=>n+1); db.exec(\"SELECT * FROM lost_reply\"); }" "$server"
fi
(cd apps/requests; DEMO_STORE="$folder/data.db" exec bun cmds/server.ts) >"$folder/actors" 2>&1 &
pid=$!
for n in $(seq 1 100); do grep -q '^Ash ' "$folder/actors" && break; sleep .1; done
open_user Mia
open_user Ivy
session Mia
agent-browser fill '[name=item]' 'Studio monitor'
agent-browser fill '[name=amount]' '750'
agent-browser wait '[name=quote]'
agent-browser fill '[name=quote]' 'Q-217'
agent-browser click 'button[type=submit]'
see 'Sent to Finance'
session Ivy
see 'Studio monitor'
agent-browser click '.tk-row-head'
agent-browser find role button click --name 'Send back' --exact
if [ "$mode" != needs ]; then agent-browser fill '[name=note]' 'Please check stock first'; fi
agent-browser click '.tk-row [type=submit]'
see 'Retry'
case "$mode" in
 returned) see 'Returned';;
 gone) see 'Nothing here yet';;
 stale) see 'Approved';;
esac
agent-browser wait --fn '[...document.querySelectorAll("button")].filter(b=>b.innerText==="Retry").length===1'
if [ "$mode" != gone ]; then agent-browser click '.tk-row-head'; fi
agent-browser screenshot "$here/$mode-before.png" --full
agent-browser eval '({retries:[...document.querySelectorAll("button")].filter(b=>b.innerText==="Retry").length, draftVisible:[...document.querySelectorAll("input")].some(i=>i.value.includes("check stock")),title:document.body.innerText.includes("Studio monitor")})' >"$here/$mode-before.json"
cat "$here/$mode-before.json"
if [ "$mode" = gone ]; then jq -e '.draftVisible==false and .title==false' "$here/$mode-before.json"; fi
jq -e '.retries==1' "$here/$mode-before.json"
agent-browser find role button click --name Retry --exact
agent-browser wait --fn '!document.body.innerText.includes("Retry") && !document.body.innerText.includes("Sending")'
agent-browser screenshot "$here/$mode-after.png" --full
agent-browser eval '[...document.querySelectorAll("[role=status]")].map(s=>s.innerText)' >"$here/$mode-after.json"
cat "$here/$mode-after.json"
case "$mode" in
  returned)
    see 'Returned'
    session Mia
    see 'Please check stock first'
    python3 - "$folder/data.db" <<'DB'
import sqlite3,sys
db=sqlite3.connect(sys.argv[1])
assert db.execute("SELECT state,version,note FROM records").fetchall() == [("Returned",2,"Please check stock first")]
assert db.execute("SELECT count(*) FROM receipts WHERE person='Ivy'").fetchone()[0]==1
DB
    ;;
  gone) see 'You cannot review this request.';;
  stale) see 'Already decided. Check the latest status.';;
  needs) see 'Explain what needs to change.';;
esac
if [ "$mode" != returned ]; then
  agent-browser eval '[...document.querySelectorAll("[role=status]")].map(s=>s.innerText)' >"$here/$mode-after.json"
  jq -e 'length==1' "$here/$mode-after.json"
  if [ "$mode" = needs ]; then
    agent-browser find role button click --name Open --exact
    agent-browser wait "[name=note]"
  else
    agent-browser wait --fn '!document.querySelector("[data-tk=outstanding] button")'
  fi
fi
python3 - "$folder/data.db" >"$here/$mode-same-command.json" <<'DB'
import json,sqlite3,sys
db=sqlite3.connect(sys.argv[1])
attempts=[json.loads(row[0]) for row in db.execute("SELECT body FROM attempts")]
assert len(attempts)==2 and attempts[0]==attempts[1] and attempts[0]["requestId"]
print("true")
DB
echo "One explicit retry with the same id and values"
