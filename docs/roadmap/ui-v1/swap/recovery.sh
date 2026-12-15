# At the first decision the demo database holds exactly one record.
node --input-type=module - "$folder/data.db" <<'JS'
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
const db = new DatabaseSync(process.argv[2]);
assert.equal(db.prepare("UPDATE records SET version=version+1").run().changes, 1);
db.close();
JS
agent-browser click '[data-tk=row-submit]'
see 'Keep my draft on the new version'
shot stale
agent-browser click 'button[aria-expanded=true]'
agent-browser wait '[data-tk=outstanding]'
agent-browser find role button click --name 'Open' --exact
agent-browser find role button click --name 'Keep my draft on the new version' --exact
agent-browser wait '[data-tk=row] [data-state=idle]'
if [ "$app" = requests ]; then
  agent-browser wait --fn 'document.querySelector("[name=note]").value==="Please check stock first"'
else
  agent-browser wait --fn 'document.querySelector("[name=technician]").value==="Ivy"'
fi
