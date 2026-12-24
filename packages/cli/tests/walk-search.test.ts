import { DatabaseSync } from "node:sqlite";

import { createScope, operation } from "@tinkered/core";
import * as fc from "fast-check";
import { afterAll, expect, test } from "vitest";
import { z } from "zod";

import { type Walk, sqliteWorld, walk } from "@/walk/index";

const scope = createScope();

afterAll(() => scope.close());

/** Walks an app of one table, `box (id, n)`, which starts with one row that holds 0. */
async function walkBox(
  appOf: (box: DatabaseSync) => Record<string, object>,
  options: Partial<Walk.Options> = {},
) {
  const box = new DatabaseSync(":memory:");
  box.exec(`CREATE TABLE box (id INTEGER PRIMARY KEY, n INTEGER); INSERT INTO box VALUES (1, 0)`);
  const seen: { before: unknown[]; act: Walk.Call }[] = [];

  const found = await walk({
    world: sqliteWorld({ rows: (sql) => box.prepare(sql).all(), exec: (sql) => box.exec(sql) }),
    people: { ann: scope },
    operations: [appOf(box)],
    parts: ({ box }) => box.map(({ n }) => `n ${String(n)}`),
    beside: 0,
    judge: ({ before, act }) => {
      seen.push({ before: before.box.map(({ n }) => n), act });
      return undefined;
    },
    ...options,
  });
  return { ...found, seen };
}

/** Adds one to the row, so that each call gives a new state. */
const grow = (box: DatabaseSync) =>
  operation({
    label: "grow",
    run: () => {
      box.exec(`UPDATE box SET n = n + 1`);
      return { kind: "done", id: 1 };
    },
  });

/** Every input that a walk of ten states makes from one schema. */
async function inputsOf(input: z.ZodType, values: Walk.Fields = {}) {
  const probe = operation({ label: "probe", input, run: () => null });
  const { seen, broken } = await walkBox((box) => ({ probe, grow: grow(box) }), {
    states: 10,
    values,
  });
  expect(broken).toEqual([]);
  return seen.flatMap(({ act }) => (act.op === "probe" ? [act.input] : []));
}

const only = async (input: z.ZodType) => [...new Set(await inputsOf(input))];

test("an operation that changes nothing gets more calls than one that always does", async () => {
  const probe = operation({ label: "probe", run: () => null });
  const { seen, calls, states } = await walkBox((box) => ({ probe, grow: grow(box) }), {
    states: 4,
  });

  const made = (op: string) => seen.filter(({ act }) => act.op === op).length;
  expect(states).toBe(4);
  expect(made("probe")).toBe(4 * 12);
  expect(made("grow")).toBe(12 + 3 * 3);
  expect(calls).toBe(made("probe") + made("grow"));
});

test("the state with the rarest part goes next, then the one with the most new pairs", async () => {
  const parts = [["x"], ["x", "p"], ["x", "p", "q", "r"], ["x", "y"], ["x", "y", "p"], ["y", "x"]];
  const go = (box: DatabaseSync) =>
    operation({
      label: "go",
      input: z.object({ to: z.int() }),
      run: (_deps, { input: { to } }) => {
        box.exec(`UPDATE box SET n = ${to}`);
        return { kind: "done", id: 1 };
      },
    });
  const { seen } = await walkBox((box) => ({ go: go(box) }), {
    values: { to: fc.constantFrom(1, 2, 3, 4, 5) },
    parts: ({ box }) => parts[Number(box[0].n)],
  });

  const visited = seen.map(({ before }) => parts[Number(before[0])].toSorted().join(""));
  expect(visited.filter((each, at) => each !== visited[at - 1])).toEqual([
    "x",
    "pqrx",
    "pxy",
    "xy",
    "px",
  ]);
});

test("one seed gives the same calls again, and another seed gives others", async () => {
  const probe = operation({ label: "probe", input: z.object({ n: z.int() }), run: () => null });
  const callsOf = async (seed: number) =>
    (await walkBox(() => ({ probe }), { seed })).seen.map(({ act }) => act.input);

  expect(await callsOf(3)).toEqual(await callsOf(3));
  expect(await callsOf(3)).not.toEqual(await callsOf(9));
});

test("a number keeps to every end that its schema gives", async () => {
  expect(await only(z.int().gt(1).lt(3))).toEqual([2]);
  expect(await only(z.int().min(1).min(4).max(4).max(9))).toEqual([4]);
  expect(await only(z.int().min(4).gt(4).max(5))).toEqual([5]);
  expect(await only(z.int().min(4).lt(5).max(5))).toEqual([4]);

  expect(await only(z.number().min(2).max(2))).toEqual([2]);
  expect((await only(z.number().gt(1).lt(2))).length).toBeGreaterThan(9);
});

test("a number with one end, or none, stays within a thousand of it", async () => {
  const least = async (input: z.ZodType) => {
    const all = (await only(input)).map(Number);
    return [Math.min(...all), Math.max(...all)];
  };
  const between = (from: number, to: number) => [
    expect.toSatisfy((min: number) => min >= from && min < from + 100),
    expect.toSatisfy((max: number) => max <= to && max > to - 100),
  ];

  expect(await least(z.int())).toEqual(between(-1000, 1000));
  expect(await least(z.int().min(5000))).toEqual(between(5000, 6000));
  expect(await least(z.int().max(-5000))).toEqual(between(-6000, -5000));
});

test("a text keeps to its lengths, and an empty one comes only where it may", async () => {
  const lengths = async (input: z.ZodType) =>
    new Set((await only(input)).map((each) => String(each).length));

  expect(await lengths(z.string().min(2).max(2))).toEqual(new Set([2]));
  expect(await lengths(z.string().length(3))).toEqual(new Set([3]));
  expect(await only(z.string())).toContain("");
  expect(await only(z.string().min(1))).not.toContain("");
});

test("each kind of schema gives all of its choices", async () => {
  expect(new Set(await inputsOf(z.enum(["a", "b"])))).toEqual(new Set(["a", "b"]));
  expect(new Set(await inputsOf(z.literal([1, 2])))).toEqual(new Set([1, 2]));
  expect(new Set(await inputsOf(z.union([z.literal(1), z.null()])))).toEqual(new Set([1, null]));

  expect(new Set(await inputsOf(z.boolean().readonly()))).toEqual(new Set([true, false]));

  expect(new Set(await inputsOf(z.literal(1).optional()))).toEqual(new Set([1, undefined]));
  expect(new Set(await inputsOf(z.literal(1).nullable()))).toEqual(new Set([1, null]));
  expect(new Set(await inputsOf(z.literal(1).default(1)))).toEqual(new Set([1, undefined]));

  expect(new Set(await inputsOf(z.boolean().catch(true)))).toEqual(new Set([true, false]));
  expect(await only(z.literal("1").transform(Number))).toEqual(["1"]);
  expect(await only(z.undefined())).toEqual([undefined]);
});

test("a list, a record and an object hold what their schemas say", async () => {
  const texts = async (input: z.ZodType) =>
    new Set((await inputsOf(input)).map((each) => JSON.stringify(each)));

  expect(await texts(z.array(z.literal(1)))).toEqual(new Set(["[]", "[1]", "[1,1]", "[1,1,1]"]));
  expect(await texts(z.tuple([z.literal(1), z.literal("b")]))).toEqual(new Set(['[1,"b"]']));
  expect(
    await texts(z.record(z.enum(["a", "b"]).or(z.string().length(1)), z.literal(1))),
  ).toContain("{}");
  expect(await texts(z.object({ a: z.literal(1), b: z.literal(2).optional() }))).toEqual(
    new Set(['{"a":1}', '{"a":1,"b":2}']),
  );
});

test("a given value is for its field, inside a list too, and leaves out what may be", async () => {
  const input = z.object({
    ids: z.array(z.number()),
    id: z.number().optional(),
    note: z.object({ id: z.number().nullable() }),
  });
  const all = await inputsOf(input, { id: fc.constant(7), ids: fc.constant([5]) });
  const texts = new Set(all.map((each) => JSON.stringify(each)));

  expect(texts).toEqual(
    new Set([
      '{"ids":[5],"id":7,"note":{"id":7}}',
      '{"ids":[5],"id":7,"note":{"id":null}}',
      '{"ids":[5],"note":{"id":7}}',
      '{"ids":[5],"note":{"id":null}}',
    ]),
  );
});

test("the last word of an operation's own name is no field of its input", async () => {
  const save = operation({ label: "note.save", input: z.literal("x"), run: () => null });
  const values = { save: fc.constant("never") };
  const { seen } = await walkBox(() => ({ save }), { values });
  expect(new Set(seen.map(({ act }) => act.input))).toEqual(new Set(["x"]));

  const named = await walkBox(() => ({ save }), { values: { "note.save": fc.constant("x") } });
  expect(new Set(named.seen.map(({ act }) => act.input))).toEqual(new Set(["x"]));
});

test("each broken rule says what is wrong and the way there", async () => {
  const put = (box: DatabaseSync) =>
    operation({
      label: "put",
      input: z.object({ n: z.int() }),
      run: (_deps, { input: { n } }) => {
        box.exec(`INSERT INTO box (n) VALUES (${n})`);
        return n === 4 ? { kind: "failed", reason: "FULL" } : { kind: "done" };
      },
    });
  const wipe = (box: DatabaseSync) =>
    operation({
      label: "wipe",
      input: z.object({ id: z.int() }),
      run: () => {
        box.exec(`DELETE FROM box`);
        return { kind: "done" };
      },
    });
  const fall = operation({
    label: "fall",
    run: () => {
      throw new TypeError("outer", { cause: new RangeError("the inner one") });
    },
  });
  const { broken } = await walkBox((box) => ({ put: put(box), wipe: wipe(box), fall }), {
    values: { n: fc.constantFrom(3, 4), id: fc.constant(2) },
    parts: ({ box }) => [`${box.length} rows`],
    states: 5,
    judge: ({ act, before, after }) =>
      act.op === "put" && before.box.length === 2 ? `${after.box.length} rows` : undefined,
    always: {
      "three at most": ({ box }) => (box.length > 3 ? `${box.length} of them` : undefined),
    },
  });

  expect(broken.toSorted()).toEqual([
    [
      "always: three at most",
      "  4 of them",
      '  ann: put {"n":4}',
      '  ann: put {"n":3}',
      '  ann: put {"n":4}',
    ].join("\n"),
    ["model: put", "  3 rows", '  ann: put {"n":4}', '  ann: put {"n":3}'].join("\n"),
    [
      "says no but writes: put",
      '  {"kind":"failed","reason":"FULL"}, and box changed',
      '  ann: put {"n":4}',
    ].join("\n"),
    ["threw: fall the inner one", "  the inner one", "  ann: fall"].join("\n"),
    ["touches a row it does not name: wipe", '  box {"id":1,"n":0}', '  ann: wipe {"id":2}'].join(
      "\n",
    ),
  ]);
});

test("a refused call is no raw error, and an answer is cut short", async () => {
  const never = operation({
    label: "never",
    run: () => {
      throw Object.assign(new Error("sign in"), { fault: "refused" });
    },
  });
  const long = operation({ label: "long", run: () => ({ kind: "no", text: "x".repeat(200) }) });
  const nothing = operation({ label: "nothing", run: () => undefined });
  const found = await walkBox(() => ({ never, long, nothing }));

  expect(found.broken).toEqual([]);
  expect(found.never).toEqual([
    'never: {"kind":"refused","reason":"sign in"}',
    `long: {"kind":"no","text":"${"x".repeat(59)}`,
    "nothing: no answer",
  ]);
  expect(found.empty).toEqual([]);
});

test("as many calls as asked are made again beside others, each kind of answer in turn", async () => {
  let ran: string[] = [];
  const app = (box: DatabaseSync) => ({
    grow: operation({
      label: "grow",
      input: z.object({ id: z.int() }),
      run: (_deps, { input: { id } }) => {
        ran.push(`grow ${id}`);
        const { changes } = box.prepare(`UPDATE box SET n = n + 1 WHERE id = ?`).run(id);
        return { kind: changes ? "done" : "failed" };
      },
    }),
  });
  const values = { id: fc.constantFrom(1, 2) };

  const { calls } = await walkBox(app, { states: 2, beside: 4, values });
  expect(ran.length).toBe(calls + 4);
  expect(ran.slice(-4).toSorted()).toEqual(["grow 1", "grow 1", "grow 2", "grow 2"]);

  ran = [];
  expect((await walkBox(app, { states: 2, beside: 0, values })).calls).toBe(ran.length);
});
