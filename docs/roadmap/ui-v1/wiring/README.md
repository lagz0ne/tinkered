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

The [first check](check.sh) copies the purchase app.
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

## Check the server command

Duke chose [ADR 0214](../../../decisions/0214-check-services-on-a-socket.md)
for the purchase and repair apps.
Run the [capsule check](capsule/check.sh) from this folder
with the same packed folder as above.

```sh
bash capsule/check.sh "$run"
```

The script makes a copy of each installed app.
The [shared patch](capsule/team.patch) adds the capsule
and the same tests to both.
The [requests](capsule/requests.patch) and
[repair](capsule/repair.patch) patches connect each command.
The script writes the graph and effects in the copies.
It runs the CLI again and saves the test reports
in the folder it prints.

- Remove either service from either side.
  The capsule check makes `ready` fail with `CapsuleMissing`.
- Give the server config a client install.
  TypeScript refuses it.
- Check the shared host against the service list.
  Start `bun cmds/server.ts` on a free local port.
  Sign in as Mia and read through `/rpc`.
- Give only that command a socket with just `changes`.
  The types and the other app tests still pass.
  The command test must fail with `team.read: missing`.

The test starts Bun and uses a local database in memory.
It does not need a browser.
Keep the browser check for the tab.
