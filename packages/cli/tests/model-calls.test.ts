import { rpc } from "@tinkered/core";
import * as fc from "fast-check";
import { expect, test } from "vitest";
import { z } from "zod";
import * as mini from "zod/mini";

import { callsOf } from "@/model/calls";

const inputs = {
  "note.save": z.object({
    id: z.int().positive().max(9),
    title: z.string().trim().min(1).max(20),
    kind: z.enum(["text", "list"]),
    tags: z.array(z.email()).max(3),
    due: z.string().nullable().optional(),
    more: z.record(z.string(), z.number()),
    part: z.union([z.literal("all"), z.object({ from: z.number().min(0) })]),
  }),
  "note.mark": mini.object({
    id: mini.int().check(mini.positive()),
    on: mini.optional(mini.boolean()),
  }),
};

const api = rpc(
  Object.fromEntries(
    Object.entries(inputs).map(([op, input]) => [op, { input, output: z.null() }]),
  ),
);

test("every made input is one its own schema takes, in zod and in zod/mini", async () => {
  const calls = callsOf(api);

  expect(Object.keys(calls)).toEqual(["note.save", "note.mark"]);
  for (const [op, schema] of Object.entries(inputs)) {
    const made = await fc.sample(calls[op]!, { numRuns: 300, seed: 1 });
    expect(made.filter(({ input }) => !schema.safeParse(input).success)).toEqual([]);
  }
});

test("a given value stands at each field of its name, and the longest address wins", async () => {
  const calls = callsOf(api, { id: fc.constant(7), "note.mark.id": fc.constant(8) });
  const ids = async (op: string) =>
    (await fc.sample(calls[op]!, { numRuns: 20, seed: 1 })).map(({ input }) => Object(input).id);

  expect(new Set(await ids("note.save"))).toEqual(new Set([7]));
  expect(new Set(await ids("note.mark"))).toEqual(new Set([8]));
});

test("an operation left out makes no call", () => {
  expect(Object.keys(callsOf(api, {}, ["note.save"]))).toEqual(["note.mark"]);
});

test("a field's value is not taken for the whole input of a call that ends in its name", async () => {
  const input = z.object({ mark: z.string(), on: z.boolean() });
  const calls = callsOf(rpc({ "note.mark": { input, output: z.null() } }), {
    mark: fc.constant("red"),
  });
  const [made] = await fc.sample(calls["note.mark"]!, { numRuns: 1, seed: 1 });

  expect(made?.input).toEqual({ mark: "red", on: expect.any(Boolean) });
});
