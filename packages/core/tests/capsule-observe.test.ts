import { expect, test } from "vitest";

import { withTrace, capsule, createScope, data, isError, operation, type Observe } from "@/index";

const cell = data({ label: "probe.cell", initial: 0 });

const warm = operation({ label: "probe.warm", run: () => 1 });

const mine = operation({ label: "probe.mine", run: () => "body" });

const owned = operation({ label: "probe.owned", run: () => 3 });

const shared = operation({ label: "probe.shared", run: () => 4 });

const kept = operation({ label: "probe.kept", run: () => 5 });

const meta = { role: "state", explain: "Probe" } as const;

test("a capsule's start and close are spans by its label; a run and a log in start sit on the start span", async () => {
  const spans: Observe.Span[] = [];
  const logs: Observe.Log[] = [];
  const probe = capsule({
    label: "probe",
    hooks: {
      async start({ next, log, run, load }) {
        log.info("probe start");
        load(cell, meta).set(1);
        await run(warm, {}, meta);
        return next();
      },
      async close({ next }) {
        return next();
      },
    },
  });
  const scope = await createScope({
    observe: withTrace({
      export: (span) => void spans.push(span),
      log: (line) => void logs.push(line),
    }),
    capsules: [probe],
  }).ready;

  await scope.close();

  const [ran, start, close] = spans;
  expect(spans.map((span) => [span.name, span.status, span.attributes.capsule])).toEqual([
    ["probe.warm", "ok", "probe"],
    ["probe.start", "ok", "probe"],
    ["probe.close", "ok", "probe"],
  ]);
  expect(ran?.parentId).toBe(start?.id);
  expect(close?.parentId).toBeUndefined();
  expect(logs.filter((line) => line.message === "probe start")[0]?.span).toBe(start);
});

test("an inner start that throws fails the outer start span too, as a parent span", async () => {
  const spans: Observe.Span[] = [];
  const outer = capsule({ label: "outer", hooks: { start: ({ next }) => next() } });
  const inner = capsule({
    label: "inner",
    hooks: {
      start() {
        throw new Error("inner down");
      },
    },
  });
  const scope = createScope({
    observe: withTrace({ export: (span) => void spans.push(span) }),
    capsules: [outer, inner],
  });

  const failed = await scope.ready.then(
    () => undefined,
    (error: unknown) => error,
  );
  await scope.close();

  expect(failed).toBeInstanceOf(Error);
  expect(spans.map((span) => [span.name, span.status])).toEqual([
    ["inner.start", "failed"],
    ["outer.start", "failed"],
  ]);
});

test("an op span names the capsules whose run hook saw it, outer first", async () => {
  const spans: Observe.Span[] = [];
  const outer = capsule({
    label: "outer",
    exports: { owned },
    govern: { shared },
    hooks: { run: ({ next }) => next() },
  });
  const audit = capsule({
    label: "audit",
    govern: { shared },
    hooks: { run: ({ next }) => next() },
  });
  const scope = await createScope({
    observe: withTrace({ export: (span) => void spans.push(span) }),
    capsules: [outer, audit],
  }).ready;

  scope.run(shared);
  scope.run(owned);
  await scope.close();

  expect(spans.map((span) => [span.name, span.attributes.capsules, span.events])).toEqual([
    ["probe.shared", "outer,audit", []],
    ["probe.owned", "outer", []],
  ]);
  expect(scope.capsules.map((line) => line.governs)).toEqual([["shared"], ["shared"]]);
});

test("a run whose hook never reached the body is marked replaced, read when the run ends", async () => {
  const spans: Observe.Span[] = [];
  const probe = capsule({
    label: "probe",
    exports: { mine, kept },
    hooks: {
      async run(event) {
        await Promise.resolve();
        return event.target === mine ? "from hook" : event.next();
      },
    },
  });
  const scope = await createScope({
    observe: withTrace({ export: (span) => void spans.push(span) }),
    capsules: [probe],
  }).ready;

  const replaced: unknown = scope.run(mine);
  const passed: unknown = scope.run(kept);

  expect(await replaced).toBe("from hook");
  expect(await passed).toBe(5);
  await scope.close();
  expect(
    spans.map((span) => [span.name, span.events.map((each) => [each.name, each.attributes])]),
  ).toEqual([
    ["probe.mine", [["replaced", { capsule: "probe" }]]],
    ["probe.kept", []],
  ]);
});

test("a capsule's start and close spans are manual spans, and each hook's obs holds its own", async () => {
  const spans: Observe.Span[] = [];
  const held: (Observe.Span | undefined)[] = [];
  const probe = capsule({
    label: "probe",
    hooks: {
      start({ next, obs }) {
        held.push(obs.span);
        return next();
      },
      close({ next, obs }) {
        held.push(obs.span);
        return next();
      },
    },
  });
  const scope = await createScope({
    observe: withTrace({ export: (span) => void spans.push(span) }),
    capsules: [probe],
  }).ready;

  await scope.close();

  expect(spans.map((span) => [span.name, span.kind])).toEqual([
    ["probe.start", "manual"],
    ["probe.close", "manual"],
  ]);
  expect(held[0]).toBe(spans[0]);
  expect(held[1]).toBe(spans[1]);
});

test("a start and a close event say their kind", async () => {
  const kinds: string[] = [];
  const probe = capsule({
    label: "probe",
    hooks: {
      start(event) {
        kinds.push(event.kind);
        return event.next();
      },
      close(event) {
        kinds.push(event.kind);
        return event.next();
      },
    },
  });
  const scope = await createScope({ capsules: [probe] }).ready;

  await scope.close();

  expect(kinds).toEqual(["start", "close"]);
});

test("a label taken again in one scope gets its index; the first keeps its label", async () => {
  const spans: Observe.Span[] = [];
  const make = () => capsule({ label: "pool", hooks: { start: ({ next }) => next() } });
  const scope = await createScope({
    observe: withTrace({ export: (span) => void spans.push(span) }),
    capsules: [make(), make(), make()],
  }).ready;

  await scope.close();

  expect(scope.capsules.map((line) => line.label)).toEqual(["pool", "pool[2]", "pool[3]"]);
  expect(spans.map((span) => span.name).sort()).toEqual([
    "pool.start",
    "pool[2].start",
    "pool[3].start",
  ]);
});

test("the index skips a label another capsule already has", async () => {
  const make = (label: string) => capsule({ label });
  const scope = await createScope({
    capsules: [make("pool")(), make("pool")(), make("pool[2]")()],
  }).ready;

  await scope.close();

  expect(scope.capsules.map((line) => line.label)).toEqual(["pool", "pool[3]", "pool[2]"]);
});

test("a capsule with an empty label raises EmptyLabel when declared", () => {
  let error: unknown;

  try {
    capsule({ label: "" });
  } catch (thrown) {
    error = thrown;
  }

  if (!isError(error, "EmptyLabel")) throw error;
  expect(error.payload).toEqual({});
});
