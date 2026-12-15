# Test the last render

A later render can free the values that a test should count.
Unmount a group of siblings and leave the page idle.
Keep the parent open.
Collect the heap before another render.

A single view missed a second path.
An inner session can keep the outer handle alive.
Check both handles, the factory and its inputs.
Even a function that adds one can keep the whole view
when it shares a local scope with the effect.
A module function does not keep that scope.

Check a hide with the same child element.
New JSX can hide a stale handle by forcing another render.
Check what the child sees in both kinds of effect.

## What the queue showed

Use the provider probe from the local flow trials.
Run 61 pairs per build with the same probe.
Each pass mounts a session, renders a child and closes it.
The probe uses production React 19.3.0 on a simulated page.

The fastest trial used a synchronous subscription.
It failed on a stable child and 64 nested sessions.
The first trial with a number kept parent handles.
Sharing the reducer freed the parents.

The [final fix](../../docs/roadmap/idle/PROGRESS.md)
showed no clear speed change from 7c8e3356.
The median of paired changes was 1.45 percent slower.
The interval ran from 3.44 percent faster
to 3.58 percent slower.
It uses ranks 23 and 39 of the 61 changes.
