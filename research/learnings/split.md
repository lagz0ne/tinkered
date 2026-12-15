# Measure what each React app imports

A smaller package can make a single import larger.
Build each provider alone and then build them together.
Leave React and Core outside each build.
Compare the same imports with the same tool settings.

Keep cleanup separate from the code that starts a scope.
A session does not need the code that waits for a root to start.
Give each provider its own start function.
Share the code that releases a handle.

Check the inputs while the provider is still on screen.
A cleanup inside the effect kept the first factory and options.
Unmount hid the problem.
One test must replace the props several times before collection.
Another must hold startup open.
The cleanup can keep the handle without keeping its factory.

For the playground, count renders and read the values.
A write to the wrong row can still wake all the readers.
Check the local number before a shared write can hide the error.
Reset the numbers before comparing mounts.
