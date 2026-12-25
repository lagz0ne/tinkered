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

/** An input that is hardly ever made twice, so no call is left out as one made before. */
const odd = z.object({ any: z.uuid() });

/** Adds one to the row, so that each call gives a new state. */
const grow = (box: DatabaseSync) =>
  operation({
    label: "grow",
    input: odd,
    run: () => {
      box.exec(`UPDATE box SET n = n + 1`);
      return { kind: "done", id: 1 };
    },
  });

/** Every input that a walk of ten states makes from one schema. */
async function inputsOf(input: z.ZodType, values: Walk.Fields = {}, states = 10) {
  const probe = operation({ label: "probe", input, run: () => null });
  const { seen, broken } = await walkBox((box) => ({ probe, grow: grow(box) }), {
    states,
    values,
  });
  expect(broken).toEqual([]);
  return seen.flatMap(({ act }) => (act.op === "probe" ? [act.input] : []));
}

const only = async (input: z.ZodType) => [...new Set(await inputsOf(input))];

test("an operation that changes nothing gets more calls than one that always does", async () => {
  const probe = operation({ label: "probe", input: odd, run: () => null });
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

  /** Only `grow 1` is done, and most calls fail: one of each comes before a second one that fails. */
  const more = { id: fc.constantFrom(1, 2, 3, 4) };
  const seen: boolean[] = [];
  for (let seed = 1; seed <= 12; seed++) {
    ran = [];
    await walkBox(app, { states: 1, beside: 2, values: more, seed });
    const made = ran.slice(0, -2);
    if (made.indexOf("grow 1") > 1) seen.push(ran.slice(-2).includes("grow 1"));
  }
  expect(seen.length).toBeGreaterThan(2);
  expect(seen).not.toContain(false);
});

/** Calls that go from one place to another, in the order of `parts`, where `ways` has such a way. */
async function placesOf(parts: string[][], ways: Record<number, number[]>) {
  const app = (box: DatabaseSync) =>
    Object.fromEntries(
      parts.map((_, to) => {
        const go = operation({
          label: `go${to}`,
          run: () => {
            const from = Number(box.prepare(`SELECT n FROM box`).get()?.n);
            if (ways[from]?.includes(to)) box.exec(`UPDATE box SET n = ${to}`);
            return { kind: "done", id: 1 };
          },
        });
        return [`go${to}`, go];
      }),
    );
  const { seen } = await walkBox(app, { parts: ({ box }) => parts[Number(box[0].n)] });

  const visited = seen.map(({ before }) => Number(before[0]));
  return visited.filter((each, at) => each !== visited[at - 1]);
}

test("a place with a part that is seldom met goes before one with many new pairs", async () => {
  const parts = [["a"], ["b"], ["c"], ["d"], ["b", "c", "d"], ["a", "z"]];
  expect(await placesOf(parts, { 0: [1, 2, 3], 3: [4, 5] })).toEqual([0, 1, 2, 3, 5, 4]);
});

test("of two places as rare, the one with the most pairs not met yet goes first", async () => {
  const parts = [
    ["a"],
    ["b"],
    ["c"],
    ["a", "b", "c"],
    ["a", "b", "c", "c"],
    ["a", "d"],
    ["d", "b"],
  ];
  const ways = { 0: [1, 2], 2: [3], 3: [4, 5], 5: [6] };
  expect(await placesOf(parts, ways)).toEqual([0, 1, 2, 3, 5, 6, 4]);
});

test("of two places alike, the one with the shorter way goes first", async () => {
  const parts = [["a"], ["b"], ["a", "a"], ["c"], ["b", "b"], ["b", "b", "b"]];
  const ways = { 0: [1, 2], 1: [3], 3: [4], 2: [5] };
  expect(await placesOf(parts, ways)).toEqual([0, 1, 3, 2, 5, 4]);
});

test("an operation that changes something in half of the states or more gets few calls", async () => {
  let called = 0;
  const once = (box: DatabaseSync) =>
    operation({
      label: "once",
      input: odd,
      run: () => {
        if (called++ === 0) box.exec(`UPDATE box SET n = n + 1`);
        return { kind: "done", id: 1 };
      },
    });
  const { seen } = await walkBox((box) => ({ once: once(box), grow: grow(box) }), { states: 3 });

  const places = [...new Set(seen.map(({ before }) => before[0]))];
  const calls = places.map(
    (place) => seen.filter(({ before, act }) => act.op === "once" && before[0] === place).length,
  );
  expect(calls).toEqual([12, 3, 12]);
});

test("a call that names another person is made by that person right after", async () => {
  const input = z.object({ who: z.enum(["ann", "bob", "nobody"]), ...odd.shape });
  const greet = operation({ label: "greet", input, run: () => null });
  const { seen } = await walkBox(() => ({ greet }), {
    people: { ann: scope, bob: scope },
    seed: 2,
  });

  const callOf = ({ by, input }: Walk.Call) => `${by} ${String(Object(input).who)}`;
  const calls = seen.map(({ act }) => callOf(act));
  const crossed = calls.filter((each) => ["ann bob", "bob ann"].includes(each));
  expect(crossed.length).toBeGreaterThan(0);
  expect(calls.length).toBe(12 + crossed.length);
  for (const each of new Set(crossed)) {
    const [, who] = each.split(" ");
    expect(calls[calls.indexOf(each) + 1]).toBe(`${who} ${who}`);
  }
});

/** The rules that one call breaks when it gives this answer and writes to the row it names. */
async function brokenBy(answer: () => unknown, sql = `UPDATE box SET n = n + 1`) {
  const mark = (box: DatabaseSync) =>
    operation({
      label: "mark",
      input: z.object({ id: z.literal(1) }),
      run: () => {
        box.exec(sql);
        return answer();
      },
    });
  const { broken } = await walkBox((box) => ({ mark: mark(box) }), { states: 1 });
  return broken.map((each) => each.split("\n")[0]);
}

test("only an answer that says no in full must write nothing", async () => {
  const no = ["says no but writes: mark"];
  const fail = { success: false };
  const refuse = () => {
    throw Object.assign(new Error("sign in"), { fault: "refused" });
  };

  expect(await brokenBy(() => null)).toEqual([]);
  expect(await brokenBy(() => "failed")).toEqual([]);
  expect(await brokenBy(() => ({ empty: [], lines: [{ success: true }] }))).toEqual([]);
  expect(await brokenBy(() => ({ empty: [] }))).toEqual([]);

  expect(await brokenBy(() => ({ empty: [], lines: [fail, { kind: "failed" }] }))).toEqual(no);
  expect(await brokenBy(() => ({ text: "abc", lines: [fail] }))).toEqual(no);
  expect(await brokenBy(refuse)).toEqual(no);
});

test("a raw error that wrote breaks two rules, and a long one is cut short in the rule", async () => {
  const fall = () => {
    throw new Error("x".repeat(70));
  };
  expect(await brokenBy(fall)).toEqual([
    `threw: mark ${"x".repeat(60)}`,
    "says no but writes: mark",
  ]);
});

test("a rule that is broken before any call is told with no call", async () => {
  const { broken } = await walkBox((box) => ({ grow: grow(box) }), {
    states: 2,
    always: { "more than ten": ({ box }) => (Number(box[0].n) > 10 ? undefined : "too few") },
  });
  expect(broken).toEqual(["always: more than ten\n  too few"]);
});

test("a file in an input shows its size", async () => {
  const input = z.object({ file: z.custom<Blob>() });
  const read = operation({
    label: "read",
    input,
    run: () => {
      throw new Error("no");
    },
  });
  const values = { file: fc.constant(new Blob(["abc"])) };
  const { broken } = await walkBox(() => ({ read }), { values });
  expect(broken).toEqual(['threw: read no\n  no\n  ann: read {"file":"3 bytes"}']);
});

test("a text has the odd ones that people type", async () => {
  const texts = (await inputsOf(z.string(), {}, 40)).map(String);
  const odd = ["Hóa đơn số 1", " a ", "O'Brien", "100%_", "<b>x</b>", "null", "0"];

  expect(texts).toEqual(expect.arrayContaining(odd));
  expect(texts.some((each) => /[^\p{Script=Latin}\p{Script=Common}]/u.test(each))).toBe(true);
  expect(
    (await inputsOf(z.string().min(2), {}, 40)).map((each) => String(each).trim().length),
  ).toSatisfy((all: number[]) => all.every((length) => length > 1));
});

test("a text of a known form has each shape of it", async () => {
  const mails = (await inputsOf(z.email(), {}, 20)).map(String);
  const form = /^[a-z0-9]{1,8}([.+_-][a-z0-9]{1,5})?@[a-z0-9]{1,8}(\.[a-z]{2,4}){1,2}$/;
  expect(mails.filter((each) => !form.test(each))).toEqual([]);
  for (const shape of [/^[a-z0-9]{2,}@/, /[.+_-][a-z0-9]{2,}@/, /@[a-z0-9]{2,}\./, /\..+\./]) {
    expect(mails.some((each) => shape.test(each.replace(/^.*(?=[.+_-].*@)/, "")))).toBe(true);
  }

  const guids = await inputsOf(z.guid());
  expect(guids.every((each) => z.guid().safeParse(each).success)).toBe(true);
  expect(await only(z.string().regex(/^ab$/))).toEqual(["ab"]);
  await expect(only(z.base64())).rejects.toThrow(
    'NoValues: probe: the walk makes no value for text of the format "base64"; name some in `values`',
  );
});

test("a rule over the whole input holds for each value: no call is made that the schema refuses", async () => {
  const steps = z.object({ steps: z.array(z.object({ no: z.number() })) });
  const apart = steps.refine(
    (all) => new Set(all.steps.map((s) => s.no)).size === all.steps.length,
  );

  const made = await inputsOf(apart, { no: fc.constantFrom(1, 2) });
  expect(made.length).toBeGreaterThan(30);
  expect(made.every((each) => apart.safeParse(each).success)).toBe(true);
  expect(made.some((each) => apart.parse(each).steps.length === 2)).toBe(true);
});

test("a schema that takes none of the values made asks for some", async () => {
  await expect(only(z.string().refine((text) => text === "the one word"))).rejects.toThrow(
    "NoValues: probe: the schema takes none of 100 values that the walk made; name some in `values`",
  );
});

test("a number with no form is whole at times, and at times not", async () => {
  const whole = (await inputsOf(z.number().min(0).max(1000))).filter(Number.isInteger).length;
  expect(whole).toBeGreaterThan(20);
  expect(whole).toBeLessThan(100);
});

test("a field left out is not there, and a given value is for a field with a default", async () => {
  const input = z.object({
    id: z.number().default(3),
    at: z.number().prefault(3),
    to: z.void().optional(),
  });
  const all = await inputsOf(input, { id: fc.constant(7), at: fc.constant(8) });
  const texts = all.map((each) => Object.entries(Object(each)).join(" "));
  expect(new Set(texts)).toEqual(new Set(["id,7 at,8", "id,7", "at,8", ""]));
});

test("a record has the keys and the values that its schema says", async () => {
  const texts = (await inputsOf(z.partialRecord(z.literal("k"), z.literal(1)))).map((each) =>
    JSON.stringify(each),
  );
  expect(new Set(texts)).toEqual(new Set(["{}", '{"k":1}']));
});

test("an object that is no operation is passed over", async () => {
  const { never } = await walkBox((box) => ({
    grow: grow(box),
    runs: { run: () => null },
    named: { label: "named" },
  }));
  expect(never).toEqual([]);
});

test("a call is made once in a state, and only the same call is the same", async () => {
  const lost = [undefined, null, Number.NaN, Infinity];
  const ones = [1n, 1, "1", "1n"];
  const bytes = [new Uint8Array([1, 2]), new Uint8Array([1, 2])];
  const files = [new File(["ab"], "a.txt"), new File(["cd"], "a.txt")];
  const maps = [new Map([[1, 2]]), new Map([[1, 3]])];
  const same = [{ a: 1 }, { a: 1 }];
  const all = [...lost, ...ones, ...bytes, ...files, ...maps, ...same];
  const probe = operation({
    label: "probe",
    input: z.object({ any: z.array(z.unknown()) }),
    run: () => null,
  });

  const states: unknown[][] = [];
  for (let seed = 1; seed <= 60; seed++) {
    const values = { any: fc.constantFrom(...all).map((each) => [each]) };
    const { seen } = await walkBox(() => ({ probe }), { values, seed, states: 1 });
    states.push(seen.map(({ act }) => Object(act.input).any[0]));
  }
  const areMadeInOne = (one: unknown, two: unknown) =>
    states.some((made) => made.includes(one) && made.includes(two));

  for (const made of states) expect(new Set(made).size).toBe(made.length);
  expect(areMadeInOne(same[0], same[1])).toBe(false);
  for (const alike of [lost, ones, bytes, files, maps, [files[0], maps[0]]]) {
    const apart = alike.flatMap((one, at) => alike.slice(at + 1).map((two) => [one, two]));
    expect(apart.filter(([one, two]) => !areMadeInOne(one, two))).toEqual([]);
  }
});

test("a big number in an input shows as one", async () => {
  const pay = operation({
    label: "pay",
    input: z.object({ sum: z.bigint() }),
    run: () => {
      throw new Error("no");
    },
  });
  const { broken } = await walkBox(() => ({ pay }), {
    values: { sum: fc.constant(5n) },
    states: 1,
  });
  expect(broken.join()).toContain(`ann: pay {"sum":"5n"}`);
});

test("a call is made again beside the rows of each kind of state, while calls are left", async () => {
  const met = new Set<number>();
  const count = (box: DatabaseSync) =>
    operation({
      label: "count",
      run: () => {
        met.add(Number(box.prepare("SELECT count(*) AS n FROM box").get()?.n));
        return { kind: "done" };
      },
    });
  const more = (box: DatabaseSync) =>
    operation({
      label: "more",
      run: () => {
        const { lastInsertRowid } = box.prepare("INSERT INTO box (n) VALUES (0)").run();
        return { kind: "done", id: Number(lastInsertRowid) };
      },
    });
  const walkWith = async (beside: number) => {
    met.clear();
    const { broken } = await walkBox((box) => ({ count: count(box), more: more(box) }), {
      parts: ({ box }) => box.map((_, at) => `row ${at}`),
      states: 3,
      beside,
    });
    expect(broken).toEqual([]);
    return Math.max(...met);
  };

  expect(await walkWith(0)).toBe(3);
  expect(await walkWith(500)).toBeGreaterThan(4);
});
