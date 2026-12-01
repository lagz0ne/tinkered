# 0191 A namespace tells two installs of a capsule apart

Date: 2026-12-01. Status: accepted (Duke,
2026-12-01 22:05 to 22:21 UTC); built, waits
for size room.
Issues: #73, #82.
Replaces: ADR 0172 (each install owns its
units) and ADR 0188 (an install carries what
its handle carries).
Builds on: ADR 0059 (a namespace), ADR 0064
(a `namespace` target), ADR 0151 (a slot).
Changes: the `DuplicateCapsule` rule (ADR 0121).

## What the user said

Duke, 22:05 UTC: "In case of same capsule
installing twice, we'll fail the scope, asking
for capsule to have namespace classifier. Then
we can still use resolve toward the namespace
and namespace will be the unit to share".

Duke, 22:21 UTC: "they actually share the same
resources at scope level just fine".

## Context

ADR 0172 gave each install its own copy of
each export (`mailPace.runner`). A scratch
build broke identity. The site's telemetry
reads `row.op === op`, and an install's copy
is a second object, so the row never matched.

ADR 0188 copied the handle's members onto the
`remoteData` and rpc installs, so the docs
could read `board.waves`. The handle already
has them: `sea.board.waves`. The install is
only for `capsules: [...]`. Duke picked B on
#82: read through the handle.

A namespace already does what a second install
needs (ADR 0059 decision 9). A probe on main
ran one `runner` in two namespaces, each with
its own `gapMs`, and got two turn cells. The
gap was only the name: a cmd could not say
"this install's namespace".

## Precedent

- **ADR 0059, Postgres `search_path`.** A
  namespace writes what differs and reads
  through to the default.
- **Effect `LayerMap`.** One layer, one
  instance per key. Shared things stay outside
  the key.
- **resilience4j, Polly.** An app makes one
  rate limiter per provider, each with its own
  config.

Where ours is simpler: no install copies, no
new name. The namespace is the key, and the
cmd already holds it.

## Decision

1. **One install needs no namespace.** It acts
   as today. Apps with one install of each
   capsule do not change.
2. **An install takes a namespace as a second
   argument**, the `{ ns }` shape that `run`,
   `get` and `controller` take. One namespace,
   not a chain: its cells live in one place.

```ts
throttler({ gapMs: 100 }, { ns: mail })
```

3. **An install with a namespace keeps its
   things there.** Its config binds in that
   namespace. Its start and close hooks work
   there. Each cell it exports starts empty
   there, so it never reads the default
   install's values (ADR 0059 reads through to
   a written default).
4. **The caller's namespace picks the install.**
   A namespace travels from caller to callee
   (ADR 0059). So a slot filled with the bare
   `throttler.runner` runs in the namespace of
   its caller. Core never moves a bare call:
   the caller names the namespace per call or
   on a session (ADR 0059 decision 5).
5. **One install may skip the namespace.** It
   is the default. A call with no namespace, or
   in a namespace with no install, reads through
   to it (ADR 0059 decision 6).
6. **Two installs in one place fail the
   scope.** Two installs with no namespace, or
   two in the same namespace, raise
   `DuplicateCapsule` at `createScope`. The
   capsule skill names the way out: give each
   install its own `{ ns }`.
7. **Scope resources stay shared.** A resource
   with `target: "scope"` builds once at the
   root, for every install (ADR 0059 decision
   8). It reads the root's config. With no root
   install, a config tag it needs is missing,
   and its first run raises `MissingTag`. For
   one per install, the author writes
   `target: "namespace"` (ADR 0064).
8. **A call reaches the run and write hooks of
   its namespace's install.** Of each capsule,
   it is the install in the first namespace of
   the call's chain that has one, else the
   default install. A scope with no namespaced
   install keeps today's path. (Duke, 23:25 UTC,
   option B.)
9. **No install copies.** An export is the
   handle's own object, so `===` holds.
   ADR 0188 is undone: a `remoteData` install is
   a list of two installs again, and the docs
   read the handle (`sea.board.waves`,
   `services: [sea.board]`).

```ts
const slack = namespace();

createScope({
  capsules: [
    throttler({ gapMs: 100 }),
    throttler({ gapMs: 1000 }, { ns: slack }),
    smtpMail({ throttle: throttler.runner }),
    slackPost(
      { throttle: throttler.runner },
      { ns: slack },
    ),
  ],
});

scope.resolve(throttler.turn, { ns: slack });
```

A call to `smtpMail.send` with no namespace
uses the default throttler: a gap of 100 ms.
A call in `slack` uses the `slack` throttler:
a gap of 1000 ms.

```ts
await scope.run(slackPost.send, { ns: slack });
```

## What goes

- ADR 0172 decisions 2 to 8: install copies,
  `InstallNotNamed`, `ScopeResourceShared` and
  its graph finding.
- ADR 0188 decisions 1 to 4.

## Cost

- Core size: owed. ADR 0188 added no Core
  byte, and its revert takes none away.
- Hot path: an install with no namespace keeps
  today's path.

## Proof owed

- A Core test, red on main: two installs, one
  with `{ ns }`, two gaps, two turn cells.
- A Core test: two installs with no namespace
  raise `DuplicateCapsule`, with the way out.
- A Core test: `smtpMail` in `mail` with
  `throttler.runner` reads the `mail` install.
- The site's telemetry `row.op === op` holds.
