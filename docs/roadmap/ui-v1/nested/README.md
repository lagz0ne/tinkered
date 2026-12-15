# Worklist with nested tasks

This is a private trial of proposed ADR 0210.
The patch adds the cloud app to the screen trial.
It also moves all three apps to the same local UI package.

Restore this trial from here.
Use Node with SQLite, Vite+, Bash and GNU patch.

```sh
out=$(bash materialize.sh)
cd "$out"
vp install --frozen-lockfile
bash prove-both.sh
```

The script checks all three apps and the package.
It checks the package digest between runs.
It writes a purchase screen read to `logs/screens.json`.
The cloud app has its own read in `src/bridge.ts`.
The board test reads the groups without a browser.

Start the sample board in another shell.
Run this from the restored folder.

```sh
cd apps/cloud
bun cmds/server.ts
```

The server listens on port 4371 by default.
For the browser checks use Bun and agent-browser.
Run these from the restored folder.

```sh
bash check-browser.sh requests
bash check-browser.sh repair
for host in worker ws
do
  bash exercise.sh "$host"
  bash conflict.sh "$host"
  bash nested.sh "$host"
done
```

Each run uses a fresh board with sample tasks.
There is no sign-in or lasting store on the board.
Retry covers a lost reply on a working link.
Reload drops the draft and the retry id.
A full disconnect needs a reload.
