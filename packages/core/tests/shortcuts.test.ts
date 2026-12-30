import { DatabaseSync } from "node:sqlite";

import { capsule, createScope, namespace, operation, tag, transport, withCapsules } from "@tinkered/core";
import type { Capsule } from "@tinkered/core";
import { afterEach, expect, test } from "vitest";
import { z } from "zod";

import { comparing, linkedRoutes, shortcuts } from "@/linked";
import type { Linked, Named } from "@/linked";

// `shortcuts` (ADR 0218): the operations the graph lists as reads keep their answers
// until a table they read is written. Each test counts the runs of the body.

const db = tag<DatabaseSync>({ label: "db" });
const text = z.string();

const ran = { list: 0, parse: 0, fails: 0, page: 0, slow: 0, byName: 0 };

const list = operation({
  label: "store.list",
  input: z.object({ under: z.number() }),
  depends: { db: db.required },
  run: ({ db }, { input }) => {
    ran.list++;
    return db.prepare("select id, name from mails where id < ?").all(input.under);
  },
});

const add = operation({
  label: "store.add",
  input: text,
  depends: { db: db.required },
  run: ({ db }, { input }) => void db.prepare("insert into mails (name) values (?)").run(input),
});

const note = operation({
  label: "store.note",
  input: text,
  depends: { db: db.required },
  run: ({ db }, { input }) => void db.prepare("insert into notes (name) values (?)").run(input),
});

/** Writes, then waits, so a read can come before it ends. */
const addSlow = operation({
  label: "store.addSlow",
  input: text,
  depends: { db: db.required },
  run: async ({ db }, { input }) => {
    db.prepare("insert into mails (name) values (?)").run(input);
    await new Promise((r) => setTimeout(r, 5));
    if (input === "bad") throw new Error("no");
  },
});

/** Writes, reads its own write, then rolls back. */
const undone = operation({
  label: "store.undone",
  depends: { db: db.required, list },
  run: ({ db, list }) => {
    const seen: number[] = [];
    db.exec("begin");

    db.prepare("insert into mails (name) values ('gone')").run();
    seen.push(list.run({ input: { under: 99 } }).length);
    db.exec("rollback");

    return seen[0];
  },
});

const parse = operation({
  label: "mail.parse",
  input: z.object({ raw: z.instanceof(Uint8Array), as: text }),
  run: async (_, { input }) => {
    ran.parse++;
    await Promise.resolve();
    return { size: input.raw.length, as: input.as };
  },
});

const fails = operation({
  label: "mail.fails",
  input: text,
  run: async () => {
    ran.fails++;
    throw new Error("no");
  },
});

const page = operation({
  label: "mail.page",
  input: text,
  run: (_, { input }) => (ran.page++, new Response(input)),
});

/** Reads, then waits, so a write can come while it runs. */
const slow = operation({
  label: "store.slow",
  input: text,
  depends: { db: db.required },
  run: async ({ db }) => {
    ran.slow++;
    const rows = db.prepare("select id, name from mails").all();
    await new Promise((r) => setTimeout(r, 20));
    return rows.length;
  },
});

/** Answers with a map of lists. */
const byName = operation({
  label: "store.byName",
  input: z.unknown(),
  run: () => {
    ran.byName++;
    return new Map([["a", [1]]]);
  },
});

/** Answers with an object its own code froze, that holds an open list, and holds itself. */
const shallow = operation({
  label: "store.shallow",
  run: () => {
    const open: { list: number[]; self?: unknown } = { list: [1] };
    open.self = open;
    return Object.freeze(open);
  },
});

const linked: Linked = {
  keeps: [[list, "mails"], [slow, "mails"], [parse], [fails], [page], [byName], [shallow]],
  writes: [
    [add, "mails"],
    [note, "notes"],
    [undone, "mails"],
    [addSlow, "mails"],
  ],
};

const closers: Array<() => unknown> = [];

afterEach(async () => {
  for (const c of closers.splice(0).reverse()) await c();
});

async function boot(file: Linked = linked, capsules: Capsule.Binding = shortcuts(file)) {
  const at = new DatabaseSync(":memory:");
  at.exec("create table mails (id integer primary key, name text)");
  at.exec("create table notes (id integer primary key, name text)");
  const scope = await createScope({
    tags: [db(at)],
    capsules: withCapsules([capsules]),
  }).ready;
  closers.push(() => scope.close());

  Object.assign(ran, { list: 0, parse: 0, fails: 0, page: 0, slow: 0, byName: 0 });
  return scope;
}

const under = (n: number) => ({ input: { under: n } });

test("a read keeps its answer for the same input, and runs for another input", async () => {
  const scope = await boot();
  await scope.run(add, { input: "a" });

  expect(await scope.run(list, under(9))).toEqual([{ id: 1, name: "a" }]);
  expect(await scope.run(list, under(9))).toEqual([{ id: 1, name: "a" }]);
  expect(ran.list).toBe(1);
  expect(await scope.run(list, under(1))).toEqual([]);
  expect(ran.list).toBe(2);
});

test("a write to its table ends the answer; a write to another table does not", async () => {
  const scope = await boot();
  await scope.run(list, under(9));
  await scope.run(note, { input: "n" });
  await scope.run(list, under(9));
  expect(ran.list).toBe(1);

  await scope.run(add, { input: "a" });
  expect(await scope.run(list, under(9))).toEqual([{ id: 1, name: "a" }]);
  expect(ran.list).toBe(2);
});

test("a write the graph cannot name ends every answer that reads a table", async () => {
  const scope = await boot({ ...linked, writes: [[note, "*"]] });
  await scope.run(list, under(9));
  await scope.run(note, { input: "n" });
  await scope.run(list, under(9));

  expect(ran.list).toBe(2);
});

test("a read of a table the graph cannot name is kept until any write", async () => {
  const scope = await boot({ ...linked, keeps: [[list, "*"]] });
  await scope.run(list, under(9));
  await scope.run(list, under(9));
  expect(ran.list).toBe(1);

  await scope.run(note, { input: "n" });
  await scope.run(list, under(9));
  expect(ran.list).toBe(2);
});

test("an async write keeps its table busy until it settles, also when it fails", async () => {
  const scope = await boot();
  for (const input of ["a", "bad"]) {
    ran.list = 0;
    const writing = scope.settle(addSlow, { input });
    await scope.run(list, under(9));
    await scope.run(list, under(9));
    expect(ran.list).toBe(2);

    await writing;
    await scope.run(list, under(9));
    await scope.run(list, under(9));
    expect(ran.list).toBe(3);
  }
});

test("an operation keeps 32 answers; the one kept longest ago goes first", async () => {
  const scope = await boot();
  const ask = (n: number) => scope.run(list, under(n));
  for (let n = 1; n <= 32; n++) for (const _ of [1, 2]) await ask(n);
  expect(ran.list).toBe(32);

  await scope.run(add, { input: "a" });
  for (let n = 1; n <= 33; n++) await ask(n);
  ran.list = 0;
  await ask(2);
  expect(ran.list).toBe(0);
  await ask(1);
  expect(ran.list).toBe(1);
});

test("an answer kept again counts as the newest", async () => {
  const scope = await boot({ ...linked, writes: [[note, "mails"]] });
  const ask = (n: number) => scope.run(list, under(n));
  for (let n = 1; n <= 32; n++) for (const _ of [1, 2]) await ask(n);
  await scope.run(note, { input: "n" });
  await ask(1);
  await ask(33);

  ran.list = 0;
  await ask(1);
  expect(ran.list).toBe(0);
});

test("a read inside a transaction sees its rows, also when it is the first read", async () => {
  const scope = await boot();
  expect(await scope.run(undone)).toBe(1);
  expect(await scope.run(list, under(99))).toEqual([]);
});

test("a read inside a transaction sees its rows, and a rollback leaves nothing kept", async () => {
  const scope = await boot();
  expect(await scope.run(list, under(99))).toEqual([]);

  expect(await scope.run(undone)).toBe(1);
  expect(await scope.run(list, under(99))).toEqual([]);
});

test("a write while a read runs: the read's answer is not kept", async () => {
  const scope = await boot();
  const first = scope.run(slow, { input: "" });
  await scope.run(add, { input: "a" });

  expect(await first).toBe(0);
  expect(await scope.run(slow, { input: "" })).toBe(1);
  expect(ran.slow).toBe(2);
});

test("a caller that waited on a read gets no answer from before a write", async () => {
  const scope = await boot();
  const both = [scope.run(slow, { input: "" }), scope.run(slow, { input: "" })];
  await scope.run(add, { input: "a" });

  expect(await Promise.all(both)).toEqual([0, 1]);
});

test("bytes are one input by identity, with the rest of the input beside them", async () => {
  const scope = await boot();
  const raw = new Uint8Array([1, 2, 3]);
  const ask = (raw: Uint8Array, as: string) => scope.run(parse, { input: { raw, as } });

  expect(await ask(raw, "text")).toEqual({ size: 3, as: "text" });
  expect(await ask(raw, "text")).toEqual({ size: 3, as: "text" });
  expect(ran.parse).toBe(1);
  expect(await ask(raw, "html")).toEqual({ size: 3, as: "html" });
  await ask(new Uint8Array([1, 2, 3]), "text");
  expect(ran.parse).toBe(3);
});

test("an async operation still answers with a promise when its answer is kept", async () => {
  const seen: unknown[] = [];
  const caller = operation({
    label: "caller",
    input: z.instanceof(Uint8Array),
    depends: { parse },
    run: ({ parse }, { input }) => {
      const got = parse.run({ input: { raw: input, as: "x" } });
      seen.push(got instanceof Promise);
      return got;
    },
  });
  const scope = await boot();
  const raw = new Uint8Array(2);
  await scope.run(caller, { input: raw });
  await scope.run(caller, { input: raw });
  await new Promise((r) => setTimeout(r, 1));
  expect(await scope.run(caller, { input: raw })).toEqual({ size: 2, as: "x" });

  expect([seen, ran.parse]).toEqual([[true, true, true], 1]);
});

test("a failure and an answer that is not plain data are never kept", async () => {
  const scope = await boot();
  for (let i = 0; i < 2; i++) {
    expect(await scope.settle(fails, { input: "a" })).toMatchObject({ status: "failed" });
    expect(await (await scope.run(page, { input: "a" })).text()).toBe("a");
  }

  expect([ran.fails, ran.page]).toEqual([2, 2]);
});

test("an answer with a part that cannot be read-only is never kept, and stays open", async () => {
  const held = { made: new Date(1), list: [1] };
  const closed = Object.freeze(new Map([["a", [1]]]));
  const seen = { dated: 0, mapped: 0 };
  const dated = operation({ label: "dated", run: () => (seen.dated++, held) });
  const mapped = operation({ label: "mapped", run: () => (seen.mapped++, closed) });
  const scope = await boot({ keeps: [[dated], [mapped]] });

  for (let i = 0; i < 3; i++) {
    expect(scope.run(dated)).toBe(held);
    expect(scope.run(mapped)).toBe(closed);
  }
  expect(seen).toEqual({ dated: 3, mapped: 3 });
  expect(Object.isFrozen(held)).toBe(false);
});

test("a kept answer is frozen, so one reader cannot change what the next one gets", async () => {
  const scope = await boot();
  await scope.run(add, { input: "a" });
  const rows = await scope.run(list, under(9));

  expect(() => rows.push({ id: 2, name: "b" })).toThrow(TypeError);
  expect(() => (rows[0]!.name = "c")).toThrow(TypeError);
  expect(await scope.run(list, under(9))).toEqual([{ id: 1, name: "a" }]);
});

test("two scopes keep their own answers, and a session shares its scope's", async () => {
  const one = await boot();
  await one.run(add, { input: "a" });
  await one.run(list, under(9));
  const session = one.createSession();
  await session.run(list, under(9));
  await session.close();
  expect(ran.list).toBe(1);

  const two = await boot();
  expect(await two.run(list, under(9))).toEqual([]);
});

test("a run in a namespace keeps nothing", async () => {
  const scope = await boot();
  const ns = namespace();
  await scope.run(list, { ...under(9), ns });
  await scope.run(list, { ...under(9), ns });

  expect(ran.list).toBe(2);
});

test("two callers at the same time share one run", async () => {
  const scope = await boot();
  const raw = new Uint8Array(4);
  const ask = () => scope.run(parse, { input: { raw, as: "x" } });

  expect(await Promise.all([ask(), ask(), ask()])).toEqual(Array(3).fill({ size: 4, as: "x" }));
  expect(ran.parse).toBe(1);
});

test("a caller that waited on a failed run runs itself", async () => {
  const scope = await boot();
  const ask = () => scope.settle(fails, { input: "a" });
  const ends = await Promise.all([ask(), ask()]);

  expect(ends.map(({ status }) => status)).toEqual(["failed", "failed"]);
  expect(ran.fails).toBe(2);
});

test("a kept map is read-only, with the lists it holds", async () => {
  const scope = await boot();
  const got = await scope.run(byName, { input: 1 });

  expect(await scope.run(byName, { input: 1 })).toBe(got);
  expect(() => got.set("b", [2])).toThrow("read-only");
  expect(() => got.get("a")!.push(2)).toThrow(TypeError);
});

test("an answer its own code froze is read-only to its leaves too, also when it holds itself", async () => {
  const scope = await boot();
  const first = scope.run(shallow);
  expect(scope.run(shallow)).toBe(first);
  expect(() => first.list.push(2)).toThrow(TypeError);
});

test("an input that text cannot tell apart is never a key", async () => {
  const scope = await boot();
  const inputs = [new Map([[1, 1]]), new Map(), { at: Number.NaN }, { at: null }, { n: 1n }];
  for (const input of inputs) await scope.run(byName, { input });
  expect(ran.byName).toBe(5);

  const buffer = Buffer.from("ab");
  for (let i = 0; i < 2; i++) await scope.run(byName, { input: { buffer } });
  await scope.run(byName, { input: { buffer: Buffer.from("ab") } });
  expect(ran.byName).toBe(7);
});

test("an operation that never hits stops keeping, and tries again later", async () => {
  const scope = await boot();
  for (let i = 0; i < 40; i++) await scope.run(byName, { input: i });
  await scope.run(byName, { input: 39 });
  expect(ran.byName).toBe(41);

  for (let i = 0; i < 64; i++) await scope.run(byName, { input: "same" });
  const before = ran.byName;
  await scope.run(byName, { input: "same" });
  expect(ran.byName).toBe(before);
});

test("a server in the scope reads the addresses the graph lists; none when it lists none", async () => {
  const routesOf = async (file: Linked) => {
    let seen: readonly string[] | undefined;
    const server = capsule({
      label: "server",
      hooks: {
        start: async ({ load, next }) => {
          await next();
          seen = load(linkedRoutes, transport.kept).get();
        },
      },
    });

    const scope = createScope({ capsules: withCapsules([shortcuts(file), server]) });
    closers.push(() => scope.close());
    await scope.ready;
    return seen;
  };

  expect(await routesOf({ routes: ["greet"] })).toEqual(["greet"]);
  expect(await routesOf({})).toEqual([]);
});

const named: Named = {
  keeps: { "store.list": ["mails"], "store.slow": ["mails"], "mail.parse": [], "store.byName": [] },
  writes: { "store.add": ["mails"] },
};

/** The labels `comparing` said are wrong. */
const said: string[] = [];

/** A scope with the proof of a list in a capsule, as `exits` of `@tinkered/cli/test` has it. */
function compared(list: Named = named) {
  said.length = 0;
  const { start, run } = comparing(list, (label) => said.push(label));
  const proof = capsule({
    label: "proof",
    governance: true,
    hooks: {
      start: (event) => {
        start(event);
        return event.next();
      },
      run,
    },
  });
  return boot({}, proof);
}

test("compared: every run is a full run, and an equal answer says nothing", async () => {
  const scope = await compared();
  const raw = new Uint8Array([1, 2]);
  for (let i = 0; i < 3; i++) {
    expect(await scope.run(list, under(9))).toEqual([]);
    expect(await scope.run(parse, { input: { raw, as: "x" } })).toEqual({ size: 2, as: "x" });
    expect(await scope.run(byName, { input: 1 })).toEqual(new Map([["a", [1]]]));
  }

  expect([ran.list, ran.parse, ran.byName]).toEqual([3, 3, 3]);
  expect(said).toEqual([]);
});

test("compared: a write the list does not name is said, and the answer is right", async () => {
  const scope = await compared({ ...named, writes: {} });
  await scope.run(list, under(9));
  await scope.run(add, { input: "a" });

  expect(await scope.run(list, under(9))).toEqual([{ id: 1, name: "a" }]);
  expect(said).toEqual(["store.list"]);
});

test("compared: an async answer that changed with no write the list names is said", async () => {
  const scope = await compared({ ...named, writes: {} });
  await scope.run(slow, { input: "" });
  await scope.run(add, { input: "a" });

  expect(await scope.run(slow, { input: "" })).toBe(1);
  expect(said).toEqual(["store.slow"]);
});

test("compared: a write while a read runs is no error, and two at once run twice", async () => {
  const scope = await compared();
  expect(await scope.run(slow, { input: "" })).toBe(0);
  const again = [scope.run(slow, { input: "" }), scope.run(slow, { input: "b" })];
  again.push(scope.run(slow, { input: "b" }));
  await scope.run(add, { input: "a" });

  await Promise.all(again);
  expect(ran.slow).toBe(4);
  expect(said).toEqual([]);
});

test("compared: two at once are two full runs, and a run in progress is no answer to compare", async () => {
  const scope = await compared();
  await Promise.all([scope.run(slow, { input: "" }), scope.run(slow, { input: "" })]);

  expect(ran.slow).toBe(2);
  expect(said).toEqual([]);
});

test("compared: a write ends the answers of a read whose table has no name", async () => {
  const scope = await compared({ keeps: { "store.list": ["*"] }, writes: named.writes });
  await scope.run(list, under(9));
  await scope.run(add, { input: "a" });

  expect(await scope.run(list, under(9))).toEqual([{ id: 1, name: "a" }]);
  expect(said).toEqual([]);
});

test("compared: answers differ by a part, a kind, a length, or bytes", async () => {
  const answers: unknown[] = [];
  const next = operation({ label: "next", run: () => answers.shift() });
  const ask = async (one: unknown, two: unknown) => {
    const scope = await compared({ keeps: { next: [] }, writes: {} });
    answers.push(one, two);
    await scope.run(next);
    await scope.run(next);
    return said.length;
  };
  const same = [
    [{ a: [1, { b: Number.NaN }] }, { a: [1, { b: Number.NaN }] }],
    [new Set([1]), new Set([1])],
    [new Uint8Array([1]), new Uint8Array([1])],
    [new Uint8Array([1]).buffer, new Uint8Array([1]).buffer],
  ] as const;
  const other = [
    [{ a: 1 }, { a: 2 }],
    [{ a: 1 }, { b: 1 }],
    [{ a: 1 }, { a: 1, b: 1 }],
    [[1], { 0: 1 }],
    [{ a: null }, { a: {} }],
    [{}, new Date(1)],
    [new Map([[1, 1]]), new Map([[1, 2]])],
    [new Uint8Array([1]).buffer, new Uint8Array([2]).buffer],
    ["1", 1],
  ] as const;

  for (const [one, two] of same) expect(await ask(one, two)).toBe(0);
  for (const [one, two] of other) expect(await ask(one, two)).toBe(1);
});
