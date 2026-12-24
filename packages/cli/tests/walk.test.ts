import { DatabaseSync } from "node:sqlite";

import { PGlite } from "@electric-sql/pglite";
import { createScope, operation, rpc } from "@tinkered/core";
import * as fc from "fast-check";
import { afterAll, beforeEach, expect, test, vi } from "vitest";
import { z } from "zod";
import * as mini from "zod/mini";

import { isError } from "@/errors";
import { type PgWorld, type Walk, pgWorld, sqliteWorld, walk } from "@/walk/index";

vi.setConfig({ testTimeout: 60_000 });

const db = new PGlite();

const query: PgWorld.Query = async (text) =>
  (await db.exec(text)).at(-1)?.rows.map((row) => Object(row)) ?? [];

const scope = createScope();

afterAll(async () => {
  await scope.close();
  await db.close();
});

const start = `
DROP SCHEMA public CASCADE; CREATE SCHEMA public;
CREATE TABLE lists (id serial PRIMARY KEY, name text NOT NULL, state text NOT NULL DEFAULT 'open',
  made_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE items (id serial PRIMARY KEY, list_id int NOT NULL REFERENCES lists (id),
  done boolean NOT NULL DEFAULT false);`;

beforeEach(() => query(start));

const one = z.object({ id: z.int().positive() });

/** An operation that runs one statement, and says if it did something. */
const does = (label: string, sql: (id: number) => string) =>
  operation({
    label,
    input: one,
    run: async (_deps, { input: { id } }) => {
      const rows = await query(`${sql(id)} RETURNING id`);
      return { kind: rows.length ? "done" : "failed" };
    },
  });

/** A small app: a list closes when all its items are done, and a closed list takes no item. */
const sound = {
  create: operation({
    label: "create",
    input: z.object({ name: z.string().max(9) }),
    run: async (_deps, { input: { name } }) => {
      await query(`INSERT INTO lists (name) VALUES ('${name.replaceAll("'", "''")}')`);
      return { kind: "done" };
    },
  }),
  close: does(
    "close",
    (id) => `UPDATE lists SET state = 'closed' WHERE id = ${id} AND state = 'open'
AND NOT EXISTS (SELECT 1 FROM items WHERE list_id = lists.id AND NOT done)`,
  ),
  reopen: does(
    "reopen",
    (id) => `UPDATE lists SET state = 'open' WHERE id = ${id} AND state = 'closed'`,
  ),
  add: does(
    "add",
    (id) => `INSERT INTO items (list_id) SELECT id FROM lists WHERE id = ${id} AND state = 'open'`,
  ),
  finish: does("finish", (id) => `UPDATE items SET done = true WHERE id = ${id}`),
};

/** Walks the app with some operations changed; `rules` are the names of the broken ones. */
async function walkApp(changes: object = {}, options: Partial<Walk.Options> = {}) {
  const found = await walk({
    world: await pgWorld(query),
    people: { ann: scope },
    operations: [{ ...sound, ...changes }],
    values: { id: fc.integer({ min: 1, max: 3 }) },
    parts: ({ lists, items }) => [
      ...lists.map(({ state }) => `list ${String(state)}`),
      ...items.map(({ done }) => `item ${String(done)}`),
    ],
    states: 30,
    beside: 100,
    ...options,
  });
  return { ...found, rules: found.broken.map((each) => each.split("\n")[0]) };
}

const always: Walk.Always = {
  "a closed list has no item to do": ({ lists, items }) => {
    const closed = lists.filter(({ state }) => state === "closed").map(({ id }) => id);
    return items.some(({ done, list_id }) => !done && closed.includes(list_id))
      ? "it has"
      : undefined;
  },
};

test("a sound app breaks no rule, fills every table, and gets its first rows back", async () => {
  await query(`INSERT INTO lists (name) VALUES ('first')`);
  const found = await walkApp({}, { always });

  expect(found).toMatchObject({ broken: [], never: [], empty: [] });
  expect(found.states).toBeGreaterThan(10);
  expect(await query(`SELECT name, state FROM lists`)).toEqual([{ name: "first", state: "open" }]);
});

test("a rule of the app that breaks comes with the shortest way to it", async () => {
  const close = does("close", (id) => `UPDATE lists SET state = 'closed' WHERE id = ${id}`);
  const { broken } = await walkApp({ close }, { always });

  expect(broken).toEqual([
    expect.stringMatching(
      /^always: a closed list has no item to do\n {2}it has\n {2}ann: create .*\n {2}ann: add \{"id":1\}\n {2}ann: close \{"id":1\}$/,
    ),
  ]);
});

test("a rule that cannot read the rows is broken too", async () => {
  const { rules, broken } = await walkApp(
    {},
    {
      states: 1,
      always: {
        "each item has a list": ({ lists }) => {
          if (lists.length) throw new RangeError("no items");
          return undefined;
        },
      },
    },
  );

  expect(rules).toEqual(["always: each item has a list"]);
  expect(broken[0]).toContain("the rows do not hold together: RangeError: no items");
});

test("a model that knows another answer is told apart by its call", async () => {
  const { rules } = await walkApp(
    {},
    {
      judge: ({ act, said, before }) => {
        const open = before.lists.some((list) => list.state === "open");
        const kind = open ? "done" : "failed";
        return act.op === "close" && Object(said).kind !== kind ? `not ${kind}` : undefined;
      },
    },
  );

  expect(rules).toEqual(["model: close"]);
});

test("a refusal that wrote is told", async () => {
  const reopen = operation({
    label: "reopen",
    input: one,
    run: async (_deps, { input: { id } }) => {
      await query(`UPDATE lists SET name = 'x' WHERE id = ${id}`);
      return { kind: "failed" };
    },
  });
  const { rules } = await walkApp({ reopen });

  expect(rules).toEqual(["says no but writes: reopen"]);
});

test("a list where each line says no is a refusal too", async () => {
  const reopen = operation({
    label: "reopen",
    input: one,
    run: async (_deps, { input: { id } }) => {
      await query(`UPDATE lists SET name = 'x' WHERE id = ${id}`);
      return { results: [{ id, success: false }] };
    },
  });
  expect((await walkApp({ reopen })).rules).toEqual(["says no but writes: reopen"]);

  const some = operation({
    label: "reopen",
    input: one,
    run: async (_deps, { input: { id } }) => {
      await query(`UPDATE lists SET name = 'x' WHERE id = ${id}`);
      return {
        results: [
          { id, success: false },
          { id, success: true },
        ],
        left: [],
      };
    },
  });
  expect((await walkApp({ reopen: some })).rules).toEqual([]);
});

/** Notes that hang together by a thread, so each one leads to the others. */
const threads = `
CREATE TABLE threads (id int PRIMARY KEY);
CREATE TABLE notes (thread_id int NOT NULL REFERENCES threads (id), note_no int NOT NULL,
  seen boolean NOT NULL DEFAULT false, PRIMARY KEY (thread_id, note_no));
INSERT INTO threads VALUES (1);
INSERT INTO notes VALUES (1, 1), (1, 2);`;

/** Walks one operation on some tables of its own. */
const walkOne = async (tables: string, op: object, options: Partial<Walk.Options> = {}) => {
  await query(`DROP TABLE items, lists; ${tables}`);
  return walkApp({}, { operations: [{ op }], parts: () => [], ...options });
};

test("a call that names one row by its key and changes another is told", async () => {
  const see = (where: string) =>
    operation({
      label: "see",
      input: z.object({ threadId: z.literal(1), noteNo: z.literal(1) }),
      run: async (_deps, { input }) => {
        await query(`UPDATE notes SET seen = true WHERE thread_id = ${input.threadId} ${where}`);
        return { kind: "done" };
      },
    });

  const { broken } = await walkOne(threads, see("AND note_no = 2"));
  expect(broken[0]).toMatch(
    /^names one row and changes another: see\n {2}note_no of notes .*"note_no":2/,
  );
  await query(start);
  expect((await walkOne(threads, see("AND note_no = 1"))).broken).toEqual([]);
});

test("a row with no foreign key is a stranger until the app names the link", async () => {
  const tables = `
CREATE TABLE files (id int PRIMARY KEY);
CREATE TABLE pages (id int PRIMARY KEY, file_no int NOT NULL, read boolean NOT NULL);
INSERT INTO files VALUES (7);
INSERT INTO pages VALUES (3, 7, false)`;
  const read = operation({
    label: "read",
    input: z.object({ file: z.literal(7) }),
    run: async (_deps, { input: { file } }) => {
      await query(`UPDATE pages SET read = true WHERE file_no = ${file}`);
      return { kind: "done" };
    },
  });
  expect((await walkOne(tables, read, { beside: 0 })).rules).toEqual([
    "touches a row it does not name: read",
  ]);

  await query(start);
  await query(`DROP TABLE items, lists; ${tables}`);
  const links = [{ table: "pages", column: "file_no", to: "files", at: "id" }];
  const { rules } = await walkApp(
    {},
    { world: await pgWorld(query, { links }), operations: [{ read }], parts: () => [], beside: 0 },
  );
  expect(rules).toEqual([]);
});

test("a table that rules everyone has no rows of others, and a table to keep is not seen", async () => {
  const limit = operation({
    label: "limit",
    run: async () => {
      const [row] = await query(`SELECT sum(most)::int AS most FROM limits`);
      return { most: row.most };
    },
  });
  const tables = `CREATE TABLE limits (most int NOT NULL); INSERT INTO limits VALUES (2)`;
  const rulesWith = async (options: PgWorld.Options) => {
    await query(`${start} DROP TABLE items, lists; ${tables}`);
    const world = await pgWorld(query, options);
    const found = await walkApp({}, { world, operations: [{ limit }], parts: () => [] });
    return { rules: found.rules, tables: world.tables };
  };

  expect((await rulesWith({})).rules).toEqual(["answers another thing beside others: limit"]);
  expect(await rulesWith({ shared: ["limits"] })).toEqual({ rules: [], tables: ["limits"] });
  expect(await rulesWith({ keep: ["limits"] })).toEqual({ rules: [], tables: [] });
});

test("a name with no unique index is a name when the app says so", async () => {
  const tables = `
CREATE TABLE files (id serial PRIMARY KEY, hash text NOT NULL);
INSERT INTO files (hash) VALUES ('aa11')`;
  const find = operation({
    label: "find",
    input: z.object({ hash: z.literal("aa11") }),
    run: async (_deps, { input: { hash } }) => {
      const rows = await query(`SELECT id FROM files WHERE hash = '${hash}'`);
      return { found: rows.length };
    },
  });
  const rulesWith = async (options: PgWorld.Options) => {
    await query(`${start} DROP TABLE items, lists; ${tables}`);
    const world = await pgWorld(query, options);
    return (await walkApp({}, { world, operations: [{ find }], parts: () => [] })).rules;
  };

  expect(await rulesWith({})).toEqual(["answers another thing beside others: find"]);
  expect(await rulesWith({ names: { files: ["hash"] } })).toEqual([]);
});

test("a file and bytes show as what they are, not as an empty object", async () => {
  const keep = operation({
    label: "keep",
    input: z.object({ file: z.file(), bytes: z.instanceof(Uint8Array) }),
    run: () => {
      throw new Error("no room");
    },
  });
  const file = new File(["abc"], "a.txt");
  const { broken } = await walkApp(
    {},
    {
      operations: [{ keep }],
      values: { file: fc.constant(file), bytes: fc.constant(new Uint8Array(4)) },
      states: 1,
    },
  );

  expect(broken).toEqual([
    'threw: keep no room\n  no room\n  ann: keep {"file":"file a.txt, 3 bytes","bytes":"4 bytes"}',
  ]);
});

test("a way made shorter names its rows by the ids they then have", async () => {
  const finish = does("finish", (id) => `UPDATE items SET done = true WHERE id = ${id}`);
  const { broken } = await walkApp(
    { finish },
    {
      states: 60,
      always: {
        "no item is done": ({ items }) => (items.some(({ done }) => done) ? "one is" : undefined),
      },
    },
  );

  expect(
    broken[0]
      .split("\n")
      .slice(2)
      .map((each) => each.replace(/create .*/, "create")),
  ).toEqual(["  ann: create", '  ann: add {"id":1}', '  ann: finish {"id":1}']);
});

test("a write with no where touches rows that the call does not name", async () => {
  const finish = does("finish", () => `UPDATE items SET done = true`);
  const { rules } = await walkApp({ finish });

  expect(rules).toContain("touches a row it does not name: finish");
  expect(rules).toContain("changes a row of others: finish");
});

test("a raw error of the database is told, and a call that never works is named", async () => {
  const add = does("add", () => `INSERT INTO items (list_id) VALUES (NULL)`);
  const { broken, empty, never } = await walkApp({ add });

  expect(broken).toEqual([expect.stringMatching(/^threw: add null value in column "list_id"/)]);
  expect(empty).toEqual(["items"]);
  expect(never.map((each) => each.split(":")[0])).toEqual(["add", "finish"]);
});

test("an answer or a row made from everyone's rows shows beside others", async () => {
  const count = operation({
    label: "count",
    run: async () => {
      const rows = await query(`SELECT count(*)::int AS n FROM lists`);
      return { total: rows[0].n };
    },
  });
  const copy = operation({
    label: "copy",
    run: async () => {
      await query(`INSERT INTO lists (name) SELECT name FROM lists ORDER BY id DESC LIMIT 1`);
      return { kind: "done" };
    },
  });
  const { rules } = await walkApp({ count, copy });

  expect(rules).toEqual([
    "answers another thing beside others: count",
    "leaves other rows beside others: copy",
  ]);
  const { rules: allowed } = await walkApp({ count }, { everyone: ({ op }) => op === "count" });
  expect(allowed).toEqual([]);
});

test("a random value or a clock is no fault, and it hides none in the next column", async () => {
  const random = (where: string) => ({
    finish: does("finish", (id) => `UPDATE lists SET name = 'n' || random() ${where} ${id}`),
  });

  expect((await walkApp(random("WHERE id ="))).rules).toEqual([]);
  expect((await walkApp(random("WHERE 0 <"))).rules).toContain("changes a row of others: finish");
});

test("a call that names a person is also made by that person", async () => {
  await query(`CREATE TABLE people (name text PRIMARY KEY, owner boolean NOT NULL);
INSERT INTO people VALUES ('ann', true), ('bob', true)`);
  const demote = operation({
    label: "demote",
    input: z.object({ name: z.enum(["ann", "bob"]) }),
    run: async (_deps, { input: { name } }) => {
      await query(`UPDATE people SET owner = false WHERE name = '${name}'`);
      return { kind: "done" };
    },
  });
  const by: string[] = [];
  await walkApp(
    {},
    {
      people: { ann: scope, bob: scope },
      operations: [{ demote }],
      parts: () => [],
      states: 1,
      judge: ({ act }) => {
        by.push(`${act.by} ${String(Object(act.input).name)}`);
        return undefined;
      },
    },
  );

  expect(by).toContain("ann ann");
  expect(by).toContain("bob bob");
});

const wide = {
  id: z.int().positive().max(9),
  title: z.string().trim().min(1).max(20),
  kind: z.enum(["text", "list"]),
  tags: z.array(z.email()).max(3),
  due: z.string().nullable().optional(),
  more: z.record(z.string(), z.number()),
  part: z.union([z.literal("all"), z.object({ from: z.number().min(0) })]),
  pair: z.tuple([z.url(), z.uuid()]),
  code: z.string().regex(/^[A-Z]{3}$/),
  size: z.number().gt(1).lt(2),
  on: z.boolean().default(true),
  exact: z.string().length(4),
};

/** The inputs that a walk of one state sends to one operation of a real `rpc`. */
async function inputsOf(input: z.ZodType | mini.ZodMiniType, values: Walk.Fields = {}) {
  const got: unknown[] = [];
  const api = rpc({ "note.save": { input, output: z.null() } });
  const operations = [
    {
      contracts: api.contracts,
      "note.save": operation({
        label: "note.save",
        input,
        run: (_deps, { input: value }) => {
          got.push(value);
          return null;
        },
      }),
      other: sound.create,
    },
  ];
  const { broken, never } = await walkApp({}, { operations, values, states: 1, beside: 0 });
  return { got, broken, never };
}

test("each input is one that its own schema takes, in zod and in zod/mini", async () => {
  const { got, broken, never } = await inputsOf(z.object(wide));
  expect(broken).toEqual([]);
  expect(never).toEqual(["note.save: null"]);
  expect(got.length).toBeGreaterThanOrEqual(12);

  const small = mini.object({
    id: mini.int().check(mini.positive()),
    on: mini.optional(mini.boolean()),
    text: mini.string().check(mini.minLength(3)),
  });
  expect((await inputsOf(small)).broken).toEqual([]);
});

test("a given value stands at each field of its name, and the longest name wins", async () => {
  const input = z.object({ save: z.string(), at: z.object({ id: z.number() }), id: z.number() });
  const { got } = await inputsOf(input, {
    id: fc.constant(7),
    "at.id": fc.constant(8),
    save: fc.constant("red"),
  });

  expect(got[0]).toEqual({ save: "red", at: { id: 8 }, id: 7 });
});

test("a schema that says nothing of its values asks for some, by its name", async () => {
  const error = await inputsOf(z.object({ file: z.custom() })).catch((each: unknown) => each);

  expect(isError(error, "NoValues") && error.message).toBe(
    'NoValues: note.save.file: the walk makes no value for the kind "custom"; name some in `values`',
  );
});

test("an operation left out makes no call", async () => {
  const { broken, never } = await walkApp(
    { add: does("add", () => `INSERT INTO items (list_id) VALUES (NULL)`) },
    { leave: { add: "it is broken" } },
  );

  expect(broken).toEqual([]);
  expect(never.map((each) => each.split(":")[0])).toEqual(["finish"]);
});

test("two operations of one name are refused, for one would never be called", async () => {
  const other = { again: does("close", () => "SELECT 1") };
  const both = walkApp({}, { operations: [sound, other], states: 1 });

  await expect(both).rejects.toThrow('SameName: two operations have the name "close"');
  expect((await walkApp({}, { operations: [sound, sound], states: 1 })).broken).toEqual([]);
});

test("two calls at once need a world that holds the statements", async () => {
  const { atOnce } = await walkApp({}, { states: 1 });

  await expect(atOnce()).rejects.toThrow("NoGate: two calls at once need `pgWorld` with a `url`");
});

/** A mail box in SQLite: its keys are texts, and it holds bytes and a search index. */
async function walkBox(dropMails: string, options: Partial<Walk.Options> = {}) {
  const box = new DatabaseSync(":memory:");
  box.exec(`
CREATE TABLE accounts (id text PRIMARY KEY, email text NOT NULL);
CREATE TABLE mails (account text NOT NULL, folder text NOT NULL, pid text NOT NULL,
  seen_at integer, mime blob, PRIMARY KEY (account, folder, pid));
CREATE TABLE notes (id integer PRIMARY KEY AUTOINCREMENT, account text REFERENCES accounts (id), text text);
CREATE VIRTUAL TABLE search USING fts5(account UNINDEXED, body);
INSERT INTO accounts VALUES ('acct-a', 'ann@x.org');
INSERT INTO mails VALUES ('acct-a', 'INBOX', 'm1', 1700, x'00ff27'), ('acct-a', 'INBOX', 'm2', NULL, NULL);
INSERT INTO notes (account, text) VALUES ('acct-a', 'it''s "odd" \\ é');
INSERT INTO search VALUES ('acct-a', 'bread and milk');`);
  const tables = ["accounts", "mails", "notes", "search"];
  const all = () =>
    tables.map((table) => box.prepare(`SELECT * FROM ${table} ORDER BY 1, 2`).all());
  const before = all();

  const drop = operation({
    label: "drop",
    input: z.object({ account: z.string() }),
    run: (_deps, { input: { account } }) => {
      box.exec(`DELETE FROM notes WHERE account = '${account}';
DELETE FROM accounts WHERE id = '${account}'; ${dropMails.replace("?", `'${account}'`)}`);
      return { kind: "removed" };
    },
  });
  const { broken } = await walk({
    world: sqliteWorld(
      { rows: (sql) => box.prepare(sql).all(), exec: (sql) => box.exec(sql) },
      { alike: { mails: ["folder"] } },
    ),
    people: { ann: scope },
    operations: [{ drop }],
    values: { account: fc.constant("acct-a") },
    parts: (rows) => tables.map((table) => `${rows[table].length} ${table}`),
    ...options,
  });
  return { broken, same: JSON.stringify(all()) === JSON.stringify(before) };
}

test("a SQLite database is walked too, and goes back with its bytes and its search", async () => {
  expect(await walkBox(`DELETE FROM mails WHERE account = ?`)).toEqual({ broken: [], same: true });

  const { broken, same } = await walkBox(`DELETE FROM mails`);
  expect(broken).toEqual([
    expect.stringMatching(
      /^changes a row of others: drop\n.*"account":"twin\.acct-a","folder":"INBOX"/,
    ),
  ]);
  expect(same).toBe(true);
});
