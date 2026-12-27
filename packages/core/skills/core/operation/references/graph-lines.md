# Graph lines

What each part of a `tinker.graph` line names.
The operation skill's `tinker/graph` entry links
here.

A member of an rpc contract that a capsule
exports is named `capsule.export/key`:
`access.user["users.me"]` gives
`calls{access.user/users.me}`. The `/` marks a
contract member: the contract's name, then the
contract key. A member through a capsule is named
only when the capsule's `label` is a string and
its `exports` object is written in the `capsule`
call. A bare `rpc` or `remoteData` const is named
by its place: `calls{src/contract.ts#api/todo.add}`,
`calls{src/contract.ts#todoBoard/invalidate}`. An
operation a package ships is
`calls{@tinkered/bun#ws.client.reset}`. An
operation or a cell that a capsule exports is
named as its import is: `mail.send` gives
`calls{mail.send}`. A call of the op a tag holds
(an op slot) names the slot,
`calls{slot:mail.backend}`, and adds `?` to
`faults{}`. An `atScope` or `atNamespace`
controller reads and writes as the cell's
`controller` does.

`faults{}` holds each fault of Core's `Fault`
set that a named member call can end with, read
from the contract's own type. A call of
`access.user["users.me"]` gives:

```text
faults{decode,encode,failed,invalid,link,missing,refused}
```

No member call gives `faults{}`. A `?` in
`calls{}` adds `?` to `faults{}`: a hidden call
may go over the wire. The line does not say
which side runs the member.

`uses{}` names a resource by its own label when
the dep is the `const` that holds the
`resource(…)` call, a keyed read of it, or a
capsule's export of it. A whole capsule as a dep
is its label: `uses{mail.store}`. Any other
resource dep
gives `uses{?}`: a `const` that holds another
`const`, a member of a namespace import, a label
not written as a string, a key not written in
the code, or a tag that holds it.

The graph reads each op's own body. A resource's
own code is not read: a write inside a
resource's value does not show.

`needs{}` holds what `run` takes from outside its
deps and its input: `await`, a tool such as
`clock`, a package's name, the host (`page`,
`bun`, `node`), `given` for a function handed in,
`state` for a module's `let`. The app's plain
functions are read in place. `tables{}` holds
each table its SQL or drizzle calls touch:
`read:messages`, `set:messages.unread`,
`put:sends`, `drop:hits`. SQL the code does not
have gives `read:?`, and `put:?` when it may
write. `needs{tag:viewer}` is a tag that two
callers may bind to two values.

A view line follows the op lines: one per
top-level declaration that calls `useData` or
`useRun` from `@tinkered/react`.
`view src/home.tsx#SignIn reads{home.step.get}
runs{home.askAgain}` names each cell it reads and
each op it runs, `?` for one it cannot name. It
holds no faults and no writes, and no graph rule
reads it.
Only a named import of the hook counts:
`R.useData` through `import * as R` gives no
line. Nor does a hook call outside a top-level
function, `const`, class or default export. The
line names the declaration that holds the call:
a custom hook that calls `useData` gets its own
line, and a component that calls the custom hook
gets none.

A hook line follows the view lines: one per
capsule hook that touches a unit.
`hook tap#run reads{} writes{tap.seen.update}
runs{} wraps{mail.send} uses{}` names each cell
its `load` reads or writes, each op it runs, each
op its `isEventFor(event, op)` wraps, and each
resource it loads. No graph rule reads it.

A serve line follows the hook lines: one per
address an rpc capsule runs.
`serve cmds/server.ts#issue.move
runs{issue.move.do} onStart{issues.demoSignIn}
onSuccess{} onError{} onFinish{} retry{}` names
the file that installs the capsule, the address,
its operation, and its hooks in the order they
run: the capsule's, then the entry's. A hook list
in a `const` of the same file is read too; one
from another file is `?`. No graph rule reads it.

A mark line follows the serve lines: one per fact
of a marker in a unit's `tags`.
`mark queue.extend @easel/world#move to{kept}`
names the unit, where the marker is declared, and
the value. A marker is a tag made with `on`.

A twice line names work one served call may do
twice: `twice mail.open render.readMime
by{invite.of,render.brief}`. The set is who calls
it. The operation reads a table or runs a
package, and gives the same answer for the same
input until a table is written. The line does not
say that the inputs are the same.

A state line names one change of a status column:
the word before, the word after, and the
operation that holds the guard.

```text
state pr.status#draft>requested where{pr.request}
state pr.status#requested>approved locked{pr.ok}
state job.status#started>done check{job.finish}
state pr.status#any>draft by{pr.reset}
```

`where` is a guard in the `where` of the write.
`locked` is a check in code after a row lock.
`check` is a check in code with no lock: with
Postgres, two calls at once can both pass it, so
put the word in the `where` too. `by` with `any`
is a change that nothing checks. `new` is an
insert, and `?` a word the graph cannot read. A
line that goes from a word to `any`
says that your edit lost a guard.

A lock line names one order in which a call locks
rows of two tables or more on a Postgres
transaction: `lock teams>users by{team.rename}`.
Two lines with two tables in opposite order can
deadlock: make both operations lock in the same
order. No graph rule reads a state line or a lock
line. `"graph": { "states": false }` in
`tinker.json` turns both off.
