import { expect, test } from "vite-plus/test";

import { createScope } from "@/index";

test("close drains sync, async, throwing and rejecting onClose hooks in reverse order, one at a time", async () => {
  const ran: string[] = [];
  const thrown = new Error("thrown");
  const rejected = new Error("rejected");
  const scope = createScope();

  scope.onClose(() => void ran.push("sync"));
  scope.onClose(async () => {
    await Promise.resolve();
    ran.push("async");
  });
  scope.onClose(() => {
    ran.push("throws");
    throw thrown;
  });
  scope.onClose(() => {
    ran.push("rejects");
    return Promise.reject(rejected);
  });
  scope.onClose(() => void ran.push("last"));
  const result = await scope.close();

  expect(ran).toEqual(["last", "rejects", "throws", "async", "sync"]);
  expect(result.teardownErrors).toEqual([rejected, thrown]);
});
