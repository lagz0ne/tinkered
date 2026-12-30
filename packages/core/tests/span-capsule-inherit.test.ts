import { expect, test } from "vitest";

import { withTrace, withCapsules, capsule, createScope, operation } from "@/main";

// #79: a span of a unit that no capsule exports takes its capsule from its parent span.

const step = operation({ label: "job.step", run: () => 1 });

const loop = operation({
  label: "job.loop",
  depends: { step: step.controller },
  run: ({ step }) => step.run(),
});

const kick = operation({
  label: "job.kick",
  depends: { loop: loop.controller },
  run: ({ loop }) => loop.run(),
});

const other = operation({ label: "other.work", run: () => 2 });
const near = capsule({ label: "near", exports: { other } });

const job = capsule({
  label: "job",
  exports: { kick },
  hooks: {
    async start({ next, run }) {
      await next();
      await run(loop, {}, { role: "worker", explain: "One loop at start" });
    },
  },
});

test("a private unit's span names the capsule of the span that ran it", async () => {
  const scope = createScope({ capsules: withCapsules([job()]), observe: withTrace({ history: 50 }) });
  await scope.ready;
  await scope.run(job.kick);

  const ops = scope
    .spans()
    .filter((s) => s.name.startsWith("job."))
    .map((s) => `${s.name}:${String(s.attributes.capsule)}`)
    .sort();
  expect(ops).toEqual([
    "job.kick:job",
    "job.loop:job",
    "job.loop:job",
    "job.start:job",
    "job.step:job",
    "job.step:job",
  ]);
  await scope.close();
});

test("an exported unit keeps its own capsule under another capsule's span", async () => {
  const relay = operation({
    label: "job.relay",
    depends: { other: other.controller },
    run: ({ other }) => other.run(),
  });
  const host = capsule({ label: "host", exports: { relay } });
  const scope = createScope({ capsules: withCapsules([near(), host()]), observe: withTrace({ history: 50 }) });
  await scope.ready;
  await scope.run(host.relay);

  const pairs = scope.spans().map((s) => [s.name, s.attributes.capsule]);
  expect(pairs).toContainEqual(["job.relay", "host"]);
  expect(pairs).toContainEqual(["other.work", "near"]);
  await scope.close();
});

test("a span with no capsule above it carries none", async () => {
  const bare = operation({ label: "bare.work", run: () => 3 });
  const scope = createScope({ observe: withTrace({ history: 10 }) });
  await scope.ready;
  scope.run(bare);

  expect(scope.spans().map((s) => s.attributes.capsule)).toEqual([undefined]);
  await scope.close();
});
