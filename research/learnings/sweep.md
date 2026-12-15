# Count what a slow answer keeps

Leave the slowest request open during the check.
A check after it ends can miss every old reader.
Count both the readers and the links between requests.
One list per request can still hold many copies of the same wait.

Change the order of events.
Stop a project reader before its answer.
Leave one key in use.
Start a new reader inside the callback for that key.
Check its status as well as its value.

When two paths share an input, count the reads at each level.
A count of builds can miss repeated reads of an unchanged input.
Start a fresh count for the next read inside a batch.

Repeat a suspended render with a different key each time.
Count distinct promises and then count retries.
Keep a live sibling as a check.
A view can disappear before React subscribes to it.

For a stream, fail the last hook before the caller gets a reader.
No caller can stop a reader it never got.
Also close the session with the caller's signal still live.
Count both workers and listeners before ending that signal.
