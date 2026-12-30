/** A call whose input fails its contract: what its `DataValidationFailed` carries (#55). */
import { memory } from "@tinkered/core/testing";
import { afterEach, expect, expectTypeOf, test } from "vitest";
import { z } from "zod";

import { withCapsules, createScope, isError, operation, rpc } from "@/main";
import type { Data, Errors } from "@/main";

const closers: Array<() => unknown> = [];

afterEach(async () => {
  for (const c of closers.splice(0).reverse()) await c();
});

const api = rpc({
  "note.add": {
    input: z.object({ text: z.string().min(3) }),
    output: z.object({ n: z.number() }),
  },
});

const add = operation({
  label: "note.add.do",
  input: api["note.add"].input,
  run: () => ({ n: 1 }),
});

test("DataValidationFailed's type names both payloads: a data check's and an rpc input's", () => {
  expectTypeOf<Errors.Payload<"DataValidationFailed">>().toEqualTypeOf<
    { label: string; cause: unknown } | { address: string; issues: readonly Data.SchemaIssue[] }
  >();
});

test("an rpc call with bad input fails with its address and issues, not label and cause (#55)", async () => {
  const server = await createScope({
    capsules: withCapsules([api({ implement: { "note.add": add } }), memory.server({ services: [api] })]),
  }).ready;
  closers.push(() => server.close());
  const client = await createScope({
    capsules: withCapsules([memory.client({ peer: server }), api({ remote: memory.client })]),
  }).ready;
  closers.push(() => client.close());

  const result = await client.settle(api["note.add"], { rawInput: { text: "x" } });

  if (result.status !== "failed" || !isError(result.error, "DataValidationFailed")) throw result;
  const { payload } = result.error;
  if (!("address" in payload)) throw payload;
  expect(payload.address).toBe("note.add");
  expect(payload.issues.map((issue) => issue.path)).toEqual([["text"]]);
});

/**
 * A call that answers with a promise rejects; it never throws first, as Web IDL turns a throw
 * into a rejected promise (#102). Bad input is this side's bug, so it is no fault.
 */
test("an rpc call with bad input rejects with DataValidationFailed, on either side, and is no fault (#102)", async () => {
  const server = await createScope({
    capsules: withCapsules([api({ implement: { "note.add": add } }), memory.server({ services: [api] })]),
  }).ready;
  closers.push(() => server.close());
  const client = await createScope({
    capsules: withCapsules([memory.client({ peer: server }), api({ remote: memory.client })]),
  }).ready;
  closers.push(() => client.close());

  const how = (call: () => Promise<unknown>) => {
    try {
      return call().then(
        () => "answered",
        (error: unknown) => `rejected: ${String(error)}, fault: ${api.fault.is(error)}`,
      );
    } catch (error) {
      return `threw: ${String(error)}`;
    }
  };

  expect([
    await how(() => client.run(api["note.add"], { input: { text: "x" } })),
    await how(() => server.run(api["note.add"], { input: { text: "x" } })),
  ]).toEqual([
    "rejected: Error: DataValidationFailed, fault: false",
    "rejected: Error: DataValidationFailed, fault: false",
  ]);
});
