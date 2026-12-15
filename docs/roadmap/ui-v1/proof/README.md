# Run the two tasks

This folder holds a private workspace.
The files have a `.txt` suffix so the repo and the trial
can use separate copies of Tinker.
The script restores each file in a fresh folder.
The CLI checks real TypeScript under `src` and `cmds`.
It also checks the shared UI source.

Run here on Linux with Vite+, Node, Bun and agent-browser.

```bash
cd "$(bash materialize.sh)"
vp install --frozen-lockfile
bash prove-both.sh
bash check-browser.sh requests
bash check-browser.sh repair
```

Open the restored README to try either app.
The [results](../PROGRESS.md#two-tasks-with-one-ui)
include the limits of this proof.
