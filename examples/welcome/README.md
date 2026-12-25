# Welcome mail example

"Send a welcome mail when someone signs up",
built from capsules, one need at a time.
[Step by step](#step-by-step) walks through it.

## The capsules

- `signup`: keeps the member, calls each
  listener in its `on` slot.
- `welcome`: a listener; it calls `mail.send`.
- `mail`: what features call; it hands each
  letter to the backend in its slot.
- `mail.memory`: a backend for dev and tests.
- `mail.smtp`: a backend that waits for a turn
  in its `throttle` slot.
- `throttler`: one turn per `gapMs`.
- `outbox`: a line in front of a backend. Its
  start hook runs the pump. A graceful close
  sends what is left.
- `audit`: a run hook that sees each
  `mail.send`.

## The tests

One file per step, in `tests/`:

1. A new member gets a letter.
2. The third of three sign-ups waits 200 ms.
3. Sign-up answers at once; a dead address
   ends in `outbox.dead`.
4. A graceful close sends the line; a forced
   close drops it.
5. The audit sees each letter.
6. Devtools shows each span, by capsule.

## Run

From the repository root, after `vp install`
and `pnpm -r run build`:

```bash
cd examples/welcome
vp run test
vp exec tinker check
vp run start
```

`cmds/page.ts` runs the same capsules in a
browser tab, and draws the audit and the span
tree. The site's playground runs it: pick
"Welcome mail" on
[/play](https://playground.tini.works/play).

`tinker check` ends with `tinker check: OK`.
`vp run start` prints the audit, the close
status, and the count of each exit.

To run it with no install, open it on
[StackBlitz](https://playground.tini.works/open/welcome).
There, `npm test`, `npm run graph` and
`npm start` run in Node in your tab.

## Step by step

### The task: a welcome mail

"Send a welcome mail when someone signs up."
It sounds simple. Then the real needs come, one
at a time. Each need is one new capsule, and one
or two new lines in the cmd. The sign-up code
never changes.

Each step has its test in [`tests/`](tests).

### Step 1. Sign-up sends a mail

`mail` is what features call. It hands each
letter to a backend in its slot.

```ts
const backend = tag<Operation.Handle<void, Letter>>({
  label: "mail.backend",
});

const send = operation({
  label: "mail.send",
  input: letter,
  depends: { backend },
  run: ({ backend }, { input }) =>
    backend.run({ input }),
});

export const mail = capsule({
  label: "mail",
  config: { backend: backend.required },
  exports: { send },
});
```

`signup` keeps the member, then calls each
listener in its list slot, `on`. `welcome` is one
listener. It sends through the op in its `send`
slot.

```ts
// cmds/server.ts
const memory = memoryMail();
const mailer = mail({ backend: memory.deliver });
const greeter = welcome({ send: mailer.send });
const members = signup({ on: [greeter.greet] });

const scope = await createScope({
  capsules: [memory, mailer, greeter, members],
}).ready;
await scope.run(members.join, {
  input: { email: "ana@x.io" },
});
```

`memoryMail` keeps each letter in a cell. Tests
and dev use it. Nothing goes out.

### Step 2. The provider takes 10 mails a second

A `throttler` gives one turn per `gapMs`. The
SMTP backend waits for a turn in its slot.

```ts
const pace = throttler({ gapMs: 100 });
const smtp = smtpMail({ throttle: pace.runner });
const mailer = mail({ backend: smtp.deliver });
```

`greeter` and `members` stay as they were.

Now three sign-ups at once take 200 ms. The
third member waits for the provider.

### Step 3. Sign-up must not wait, and the provider fails

An `outbox` puts each letter in line and answers
at once. Its start hook runs a pump: one send
per tick, a failed send goes to the back of the
line, and after `tries` it goes to `dead`.

```ts
export const outbox = capsule({
  label: "outbox",
  config: {
    inner: inner.required,
    everyMs: everyMs.required,
    tries,
  },
  exports: { enqueue, line, dead },
  hooks: {
    async start({ next, run }) {
      await next();
      void run(pump, {}, {
        role: "handler",
        explain: "Sends one letter per tick",
      });
    },
  },
});
```

```ts
const queue = outbox({
  inner: smtp.deliver,
  everyMs: 50,
});
const mailer = mail({ backend: queue.enqueue });
```

### Step 4. A deploy must not lose mail

The pump sleeps on the scope's closing signal.
A graceful close keeps running work alive, so the
pump sends what is left. A forced close aborts
it.

```ts
for (;;) {
  const slept = await clock
    .sleep(everyMs, stopping)
    .then(() => true, () => false);
  if (!slept) break;
  await sendOne.run();
}
if (!signal.aborted) await drain.run();
```

`scope.close({ graceful: true })` sends both
letters in line. `scope.close()` drops them.

### Step 5. Support asks: did Ana get her mail?

An `audit` capsule sees each run of the op in its
`of` slot, in its run hook. No other capsule
changes. A slot's op is not governed, so the
audit sees every op (`governance: true`) and
picks its own.

```ts
const kept = {
  role: "state",
  explain: "Each letter the audit saw",
} as const;

export const audit = capsule({
  label: "audit",
  config: { of: of.required },
  exports: { seen },
  governance: true,
  hooks: {
    run(event) {
      if (isEventFor(event, event.config.of)) {
        const { to, subject } = event.input;
        const line = `${to}: ${subject}`;
        event.load(seen, kept).update(
          (list) => [...list, line],
        );
      }
      return event.next();
    },
  },
});
```

Add `const trail = audit({ of: mailer.send })`
to the cmd. Five steps, eight capsules, and the
sign-up file is still the file of step 1.

### See it without a run: `tinker.graph`

`tinker graph --write` reads the code and writes
one line per operation and per hook. Commit it.
Here, long lines wrap.

```text
outbox.pump exits{value} faults{} reads{}
  writes{} calls{outbox.drain,outbox.sendOne}
  uses{outbox.stopping}
  tree{for(.then .then if outbox.sendOne)
  if(outbox.drain)}
  own{4} depth{3} reach{3} weight{22}
outbox.sendOne exits{failed,idle,sent} faults{?}
  reads{outbox.line.get}
  writes{outbox.dead.update,outbox.line.set,
  outbox.line.update}
  calls{slot:outbox.inner} uses{}
  tree{if slot:outbox.inner if if(.update)
  else(.update)}
  own{4} depth{2} reach{1} weight{4}
hook audit#run reads{} writes{audit.seen.update}
  runs{} wraps{?} uses{}
hook outbox#start reads{} writes{}
  runs{outbox.pump} wraps{} uses{}
```

`?` is a slot the graph cannot read: the cmd
fills it. `tree`, `own`, `depth`, `reach` and
`weight`: see
[The graph](../../packages/cli/README.md#the-graph).

Drop the drain from the pump, and `tinker check`
stops at the graph:

```text
src/outbox/index.server.ts:76 tinker/graph
  outbox.pump: calls{outbox.sendOne},
  tinker.graph says
  calls{outbox.drain,outbox.sendOne};
  tree{for(.then .then if outbox.sendOne)},
  tinker.graph says
  tree{for(.then .then if outbox.sendOne)
  if(outbox.drain)};
  own{3}, tinker.graph says own{4};
  reach{2}, tinker.graph says reach{3};
  weight{12}, tinker.graph says weight{22}
  Right: read the change. If you meant it, run
  `tinker graph --write` and commit the file. The
  reviewer reads its diff. If you did not mean it,
  fix the code.
  more: tinker skill load @tinkered/core#core/operation
```

### Test it: real capsules, a test clock

A test installs the same capsules, with a test
backend in the slot. No mock, no sleep.

```ts
const flaky = flakyMail();
const queue = outbox({
  inner: flaky.deliver,
  everyMs: 100,
  tries: 2,
});
const mailer = mail({ backend: queue.enqueue });
const greeter = welcome({ send: mailer.send });
const members = signup({ on: [greeter.greet] });

const scope = await createScope({
  clock,
  capsules: [
    exits({ file: process.env.TINKER_EXITS }),
    flaky, queue, mailer, greeter, members,
  ],
}).ready;

await scope.run(members.join, {
  input: { email: "b@down.io" },
});
clock.advance(200);
scope.resolve(queue.dead).get();
// [{ letter: { to: "b@down.io", ... }, tries: 2 }]
```

`exits` records each answer a test reaches.
Remove that test, and the check names the gap:

```text
src/outbox/index.server.ts:34 tinker/exit
  `outbox.sendOne` answers `failed`, and no
  test reaches it
```

### Trace it: `devtools()`

Devtools is a capsule too. Add
`const trace = devtools()`, then read
`trace.snapshot()`: each span, with its
capsule. A capsule's own unit shows the capsule
that ran it (ADR 0189). The step 6 test prints
this tree for two sign-ups:

```text
outbox.start [outbox]
  outbox.pump [outbox]
    outbox.sendOne [outbox] sent
      mail.smtp.deliver [mail.smtp]
        throttler.runner [throttler]
    outbox.sendOne [outbox] sent
      mail.smtp.deliver [mail.smtp]
        throttler.runner [throttler]
    outbox.drain [outbox] drained
      outbox.sendOne [outbox] idle
signup.join [signup] joined
  welcome.greet [welcome]
    mail.send [mail]
      outbox.enqueue [outbox]
signup.join [signup] joined
  welcome.greet [welcome]
    mail.send [mail]
      outbox.enqueue [outbox]
```

`scope.capsules` lists each install: its
config, its exports, and each unit its hooks
loaded, with a `role` and an `explain`.

### Next: one capsule, two installs

Code already reaches each unit through its
install, so a second install needs no new rule.
Mail and Slack each get their own pace
(ADR 0172):

```ts
const mailPace = throttler({ gapMs: 100 });
const slackPace = throttler({ gapMs: 1000 });
const smtp = smtpMail({ throttle: mailPace.runner });
const slack = slackPost({
  throttle: slackPace.runner,
});
```

Not yet: [#73](https://github.com/lagz0ne/tinkered/issues/73).
Today a second install raises `DuplicateCapsule`.

Load the rules:

```bash
bunx --no-install tinker skill load \
  @tinkered/core#core/capsule
```
