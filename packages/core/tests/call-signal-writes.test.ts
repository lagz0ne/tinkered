/**
 * A call's `signal` only stops its work, as `fetch(url, { signal })` and Go's `context` do: its
 * cell writes land where the caller's would, and `session` hooks do not run for it (#86, ADR
 * 0182). `tags` still open a session of their own (ADR 0038).
 */
import { expect, test } from "vitest";

import { withCapsules, capsule, createScope, data, operation, tag } from "@/main";

/** A cell and the op that counts in it, made apart for each test: a capsule claims its own. */
function units(name: string) {
  const tries = data<number>({ label: `${name}.tries`, initial: 0 });
  const pump = operation({
    label: `${name}.pump`,
    depends: { tries: tries.controller },
    run: ({ tries: count }) => count.update((n) => n + 1),
  });
  return { tries, pump };
}

const meta = { role: "worker", explain: "Pump" } as const;

test("a start-hook run with a signal writes where the root reads (#86)", async () => {
  const { tries, pump } = units("hook");
  const stop = new AbortController();
  const mail = capsule({
    label: "mail",
    exports: { tries, pump },
    hooks: {
      async start({ next, run }) {
        const done = await next();
        await run(pump, { signal: stop.signal }, meta);
        return done;
      },
    },
  });
  const scope = createScope({ capsules: withCapsules([mail()]) });
  await scope.ready;

  expect(scope.resolve(mail.tries).get()).toBe(1);
  await scope.close();
});

test("a root run with a signal writes the root's cell, as one with none (#86)", async () => {
  const { tries, pump } = units("root");
  const scope = createScope({});
  await scope.ready;

  await scope.run(pump, { signal: new AbortController().signal });
  await scope.run(pump);

  expect(scope.resolve(tries)).toBe(2);
  await scope.close();
});

test("a nested call with a signal writes where its caller writes (#86)", async () => {
  const { tries, pump } = units("nested");
  const outer = operation({
    label: "mail.outer",
    depends: { pump: pump.controller, tries: tries.controller },
    run: async ({ pump: inner, tries: count }, { signal }) => {
      await inner.run({ signal });
      return count.get();
    },
  });
  const scope = createScope({});
  await scope.ready;

  expect(await scope.run(outer)).toBe(1);
  expect(scope.resolve(tries)).toBe(1);
  await scope.close();
});

test("a call with tags keeps its writes in its own session, as before (ADR 0038)", async () => {
  const { tries, pump } = units("tagged");
  const mark = tag<string>({ label: "mail.mark" });
  const scope = createScope({});
  await scope.ready;

  await scope.run(pump, { tags: [mark("x")] });

  expect(scope.resolve(tries)).toBe(0);
  await scope.close();
});

test("an aborted signal still starts no body (ADR 0090)", async () => {
  const { tries, pump } = units("aborted");
  const stop = new AbortController();
  stop.abort("no");
  const scope = createScope({});
  await scope.ready;

  const result = await scope.settle(pump, { signal: stop.signal });

  expect([result.status, scope.resolve(tries)]).toEqual(["cancelled", 0]);
  await scope.close();
});

test("a call with only a signal runs no session hook; one with tags does (ADR 0182)", async () => {
  const { pump } = units("hooks");
  const mark = tag<string>({ label: "hooks.mark" });
  const opened: string[] = [];
  const watch = capsule({
    label: "watch",
    hooks: {
      session({ next }) {
        opened.push("session");
        return next();
      },
    },
  });
  const scope = createScope({ capsules: withCapsules([watch()]) });
  await scope.ready;

  await scope.run(pump, { signal: new AbortController().signal });
  await scope.run(pump, { tags: [mark("x")] });

  expect(opened).toEqual(["session"]);
  await scope.close();
});
