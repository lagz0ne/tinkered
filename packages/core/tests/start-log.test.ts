import { describe, expect, it, test } from "vitest";

import { withTrace, withCapsules, createScope, capsule, isStarting, LEVELS, type Observe } from "@/index";

describe("capsule start", () => {
  it("capsule start logs before and after next reach the scope sink on the capsule's start span", async () => {
    const lines: Observe.Log[] = [];
    const scope = createScope({
      observe: withTrace({ history: 1, clock: () => 10, log: (line) => void lines.push(line) }),
      capsules: withCapsules([
        capsule({
          label: "outer",
          hooks: {
            async start(event) {
              event.log("before", { port: 3000, label: "mine", capsule: "caller" });
              await event.next();
              event.log("after");
            },
          },
        }),
        capsule({
          label: "inner",
          hooks: {
            start(event) {
              event.log("inside");
              return event.next();
            },
          },
        }),
      ]),
    });

    await scope.ready;
    await scope.close();

    expect(lines.map((l) => [l.message, l.span?.name, l.attributes])).toEqual([
      ["before", "outer.start", { port: 3000, label: "mine", capsule: "outer" }],
      ["inside", "inner.start", { capsule: "inner" }],
      ["after", "outer.start", { capsule: "outer" }],
    ]);
    expect(scope.spans().map((span) => span.name)).toEqual(["outer.start"]);
  });

  it("a destructured capsule start logger sends every level without span observation", async () => {
    const lines: Observe.Log[] = [];
    const scope = createScope({
      observe: withTrace({ clock: () => 7, log: (line) => void lines.push(line) }),
      capsules: withCapsules([
        capsule({
          label: "boot",
          hooks: {
            start(event) {
              const { log } = event;
              expect(event.log).toBe(log);

              log("plain");
              log.debug("debug");
              log.info("info");
              log.warn("warn");
              log.error("error");

              return event.next();
            },
          },
        }),
      ]),
    });

    await scope.ready;
    await scope.close();

    expect(lines).toEqual(
      [
        { message: "plain", level: LEVELS.info },
        { message: "debug", level: LEVELS.debug },
        { message: "info", level: LEVELS.info },
        { message: "warn", level: LEVELS.warn },
        { message: "error", level: LEVELS.error },
      ].map((line) => ({ ...line, time: 7, attributes: { capsule: "boot" }, span: undefined })),
    );
  });

  it("an info threshold drops capsule start debug lines before reading the clock", async () => {
    const lines: Observe.Log[] = [];
    let reads = 0;
    const scope = createScope({
      observe: withTrace({
        level: LEVELS.info,
        clock: () => reads++,
        log: (line) => void lines.push(line),
      }),
      capsules: withCapsules([
        capsule({
          label: "boot",
          hooks: {
            start(event) {
              event.log.debug("dropped");
              event.log.info("kept");
              return event.next();
            },
          },
        }),
      ]),
    });

    await scope.ready;
    await scope.close();

    expect(lines).toEqual([
      {
        time: 0,
        level: LEVELS.info,
        message: "kept",
        attributes: { capsule: "boot" },
        span: undefined,
      },
    ]);

    expect(reads).toBe(1);
  });

  it("capsule start logging without a sink reads no attributes; only the start span reads the clock", async () => {
    let reads = 0;
    let ticks = 0;

    const attributes = {
      get detail() {
        reads++;
        return "unused";
      },
    };
    const boot = capsule({
      label: "boot",
      hooks: {
        start(event) {
          event.log("plain", attributes);
          event.log.debug("debug", attributes);
          event.log.info("info", attributes);
          event.log.warn("warn", attributes);
          event.log.error("error", attributes);

          return event.next();
        },
      },
    });
    for (const observe of [undefined, { history: 1, clock: () => ticks++ }]) {
      const scope = createScope({ observe: withTrace(observe), capsules: withCapsules([boot]) });
      await scope.ready;
      await scope.close();
    }

    expect([reads, ticks]).toEqual([0, 2]);
  });

  it("a failed capsule start delivers the log before its throw", async () => {
    const lines: string[] = [];
    const failure = new Error("boot failed");
    const scope = createScope({
      observe: withTrace({ log: (line) => void lines.push(line.message) }),
      capsules: withCapsules([
        capsule({
          label: "boot",
          hooks: {
            start(event) {
              event.log.error("failed to boot");
              throw failure;
            },
          },
        }),
      ]),
    });
    await expect(scope.ready).rejects.toBe(failure);
    expect(lines).toEqual(["failed to boot"]);
  });

  it("a throwing capsule start log sink does not fail ready", async () => {
    const scope = createScope({
      observe: withTrace({
        log: () => {
          throw new Error("sink failed");
        },
      }),
      capsules: withCapsules([
        capsule({
          label: "boot",
          hooks: {
            async start(event) {
              event.log("before");
              await event.next();
              event.log("after");
            },
          },
        }),
      ]),
    });
    const live = await scope.ready;
    expect(isStarting(live)).toBe(false);
    expect(isStarting(scope)).toBe(true);
    await scope.close();
  });
});

test("a capsule close hook logs before and after next with the scope filter and clock", async () => {
  const lines: Observe.Log[] = [];
  const scope = createScope({
    observe: withTrace({ level: LEVELS.warn, clock: () => 12, log: (line) => void lines.push(line) }),
    capsules: withCapsules([
      capsule({
        label: "shutdown",
        hooks: {
          async close(event) {
            event.log.info("dropped");
            event.log.warn("before");
            const result = await event.next();
            event.log.error("after");
            return result;
          },
        },
      }),
    ]),
  });
  await scope.ready;
  await scope.close();
  expect(lines).toEqual([
    {
      time: 12,
      level: LEVELS.warn,
      message: "before",
      attributes: { capsule: "shutdown" },
      span: undefined,
    },
    {
      time: 12,
      level: LEVELS.error,
      message: "after",
      attributes: { capsule: "shutdown" },
      span: undefined,
    },
  ]);
});
