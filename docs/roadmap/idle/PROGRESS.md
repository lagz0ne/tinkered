# Release closed React views

## What failed

At 7c8e3356 a provider reset its state after unmount.
React kept the old handle until the next render.
Both browser tests failed.
Both close hooks had run.

Test each provider with 512 siblings.
Close all siblings and leave the parent open.
Count the handles after collection and before another render.
The base kept 512 sessions in one run.
It kept 512 created scopes in the other.

## What changed

Give each mounted provider one owner.
Store the handle there.
Send only a number through React's update queue.
Clear the handle before closing it.

Use one function for all views to increase the number.
A function inside the hook kept the parent alive.
The nested tests failed on that version.
The module function also lets a bundle omit the operation code.

## Checks

- Both probes kept zero handles on React 19.0.0, 19.1.0,
  19.2.0 and 19.3.0.
- In 64 nested trees all 384 references cleared.
  These covered the factory, its input, the options,
  the created scope and two sessions per tree.
- All 159 React tests passed.
  The same child can hide and show in Activity.
  Its effects see only a fresh handle.
  A tree with 64 nested sessions still shows its child.
- [ProviderRelease](../../states/session-provider/README.md#release-after-cleanup)
  checked close count, idle handles and deadlock.
  Four states, zero breaks.
  The historical Suspense model still targets 3ff6778.
- Public type files matched byte for byte.
  React kept 38 module slots.

## Size

Print the built module with TypeScript 5.9.3.
Skip comments and empty lines.
React fell from 609 to 594 lines.
Gzip fell from 8,213 to 7,789 bytes.

Build each import set as a library with Vite.
Leave React and Core external.
Remove region comments before gzip.
Sharing cleanup makes a provider alone larger.

- ScopeProvider alone grew 189 bytes.
- SessionProvider alone grew 285 bytes.
- Both providers with useScope grew 18 bytes.
- Both providers with useData and useResource lost 609 bytes.
- useResource alone lost 622 bytes.
