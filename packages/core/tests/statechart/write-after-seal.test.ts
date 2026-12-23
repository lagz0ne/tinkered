/** Bug 23 of docs/states/code-models: cell writes under a layer whose forced close began. The
 * paths come from the `calls` model. */
import { expect, test } from "vitest";

import { createScope, data, isError, operation } from "@/main";

/** An op that writes when its signal aborts, and says how the write ended. */
const lateWriter = (said: string[]) => {
  const cell = data({ label: "seal.cell", initial: 0 });
  const op = operation({
    label: "seal.op",
    depends: { cell: cell.controller },
    run: ({ cell }, ctx) =>
      new Promise<void>((done) => {
        ctx.signal.addEventListener("abort", () => {
          try {
            cell.set(1);
            said.push("written");
          } catch (error) {
            if (!isError(error, "Disposed")) throw error;
            said.push("refused");
          }
          done();
        });
      }),
  });
  return { cell, op };
};

test("bug 23: a call with a signal writes nothing once a forced close began (README, ADR 0182 d3)", async () => {
  const said: string[] = [];
  const { cell, op } = lateWriter(said);
  const scope = createScope();
  const heard: number[] = [];
  scope.controller(cell).watch((next) => void heard.push(next));

  // 1. A call with its own signal runs. 2. You close, forced: its signal aborts, and it writes.
  const run = scope.run(op, { signal: new AbortController().signal }).catch(() => {});
  await scope.close();
  await run;

  expect({ said, heard }).toEqual({ said: ["refused"], heard: [] });
});

test("bug 23: a session under a scope writes nothing once the scope's forced close began", async () => {
  const said: string[] = [];
  const { op } = lateWriter(said);
  const scope = createScope();
  const session = scope.createSession();

  // 1. A call runs in the session. 2. You close the root, forced.
  const run = session.run(op).catch(() => {});
  await scope.close();
  await run;

  expect(said).toEqual(["refused"]);
});
