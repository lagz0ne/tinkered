import { memory } from "@tinkered/core/testing";
import { afterAll, expect, test } from "vitest";
import { z } from "zod";

import { withCapsules, createScope, operation, resource, rpc } from "@/main";

// The implementation runs in its own layer, so a session-target resource (a transaction) ends
// with the implementation's own result: committed on success, rolled back on a throw. The
// request session's close is not the outcome (Hedl found this: writes ended "cancelled").

const ends: string[] = [];

const transaction = resource({
  label: "transaction",
  target: "session",
  factory: (_deps, { defer }) => {
    defer((end) => void ends.push(end.status));
    return {};
  },
});

const ok = operation({
  label: "ok.here",
  input: z.null(),
  depends: { tx: transaction },
  run: async () => null,
});

const boom = operation({
  label: "boom.here",
  input: z.null(),
  depends: { tx: transaction },
  run: async (): Promise<null> => {
    throw new Error("half written");
  },
});

const api = rpc({
  ok: { input: z.null(), output: z.null() },
  boom: { input: z.null(), output: z.null() },
});

const server = await createScope({
  capsules: withCapsules([api({ implement: { ok, boom } }), memory.server({ services: [api] })]),
}).ready;

const client = await createScope({
  capsules: withCapsules([memory.client({ peer: server }), api({ remote: memory.client })]),
}).ready;

afterAll(async () => {
  await client.close();
  await server.close();
});

test("over the wire: success commits, a throw rolls back", async () => {
  ends.length = 0;
  await client.run(api.ok, { input: null });
  await client.run(api.boom, { input: null }).catch(() => undefined);

  expect(ends).toEqual(["success", "failed"]);
});

test("in process: the same rule", async () => {
  ends.length = 0;
  await server.run(api.ok, { input: null });
  await server.run(api.boom, { input: null }).catch(() => undefined);

  expect(ends).toEqual(["success", "failed"]);
});
