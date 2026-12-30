import { memory } from "@tinkered/core/testing";
import { expect, test } from "vitest";

import { withTrace, keyedData, withCapsules, capsule, createScope, data, operation, remoteData, withRemoteDataServer, resource, transport } from "@/main";
import type { Observe } from "@/main";

/** ADR 0196: a worker run from a start or close hook is the root of its own trace, with a
 * `link` event that names the hook's span. */

const worker = { role: "worker", explain: "Runs on" } as const;

const pulse = resource({ label: "pump.pulse", factory: () => 1 });
const beat = operation({ label: "pump.beat", depends: { pulse }, run: ({ pulse }) => pulse });
const warm = operation({ label: "pump.warm", run: () => 2 });

const pump = capsule({
  label: "pump",
  hooks: {
    async start({ next, run }) {
      await run(beat, {}, worker);
      return next();
    },
  },
});

/** A sink for one root: every span it ends and every line it logs. */
function recorder() {
  const spans: Observe.Span[] = [];
  const logs: Observe.Log[] = [];
  const observe = {
    export: (span: Observe.Span) => void spans.push(span),
    log: (line: Observe.Log) => void logs.push(line),
  };
  return { spans, logs, observe, named: (name: string) => spans.find((s) => s.name === name)! };
}

/** The `traceparent` of each `link` event on a span. */
const linksOf = (span: Observe.Span) =>
  span.events.filter((e) => e.name === "link").map((e) => e.attributes.traceparent);

/** A span's id as a transport sends it (ADR 0076). */
const parentText = (span: Observe.Span) =>
  `00-${span.traceId}-${span.spanId}-${span.sampled ? "01" : "00"}`;

test("a worker run from a start hook opens a new trace, with no parent", async () => {
  const seen = recorder();

  const scope = await createScope({ observe: withTrace(seen.observe), capsules: withCapsules([pump()]) }).ready;
  await scope.close();

  const start = seen.named("pump.start");
  const run = seen.named("pump.beat");
  expect(run.parentId).toBeUndefined();
  expect(run.traceId).not.toBe(start.traceId);
});

test("that root links the start span once and keeps its capsule", async () => {
  const seen = recorder();

  const scope = await createScope({ observe: withTrace(seen.observe), capsules: withCapsules([pump()]) }).ready;
  await scope.close();

  const start = seen.named("pump.start");
  const run = seen.named("pump.beat");
  const linked = seen.spans.filter((s) => linksOf(s).length > 0);
  expect(linked.map((s) => [s.name, linksOf(s)])).toEqual([["pump.beat", [parentText(start)]]]);
  expect(seen.named("pump.pulse").traceId).toBe(run.traceId);
  expect(run.attributes.capsule).toBe("pump");
});

test("the link carries the start span's sampled flag", async () => {
  const seen = recorder();
  const trace = { traceId: "a".repeat(32), parentSpanId: "b".repeat(16), sampled: false };

  const scope = await createScope({ observe: withTrace(seen.observe), trace, capsules: withCapsules([pump()]) }).ready;
  await scope.close();

  const start = seen.named("pump.start");
  expect(linksOf(seen.named("pump.beat"))).toEqual([`00-${trace.traceId}-${start.spanId}-00`]);
});

test("a setup, handler or state run from a start hook stays a child of it, as its log does", async () => {
  const seen = recorder();
  const roles = ["setup", "handler", "state"] as const;
  const warmer = capsule({
    label: "warmer",
    hooks: {
      async start({ next, run, log }) {
        for (const role of roles) await run(warm, {}, { role, explain: "Short" });
        log("warmed");
        return next();
      },
    },
  });

  const scope = await createScope({ observe: withTrace(seen.observe), capsules: withCapsules([warmer()]) }).ready;
  await scope.close();

  const start = seen.named("warmer.start");
  const runs = seen.spans.filter((s) => s.name === "pump.warm");
  expect(runs.map((s) => [s.parentId, s.traceId, s.events])).toEqual(
    roles.map(() => [start.id, start.traceId, []]),
  );
  const warmed = seen.logs.filter((l) => l.message === "warmed");
  expect(warmed.map((l) => l.span?.spanId)).toEqual([start.spanId]);
});

test("a worker run from a close hook is a root that links the close span", async () => {
  const seen = recorder();
  const flush = capsule({
    label: "flush",
    hooks: {
      async close({ next, run }) {
        await run(warm, {}, worker);
        return next();
      },
    },
  });

  const scope = await createScope({ observe: withTrace(seen.observe), capsules: withCapsules([flush()]) }).ready;
  await scope.close({ graceful: true });

  const run = seen.named("pump.warm");
  expect(run.parentId).toBeUndefined();
  expect(linksOf(run)).toEqual([parentText(seen.named("flush.close"))]);
});

test("a worker run that a run hook starts stays a child of the run it is in, with no link", async () => {
  const seen = recorder();
  const kick = operation({ label: "pump.kick", run: async () => 3 });
  const relay = capsule({
    label: "relay",
    governance: true,
    hooks: {
      async run(event) {
        if (event.target !== kick) return event.next();
        await event.run(warm, {}, worker);
        return event.next();
      },
    },
  });

  const scope = await createScope({ observe: withTrace(seen.observe), capsules: withCapsules([relay()]) }).ready;
  await scope.run(kick);
  await scope.close();

  const run = seen.named("pump.warm");
  expect(run.parentId).toBe(seen.named("pump.kick").id);
  expect(run.events).toEqual([]);
});

test("remoteData's stream runs link its start even after the start span ended, every round alike", async () => {
  type Task = { project: string; id: string };
  const count = data({ initial: 0 });
  const tasks = keyedData({
    label: "worker.tasks",
    mode: "keyed",
    key: (t: Task) => ({ project: t.project, id: t.id }),
  });
  const board = remoteData({ count, tasks });
  const opened: string[] = [];
  const opens = operation({
    label: "worker.opens",
    input: transport.hook.start,
    run: (_, { input }) => void opened.push(input.key),
  });
  const server = await createScope({
    capsules: withCapsules([board({ serve: withRemoteDataServer(), onStart: [opens] }), memory.server({ services: [board] })]),
  }).ready;
  const seen = recorder();
  const tab = await createScope({
    observe: withTrace(seen.observe),
    capsules: withCapsules([memory.client({ peer: server }), board({ read: memory.client })]),
  }).ready;
  const state = tab.resolve(board.status(board.tasks.where({ project: "p1" })));
  const stop = state.watch(() => undefined);
  await expect.poll(() => state.get()?.status).toBe("ready");

  server.run(board.drop);
  await expect
    .poll(() => opened.filter((key) => key !== "tasks.ask").sort())
    .toEqual(["count", "count", "tasks", "tasks"]);
  stop();
  await tab.close();
  await server.close();

  const start = parentText(seen.named("remoteData[2].start"));
  const rounds = seen.spans
    .filter((s) => s.name === "count" || s.name === "tasks")
    .sort((a, b) => a.name.localeCompare(b.name));
  expect(rounds.map((s) => [s.name, s.parentId, linksOf(s)])).toEqual([
    ["count", undefined, [start]],
    ["count", undefined, [start]],
    ["tasks", undefined, [start]],
    ["tasks", undefined, [start]],
  ]);
});
