import { makeTestClock } from "@tinkered/core/testing";
import { expect, test } from "vitest";

import { withCapsules, capsule, createScope, data, isError, namespace, operation, tag } from "@/main";

const caught = (fn: () => unknown): unknown => {
  try {
    fn();
  } catch (error) {
    return error;
  }
  throw new Error("expected a throw");
};

const gapMs = tag<number>({ label: "throttler.gapMs" });

const turn = data<number>({ label: "throttler.turn", initial: 0 });

const runner = operation({
  label: "throttler.runner",
  depends: { gapMs, turn: turn.controller },
  run: async ({ gapMs, turn }, { clock, signal }) => {
    const now = clock.currentTimeMillis();
    const at = Math.max(now, turn.get());
    turn.set(at + gapMs);
    await clock.sleep(at - now, signal);
    return at;
  },
});

const throttler = capsule({
  label: "throttler",
  config: { gapMs: gapMs.required },
  exports: { runner, turn },
});

const throttle = tag<typeof runner>({ label: "post.throttle" });

const send = operation({
  label: "post.send",
  depends: { throttle },
  run: ({ throttle }) => throttle.run(),
});

const post = capsule({
  label: "post",
  config: { throttle: throttle.required },
  exports: { send },
});

test("an install with { ns } binds its config in that namespace", async () => {
  const clock = makeTestClock();
  const slack = namespace();
  const scope = await createScope({
    clock,
    capsules: withCapsules([throttler({ gapMs: 100 }), throttler({ gapMs: 1000 }, { ns: slack })]),
  }).ready;

  const runs = [
    scope.run(throttler.runner),
    scope.run(throttler.runner),
    scope.run(throttler.runner, { ns: slack }),
    scope.run(throttler.runner, { ns: slack }),
  ];
  clock.advance(1000);

  expect(await Promise.all(runs)).toEqual([0, 100, 0, 1000]);
  expect(scope.resolve(throttler.turn).get()).toBe(200);
  expect(scope.resolve(throttler.turn, { ns: slack }).get()).toBe(2000);
  await scope.close();
});

test("a slot's bare export runs in its holder's namespace", async () => {
  const clock = makeTestClock();
  const slack = namespace();
  const scope = await createScope({
    clock,
    capsules: withCapsules([
      throttler({ gapMs: 100 }),
      throttler({ gapMs: 1000 }, { ns: slack }),
      post({ throttle: throttler.runner }, { ns: slack }),
    ]),
  }).ready;

  const runs = [scope.run(send, { ns: slack }), scope.run(send, { ns: slack })];
  clock.advance(1000);

  expect(await Promise.all(runs)).toEqual([0, 1000]);
  expect(scope.resolve(throttler.turn).get()).toBe(0);
  await scope.close();
});

test("a namespace with no install reads through to the default install", async () => {
  const clock = makeTestClock();
  const mail = namespace();
  const scope = await createScope({ clock, capsules: withCapsules([throttler({ gapMs: 100 })]) }).ready;

  const runs = [
    scope.run(throttler.runner, { ns: mail }),
    scope.run(throttler.runner, { ns: mail }),
  ];
  clock.advance(1000);

  expect(await Promise.all(runs)).toEqual([0, 100]);
  await scope.close();
});

test("one install with { ns } leaves the root with no config", async () => {
  const slack = namespace();
  const scope = await createScope({ capsules: withCapsules([throttler({ gapMs: 1000 }, { ns: slack })]) }).ready;

  const result = await scope.settle(throttler.runner);

  if (result.status !== "failed" || !isError(result.error, "MissingTag")) {
    throw new Error("expected MissingTag");
  }
  expect(result.error.payload).toEqual({ label: "throttler.gapMs" });
  await scope.close();
});

test("two installs with no namespace raise DuplicateCapsule", () => {
  const error = caught(() =>
    createScope({ capsules: withCapsules([throttler({ gapMs: 100 }), throttler({ gapMs: 1000 })]) }),
  );

  if (!isError(error, "DuplicateCapsule")) throw error;
  expect(error.payload).toEqual({ label: "throttler" });
});

test("two installs in one namespace raise DuplicateCapsule", () => {
  const slack = namespace();

  const error = caught(() =>
    createScope({
      capsules: withCapsules([
        throttler({ gapMs: 100 }, { ns: slack }),
        throttler({ gapMs: 1000 }, { ns: slack }),
      ]),
    }),
  );

  if (!isError(error, "DuplicateCapsule")) throw error;
  expect(error.payload).toEqual({ label: "throttler" });
});

test("an export is the handle's own object", () => {
  const slack = namespace();
  const install = throttler({ gapMs: 1000 }, { ns: slack });

  expect(install.runner).toBe(throttler.runner);
});

test("an install's start hook loads and writes in its namespace", async () => {
  const label = tag<string>({ label: "greeter.name" });
  const greeting = data<string>({ label: "greeter.greeting", initial: "" });
  const greeter = capsule({
    label: "greeter",
    config: { name: label.required },
    exports: { greeting },
    hooks: {
      async start({ config, load, next }) {
        load(greeting, { role: "setup", explain: "greet" }).set(`hi ${config.name}`);
        return next();
      },
    },
  });
  const slack = namespace();
  const scope = await createScope({
    capsules: withCapsules([greeter({ name: "root" }), greeter({ name: "slack" }, { ns: slack })]),
  }).ready;

  expect(scope.resolve(greeter.greeting).get()).toBe("hi root");
  expect(scope.resolve(greeter.greeting, { ns: slack }).get()).toBe("hi slack");
  await scope.close();
});

test("a call reaches the run hooks of its namespace's install", async () => {
  const name = tag<string>({ label: "audit.name" });
  const ping = operation({ label: "audit.ping", run: () => "pong" });
  const seen: string[] = [];
  const audit = capsule({
    label: "audit",
    config: { name: name.required },
    exports: { ping },
    hooks: {
      run(event) {
        seen.push(event.config.name);
        return event.next();
      },
    },
  });
  const slack = namespace();
  const mail = namespace();
  const scope = await createScope({
    capsules: withCapsules([audit({ name: "root" }), audit({ name: "slack" }, { ns: slack })]),
  }).ready;

  await scope.run(ping);
  await scope.run(ping, { ns: slack });
  await scope.run(ping, { ns: mail });

  expect(seen).toEqual(["root", "slack", "root"]);
  await scope.close();
});

test("a write reaches the write hooks of its namespace's install", async () => {
  const name = tag<string>({ label: "log.name" });
  const note = data<string>({ label: "log.note", initial: "" });
  const seen: string[] = [];
  const log = capsule({
    label: "log",
    config: { name: name.required },
    exports: { note },
    hooks: {
      write(event) {
        seen.push(event.config.name);
        event.next();
      },
    },
  });
  const slack = namespace();
  const scope = await createScope({
    capsules: withCapsules([log({ name: "root" }), log({ name: "slack" }, { ns: slack })]),
  }).ready;

  scope.controller(note).set("a");
  scope.controller(note, { ns: slack }).set("b");

  expect(seen).toEqual(["root", "slack"]);
  await scope.close();
});
