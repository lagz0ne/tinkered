# 0214 Check local installs and test the server command

Accepted by Duke on 2026-12-16.
Use the app's capsule and a real server test.
Defer the proposed CLI setting `serviceLinks`.

## The failure

The purchase page said "Could not load. Try again".
The server had a handler for `team.read`.
The socket listed only `changes`.
The tests passed because they used their own service list.

One shared list catches a mistake in that list.
The server command can still build a different socket.
Only a call through that command checks what it serves.

## Decision

1. Give the app one set of services and one socket path.
   Use them in the tab, the server and the app tests.
   Keep each side's installs explicit.
   A capsule exports a value as is
   ([ADR 0125](0125-a-capsule-exports-a-foreign-value-as-is.md)).
   Exporting a service does not install it.

   ```ts
   const services = { api, changes };
   const socket = {
     path: "/rpc",
     services: Object.values(services),
   };
   ```

2. Start the same capsule on each side.
   Build the dependencies of a setup operation from
   each service's `answer` in the shared set.
   Run it before the start hook calls `next()`.
   Core reports `CapsuleMissing` at `ready` if a local
   install is missing.
   The operation reads no rows and calls no server.

3. Use a typed server config for `implement` and `serve`.
   A client install can satisfy the local dependency.
   TypeScript checks the role where the app uses that config.
   A direct install outside the config skips that check.

4. Check the services on the installed socket.
   Core builds a route table for each socket
   ([ADR 0153](0153-two-services-with-one-address-fail-the-start.md)).
   A service on another socket cannot answer this tab.
   Start the app's real server command in a test.
   Call `team.read` on `/rpc` as Mia and check her reply.
   Keep the browser check for the actual tab and its URL.

## Why defer the CLI rule

The [static trial](../roadmap/ui-v1/PROGRESS.md#check-the-real-socket)
found the original omissions in two apps.
It assumed fixed command files and one scope on each side.
Following helpers, more scopes and other ways to build
a socket would need more rules and app config.

The [server test](../roadmap/ui-v1/wiring/README.md#check-the-server-command)
caught a command that replaced the shared socket.
It uses the existing test step in `tinker check`.
It needs no new CLI or Core feature.

## Limits

`tinker check --no-tests` skips the call.
A successful read proves that route for that user.
It says nothing about services outside the shared set,
other methods, or the host a deployed tab uses.
Revisit a CLI rule if an app needs a check before tests
or if an omission escapes this pattern.
