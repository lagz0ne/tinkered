# Repeat the performance review

Start at `699718ad`.
Use Node 26.13.1 and the built packages.
Count work and held values.
These counts do not measure time.

## Rows and waits

Move a window of two rows 500 times.
The cell kept 502 rows before the fix.
It now keeps two.
A second window keeps only the rows it still shows.

Stop a project reader while a key reader stays.
Let the late answer arrive, then stop the key reader.
After 100 projects, the cell kept 1,500 rows before the fix.
It now keeps none.

Hold the first load.
Ask for a key and its project in turn.
With 128 more loads, the number of links fell from 2,208 to 192.
All links went away when the loads ended.
All 480 orders of five replies kept the right answer and waits.

A reader can join while a value watcher runs.
A new key can use the answer of the project it joins.
A replacement window must wait for its own answer.

## Readers and writes

A watcher that leaves and joins again heard one write 128 times.
It now hears that write once.
New child sessions wait for the next round.
Repeated writes reach the same limit as named writes.

Close 128 sessions during one load.
The load kept 128 readers before the fix.
It now keeps none.
A caller that already has a watch can still get its own error.
Its promise must last until the answer.

Read a graph with 12 levels of shared inputs.
A read visited the inputs 16,381 times before the fix.
It now makes 49 visits and gives the same value.
The next read checks again, even inside a batch.

## React

Keep a request open and leave 128 views before they subscribe.
After collection, the number of old values fell from 128 to zero.
The last view can leave while a sibling still reads the same key.

The next check used 512 keys for one load.
The number of promises fell from 512 to one.
With 128 keys, React made one retry in place of 128.
A view that stays on screen still gets its updates and callbacks
while the next view waits.

## Streams

Make the finish hook throw before the caller gets a reader.
All 100 workers stayed open before the fix.
All now stop.
Check both local calls and calls over the memory backend.
Repeat with a break and with a session close.
All 300 workers stopped and left no listener on the caller.

## Checks

Run the two memory checks from the root.

```sh
node --expose-gc docs/roadmap/sweep/check.mjs
```

These charts had zero breaks.

- Rows ran 3 rules in 13 states.
- RemotePart with member.cfg ran 5 rules in 2,860 states.
- Round ran 13 rules in 7,260 states.
- KeyedResource with watch.cfg ran 6 rules in 24,044 states.
- KeyedCleanup ran 5 rules in 26 states.
- RpcStream ran 10 rules in 406 states.
- UseRun ran 3 rules in 51 states.
- UseDataScope ran 4 rules in 36 states.
- UseResource ran 5 rules in each mode.
  It reached 34 states for suspense and 22 for query.

The old ResourceLife, RunLife, SessionLife and RpcCall models
still show the same breaks as before this change.

## Size

The public type files match byte for byte.
After gzip, Core stayed at 24,677 bytes.
Core with RPC fell from 35,530 to 35,504 bytes.
React fell from 7,623 to 7,609 bytes.

Print the built modules with TypeScript 5.9.3.
Skip tests, comments and blank lines.
Core grew from 1,815 to 1,850 lines.
React fell from 571 to 553 lines.
The five source files lost 182 lines in total.
