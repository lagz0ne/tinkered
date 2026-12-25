import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterAll, expect, test, vi } from "vitest";

import type { Mutant } from "@/mutant";

const folder = mkdtempSync(join(tmpdir(), "tinker-pins-capsule-"));

afterAll(() => rmSync(folder, { recursive: true, force: true }));

/** The capsule and Core, loaded with these env values: the capsule reads them once, at load. */
async function load(env: { TINKER_TRACE?: string; TINKER_MUTANT?: string }) {
  vi.resetModules();
  Object.assign(process.env, env);
  const { exits } = await import("@/test");
  for (const name of Object.keys(env)) delete process.env[name];

  const core = await import("@tinkered/core");
  return { ...core, exits, scope: () => core.createScope({ capsules: [exits()] }) };
}

/** Each line of a trace starts with the test file that runs: here it is this one (ADR 0235). */
const here = `${fileURLToPath(import.meta.url)}\t`;

/** The capsule with a trace file, and the facts of the runs so far. */
async function traced(name: string) {
  const file = join(folder, `${name}.tsv`);
  const lib = await load({ TINKER_TRACE: file });
  const facts = () =>
    readFileSync(file, "utf8")
      .trimEnd()
      .split("\n")
      .map((line) => (line.startsWith(here) ? line.slice(here.length) : `not here: ${line}`));
  return { ...lib, facts };
}

const faulty = (fault: Mutant.Fault) => load({ TINKER_MUTANT: JSON.stringify(fault) });

test("a trace has each exit once, with its first plain answer as the sample", async () => {
  const { operation, scope, facts } = await traced("exits");
  const open = operation({
    label: "door.open",
    input: (raw) => Number(raw),
    run: (_, { input }) => (input > 2 ? { kind: "stuck" as const } : { kind: "open", by: input }),
  });
  const root = scope();

  for (const input of [1, 2, 3]) await root.run(open, { input });
  await root.close();

  expect(facts()).toEqual([
    "exit\tdoor.open\topen",
    'sample\tdoor.open\topen\t{"kind":"open","by":1}',
    "exit\tdoor.open\tstuck",
    'sample\tdoor.open\tstuck\t{"kind":"stuck"}',
  ]);
});

test("a trace has each call an op makes, and each write with the op that makes it", async () => {
  const { data, operation, scope, facts } = await traced("calls");
  const doors = data({ label: "doors", initial: 0 });
  const ring = operation({
    label: "ring",
    depends: { doors: doors.controller },
    run: ({ doors }) => doors.set(1),
  });
  const enter = operation({ label: "enter", depends: { ring }, run: ({ ring }) => ring.run() });
  const root = scope();

  await root.run(enter);
  await root.run(enter);
  root.controller(doors).set(2);
  await root.close();

  const lines = facts();
  expect(lines.filter((line) => line.startsWith("call"))).toEqual(["call\tenter\tring"]);
  expect(lines.filter((line) => line.startsWith("write"))).toEqual([
    "write\tring\tdoors",
    "write\t-\tdoors",
  ]);
});

const loop: Record<string, unknown> = { name: "loop" };
loop.self = { loop };
const twice = { a: 1 };

test.each<[string, unknown, string | undefined]>([
  ["null", null, "null"],
  ["a string", "a", '"a"'],
  ["a boolean", false, "false"],
  ["a number", 1.5, "1.5"],
  ["a list of plain values", [1, "a", null, [true]], '[1,"a",null,[true]]'],
  ["an object with no prototype", Object.assign(Object.create(null), { a: 1 }), '{"a":1}'],
  ["one object in two places", [twice, twice], '[{"a":1},{"a":1}]'],
  ["nothing", undefined, undefined],
  ["not a number", Number.NaN, undefined],
  ["a bigint in a field", { size: 1n }, undefined],
  ["a date", new Date(0), undefined],
  ["a map in a list", [1, new Map()], undefined],
  ["a function", () => 1, undefined],
  ["an object with a symbol key", { [Symbol("a")]: 1 }, undefined],
  ["a cycle", loop, undefined],
])("the sample of %s", async (name, value, sample) => {
  const { operation, scope, facts } = await traced(name);
  const answer = operation({ label: "answer", run: () => value });
  const root = scope();

  await root.run(answer);
  await root.close();

  const line = sample === undefined ? [] : [`sample\tanswer\tvalue\t${sample}`];
  expect(facts()).toEqual(["exit\tanswer\tvalue", ...line]);
});

test("a swap changes the one exit of the one op it names", async () => {
  const value = { kind: "gone" };
  const fault = { kind: "swap", op: "move", from: "shifted", to: "gone", value } as const;
  const { operation, scope } = await faulty(fault);
  const to = (label: string) =>
    operation({ label, input: (raw) => ({ kind: String(raw) }), run: (_, { input }) => input });
  const [move, turn] = [to("move"), to("turn")];
  const root = scope();

  expect(await root.run(move, { rawInput: "shifted" })).toEqual({ kind: "gone" });
  expect(await root.run(move, { rawInput: "stuck" })).toEqual({ kind: "stuck" });
  expect(await root.run(turn, { rawInput: "shifted" })).toEqual({ kind: "shifted" });
  await root.close();
});

test.each<[string, unknown, unknown]>([
  ["a number", 7, 0],
  ["zero", 0, 1],
  ["a string", "a", ""],
  ["an empty string", "", "x"],
  ["true", true, false],
  ["false", false, true],
  ["a list", [1, 2], []],
  ["an empty list, which has no empty twin", [], []],
  ["null, which has none", null, null],
  [
    "an object: each field",
    { n: 1, on: true, by: { id: "a" } },
    { n: 0, on: false, by: { id: "" } },
  ],
  ["an object: null for a field with no twin", { n: 1, list: [] }, { n: 0, list: null }],
  ["an object with no field", {}, {}],
])("the empty twin of %s", async (_name, value, twin) => {
  const { operation, scope } = await faulty({ kind: "empty", op: "answer", from: "value" });
  const answer = operation({ label: "answer", run: () => value });
  const root = scope();

  expect(await root.run(answer)).toEqual(twin);
  await root.close();
});

test("an empty twin keeps its `kind`; an answer that is only a `kind` stays", async () => {
  const { operation, scope } = await faulty({ kind: "empty", op: "find", from: "found" });
  const find = operation({
    label: "find",
    input: (raw) => Boolean(raw),
    run: (_, { input }) => ({ kind: "found", ...(input ? { id: "a" } : {}) }),
  });
  const root = scope();

  expect(await root.run(find, { rawInput: 1 })).toEqual({ kind: "found", id: "" });
  expect(await root.run(find, { rawInput: 0 })).toEqual({ kind: "found" });
  await root.close();
});

test("a drop loses the one write of the one op it names", async () => {
  const { data, operation, scope } = await faulty({ kind: "drop", op: "save", cell: "name" });
  const [name, size] = [data({ label: "name", initial: 0 }), data({ label: "size", initial: 0 })];
  const to = (label: string, value: number) =>
    operation({
      label,
      depends: { name: name.controller, size: size.controller },
      run: ({ name, size }) => {
        name.set(value);
        size.set(value);
      },
    });
  const root = scope();
  const seen = () => [root.controller(name).get(), root.controller(size).get()];

  await root.run(to("save", 1));
  expect(seen()).toEqual([0, 1]);
  await root.run(to("rename", 2));
  expect(seen()).toEqual([2, 2]);
  await root.close();
});

test("a fail stops the one call of the one op it names", async () => {
  const { operation, scope } = await faulty({ kind: "fail", op: "enter", callee: "ring" });
  const [ring, knock] = ["ring", "knock"].map((label) => operation({ label, run: () => label }));
  const calls = (label: string, callee: typeof ring) =>
    operation({ label, depends: { callee }, run: ({ callee }) => callee.run() });
  const root = scope();

  await expect((async () => root.run(calls("enter", ring)))()).rejects.toMatchObject({
    kind: "Mutant",
    payload: { op: "enter", callee: "ring" },
  });
  expect(await root.run(calls("enter", knock))).toBe("knock");
  expect(await root.run(calls("quit", ring))).toBe("ring");
  expect(await root.run(ring)).toBe("ring");
  await root.close();
});
