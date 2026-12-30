import { expect, expectTypeOf, test } from "vitest";
import { z } from "zod";

import { withCapsules,
  capsule,
  createScope,
  data,
  isError,
  isEventFor,
  operation,
  tag,
  type Data,
  type Operation,
} from "@/index";

const send = operation({ label: "mail.send", input: z.object({ to: z.string() }), run: () => 1 });

const outbox = data({ label: "mail.outbox", initial: [] as string[] });

const audit = tag<string, "operation">({ label: "mail.audit", on: ["operation"] });

const sign = operation({ label: "app.sign", tags: [audit("sign")], run: () => "signed" });

const other = operation({ label: "app.other", run: () => "other" });

const count = data({ label: "app.count", initial: 0 });

const ping = operation({ label: "app.ping", input: z.object({ at: z.number() }), run: () => 0 });

const twinA = operation({ label: "twin.a", input: z.object({ n: z.number() }), run: () => 1 });

const twinB = operation({ label: "twin.b", input: z.object({ n: z.number() }), run: () => 2 });

const word = operation({ label: "twin.word", input: z.object({ s: z.string() }), run: () => "w" });

/** What a declaration threw. */
const caught = (fn: () => unknown): unknown => {
  try {
    fn();
  } catch (error) {
    return error;
  }
  return undefined;
};

test("a capsule's run and write hooks see only its exports and its govern record", async () => {
  const seen: string[] = [];
  const mail = capsule({
    label: "mail",
    exports: { send, outbox, audit },
    govern: { count },
    hooks: {
      run(event) {
        if (isEventFor(event, send)) {
          expectTypeOf(event.input).toEqualTypeOf<{ to: string }>();
          seen.push(`send ${event.input.to}`);
        } else if (isEventFor(event, audit)) {
          seen.push(`audit ${event.target.label}`);
        }
        return event.next();
      },
      write(event) {
        if (isEventFor(event, outbox)) {
          expectTypeOf(event.value).toEqualTypeOf<string[]>();
          seen.push(`outbox ${event.value.length}`);
        } else if (isEventFor(event, count)) {
          expectTypeOf(event.value).toEqualTypeOf<number>();
          seen.push(`count ${event.value}`);
        }
        event.next();
      },
    },
  });
  const scope = await createScope({ capsules: withCapsules([mail()]) }).ready;

  scope.run(send, { input: { to: "a@b" } });
  scope.run(sign, {});
  scope.run(other, {});
  scope.controller(outbox).set(["x"]);
  scope.controller(count).set(2);

  expect(seen).toEqual(["send a@b", "audit app.sign", "outbox 1", "count 2"]);
  expect(scope.capsules[0]?.governs).toEqual(["count"]);
  await scope.close();
});

test("a run hook never sees the op in its capsule's config slot (ADR 0187 5b)", async () => {
  const seen: string[] = [];
  const shout = operation({
    label: "slot.shout",
    input: (raw: unknown) => String(raw),
    run: (_, { input }) => input.toUpperCase(),
  });
  const say = tag<Operation.Handle<string, string>>({ label: "slot.say" });
  const greet = operation({
    label: "slot.greet",
    depends: { say },
    run: ({ say }) => say.run({ input: "hi" }),
  });
  const greeter = capsule({
    label: "greeter",
    config: { say: say.required },
    exports: { greet },
    hooks: {
      run(event) {
        seen.push(event.target.label);
        return event.next();
      },
    },
  });
  const scope = await createScope({ capsules: withCapsules([greeter({ say: shout })]) }).ready;

  const said = scope.run(greeter.greet);

  expect(said).toBe("HI");
  expect(seen).toEqual(["slot.greet"]);
  await scope.close();
});

test("governance: true sees every op, and isEventFor gives the op's own input and result", async () => {
  const seen: string[] = [];
  const watch = capsule({
    label: "watch",
    governance: true,
    hooks: {
      run(event) {
        if (isEventFor(event, ping)) {
          expectTypeOf(event.input).toEqualTypeOf<{ at: number }>();
          expectTypeOf(event.next()).toEqualTypeOf<number>();
          seen.push(`ping ${event.input.at}`);
        } else {
          seen.push("other");
        }
        return event.next();
      },
    },
  });
  const scope = await createScope({ capsules: withCapsules([watch()]) }).ready;

  scope.run(ping, { input: { at: 7 } });
  scope.run(other, {});

  expect(seen).toEqual(["ping 7", "other"]);
  expect(scope.capsules[0]?.governs).toEqual(["*"]);
  await scope.close();
});

test("a run hook that can see no op, or a write hook no cell, raises GovernsNothing", () => {
  const cellsOnly = caught(() =>
    capsule({ label: "a", govern: { count }, hooks: { run: (event) => event.next() } }),
  );
  const opsOnly = caught(() =>
    capsule({ label: "b", govern: { other }, hooks: { write: (event) => event.next() } }),
  );

  if (!isError(cellsOnly, "GovernsNothing")) throw cellsOnly;
  expect(cellsOnly.payload).toEqual({ label: "a" });
  if (!isError(opsOnly, "GovernsNothing")) throw opsOnly;
  expect(opsOnly.payload).toEqual({ label: "b" });
});

test("a false isEventFor narrows nothing: an op of the same shape reaches the next branch", async () => {
  const seen: string[] = [];
  const twins = capsule({
    label: "twins",
    govern: { twinA, twinB, word },
    hooks: {
      run(event) {
        if (isEventFor(event, twinA)) {
          expectTypeOf(event.next()).toEqualTypeOf<number>();
          seen.push("a");
        } else if (isEventFor(event, word)) {
          seen.push(`word ${event.input.s}`);
        } else {
          seen.push(event.target.label);
        }
        return event.next();
      },
    },
  });
  const scope = await createScope({ capsules: withCapsules([twins()]) }).ready;

  scope.run(twinA, { input: { n: 1 } });
  scope.run(twinB, { input: { n: 2 } });
  scope.run(word, { input: { s: "x" } });

  expect(seen).toEqual(["a", "twin.b", "word x"]);
  await scope.close();
});

test("isEventFor on a hook that governs one op keeps the event on its false branch", async () => {
  const seen: number[] = [];
  const one = capsule({
    label: "one",
    govern: { twinA },
    hooks: {
      run(event) {
        if (!isEventFor(event, twinA)) return event.next();

        seen.push(event.input.n);
        return event.next();
      },
    },
  });
  const scope = await createScope({ capsules: withCapsules([one()]) }).ready;

  scope.run(twinA, { input: { n: 1 } });

  expect(seen).toEqual([1]);
  await scope.close();
});

test("an exported cell governed through its capsule's view matches the cell itself", async () => {
  const seen: number[] = [];
  const tally = data({ label: "lib.tally", initial: 0 });
  const lib = capsule({ label: "lib", exports: { tally } });
  const spy = capsule({
    label: "spy",
    govern: { tally: lib.tally },
    hooks: {
      write(event) {
        if (isEventFor(event, lib.tally)) {
          expectTypeOf(event.value).toEqualTypeOf<number>();
          seen.push(event.value);
        }
        event.next();
      },
    },
  });
  const scope = await createScope({ capsules: withCapsules([lib(), spy()]) }).ready;

  scope.controller(tally).set(3);

  expect(seen).toEqual([3]);
  await scope.close();
});

test("govern refuses a plain tag, and a boolean governance types the event as all", () => {
  const plain = tag<string>({ label: "app.plain" });

  const typed = (): void => {
    capsule({
      label: "plain",
      // @ts-expect-error a plain tag is not a marker: no unit carries it as a fact
      govern: { plain },
      hooks: { run: (event) => event.next() },
    });
    capsule({
      label: "maybe",
      governance: Boolean(count),
      hooks: {
        run(event) {
          expectTypeOf(event.input).toEqualTypeOf<unknown>();
          return event.next();
        },
      },
    });
  };

  expectTypeOf(typed).toBeFunction();
});

test("a generic factory's govern record still narrows by isEventFor", () => {
  const board = <const D extends Record<string, Data.Cell<number>>>(cells: D) =>
    capsule({
      label: "board",
      govern: cells,
      hooks: {
        write(event) {
          if (isEventFor(event, count)) expectTypeOf(event.value).toEqualTypeOf<number>();
          event.next();
        },
      },
    });

  expect(board({ count }).label).toBe("board");
});
