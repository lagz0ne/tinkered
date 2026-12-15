# Check the private worklist

Run this from the repo root after `vp install`.
Use the [trial tools](../nested/README.md), pnpm
and a Node version with SQLite.

```sh
cd docs/roadmap/ui-v1/packed
bash check.sh --browser
```

The script builds the package and packs it locally.
It never publishes.
It restores the [three apps](../nested/README.md)
and moves the old UI out of the workspace.
Each app installs the same tarball.
The copy uses the Tinker release named in that tarball.
The check fails if the app and UI load different copies of Core.
Run it after that release reaches npm.
Requests and repair import the stylesheet once.
The board draws its own view.
The test pins Base UI to the same version in all three apps
so the package manager gives them one copy of the worklist.
Only requests and repair use the bundled view.
The board does not need Base UI on its own.

A separate app installs just the tarball and Zod.
It imports the worklist and screen checks.
The check fails if the package can load React,
Tinker React or Base UI there.
The [view swap](../swap/README.md) tests focus, typing
and recovery on the bundled and native controls.

The check compares the paths of the three installs.
It checks the files in `dist` after each app.
It runs the CLI, the app tests and the Vite builds.
See `logs/screens.json` in the printed folder
for what an agent can read without a browser.
Leave off `--browser` to skip browser tests.
The [purchase check](quote.patch) types each key once.
It checks the quote before sending and after a restart.
Filling the whole field after pressing Q once gave `QQ-217`.
Six more tries on the form and six on a plain input
each gave `Q-217`.
The cause is still open.

## Two result names

The Core build reserves two words used in the trial.
The private kit calls a second press `alreadyPending`.
The correction check says `fieldShown` for one visible field.
[Four expectations](results.patch) use those names.
The actions, checks and app rules stay the same.

## What the CLI can see

The UI package checks its own source graph.
An app sees the package through its built types.
There the CLI reports an unknown name for two uses.

- Requests and repair call `worklist.refresh`
  in the live update hook.
- The board reads `worklist.forms`.

[These three lines](dist-graph.patch) pin that difference.
The check never writes a new graph from the app.
The browser checks cover live changes.
The board tests check the drafts.

## The board in two tabs

The browser run starts a local server and stops it at exit.
It checks changes in two tabs with a shared worker,
then with a WebSocket.
Each check uses its own room.
The sample keeps tasks in memory.
