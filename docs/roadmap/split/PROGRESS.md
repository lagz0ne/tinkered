# Smaller React imports and the playground

## React providers

Start at 4505e592.
Build each import set with Vite.
Leave Core and React outside the build.
Drop region comments before gzip.

- ScopeProvider alone fell from 921 to 701 bytes.
- SessionProvider alone fell from 887 to 638 bytes.
- Both with useScope fell from 1,039 to 904 bytes.
- Both with useData and useResource fell from 2,778 to 2,687 bytes.
- The full React build fell from 7,789 to 7,623 bytes.

The session alone still costs 36 bytes more than before the idle fix.
The four hook imports stayed the same.
The public types match byte for byte.

Print the built module with TypeScript 5.9.3.
Skip comments and empty lines.
React fell from 594 to 571 lines.
It kept 38 module slots.

Run the provider case through the queue with 61 pairs.
The median change was 0.96% more time.
The interval ran from 3.66% less to 3.36% more.
There was no clear speed change.

The first split held the first factory after four new renders.
The new browser test failed on that build.
The final build freed the factory and the session options.
It also freed the factory while startup waited.

- All 160 React tests passed.
- Both groups of 512 handles closed and kept none.
- All 384 references in 64 nested trees cleared.
- ProviderRelease checked 3 rules in 4 states with 0 breaks.

## Playground

The old React Context shared write changed row zero.
The test saw the new number in that row and zero in the shared field.
The new write keeps the two numbers apart.

Each run starts with new stores.
Check both numbers in all 50 rows before timing.
Check each batch against the expected render count.
Give each store the same starting numbers before mount samples.

Read the installed versions at build time.
Keep the versions in the report when the rows change order.
The browser test failed before the page and report showed versions.

Run the production page twice with a test clock.
Both runs finished with all eight rows at a width of 390 pixels.
Use those runs to check the page only.

## Local checks

- The workspace build passed.
- The site build and type check passed.
- All 208 site tests passed.
- The first repo run timed out while a React test page loaded.
  The full retry passed.
- The repo check passed with warnings.
  The checks on the changed code gave no warnings.
- All 22 checks in `pnpm validate` passed.
- The patch applies to c6b19d84.
- The first push stopped when Vite found nine new imports.
  It reloaded the browser during the tests.
  List those imports in the browser test config.
  All 208 site tests passed twice with an empty cache.
- CI stopped at `bun run check:plain` on 8c82c2c6.
  Keep the row checks in the prepare operation.
  Give each library fresh counters through a shared resource.
  Refresh the graph and check the changes.
  The site checks and all 208 site tests passed locally.
