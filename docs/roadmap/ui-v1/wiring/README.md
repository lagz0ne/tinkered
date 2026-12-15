# One service list in a purchase app

A tab cannot read purchases if the server leaves
`api` out of the socket.
The tests used to set up their own list.
They still passed in that case on CLI 0.48.1.

## Give both transports the same list

In `src/serve.server.ts` use the existing imports.

```ts
export const services = [api, changes] as const;
```

In `cmds/server.ts` import it beside `installs`.

```ts
const socket = ws.server({ path: "/rpc", services });
```

Use the same list in the test server.

```ts
memory.server({ services })
```

This uses no install helper.
The worklist stays inside the rules for app code.
No exception to `tinker/plain` is needed.

## Check the gap

Run the [packed check](../packed/README.md) first.
Use the folder it prints as `run`.

```sh
cd docs/roadmap/ui-v1/wiring
bash check.sh "$run"
```

The [test](check.sh) copies only the purchase app.
It tries three cases.

- Remove `api` from the socket alone.
  The old tests still pass.
  In a separate browser run the app said
  "Could not load. Try again".
- Share one list.
  The app checks and tests pass.
- Remove `api` from the shared list.
  The types still pass.
  The tests fail with `team.read: missing`.

The tests must call the service to catch this mistake.
An app can still give the socket a different list.
Keep a real browser check for the connection.
