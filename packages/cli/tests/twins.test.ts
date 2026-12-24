import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";

import { loadOf } from "@/model/load";
import { type Query, pgWorld } from "@/model/pg-world";
import { type Twins, twinReadsOf, twinsOf } from "@/model/twins";
import { type World, type Shot } from "@/model/world";

const db = new PGlite();
let heard: ((sql: string) => void) | undefined;

const query: Query = async (text) => {
  heard?.(text);
  return (await db.exec(text)).at(-1)?.rows ?? [];
};

let world: World;
let empty: Shot;

beforeAll(async () => {
  await query(`
CREATE TABLE people (id serial PRIMARY KEY, name text NOT NULL UNIQUE);
CREATE TABLE notes (id serial PRIMARY KEY, owner int NOT NULL REFERENCES people (id), title text NOT NULL,
  done boolean NOT NULL DEFAULT false, seen_at timestamptz);
CREATE TABLE limits (id serial PRIMARY KEY, most int NOT NULL);
INSERT INTO limits (most) VALUES (2);`);
  world = await pgWorld(query);
  empty = await world.read();
}, 60_000);

beforeEach(async () => world.put(empty, await world.read()));
afterAll(() => db.close());

const act = { op: "note.act", input: {}, by: "ann" };
const noise = (): Twins.Noise => ({ columns: new Set(), fields: new Set() });

/** A place with some people and notes, made by plain rows. */
async function place(rows: string) {
  await world.put(empty, await world.read());
  await query(rows);
  return world.read();
}

const annAndNotes = `INSERT INTO people (name) VALUES ('ann');
INSERT INTO notes (owner, title) VALUES (1, 'milk'), (1, 'bread')`;

const bobAndNotes = `INSERT INTO people (name) VALUES ('bob');
INSERT INTO notes (owner, title) VALUES (1, 'tea')`;

/** What the law says of one call, made from ann's notes with bob's beside them. */
async function lawOf(run: () => Promise<unknown>, shared = ["limits"]) {
  const other = await place(bobAndNotes);
  const from = await place(annAndNotes);
  const said = await run();
  const to = await world.read();
  const law = twinsOf({ world, send: run, shared });

  return (await law({ from, act, said, to }, other, to, noise())).found.map(({ rule }) => rule);
}

test("a write that names its rows is the same beside other people's rows", async () => {
  expect(
    await lawOf(() => query(`UPDATE notes SET done = true WHERE id = 1 RETURNING title`)),
  ).toEqual([]);
  expect(
    await lawOf(() =>
      query(`INSERT INTO notes (owner, title, seen_at) VALUES (1, 'jam', now()) RETURNING id`),
    ),
  ).toEqual([]);
});

test("a write with its where lost changes a row of others", async () => {
  expect(await lawOf(() => query(`UPDATE notes SET done = true`))).toEqual([
    "twin: note.act changes a row of others",
  ]);
  expect(await lawOf(() => query(`DELETE FROM notes`))).toEqual([
    "twin: note.act changes a row of others",
  ]);
});

test("an answer or a row made from everyone's rows is told", async () => {
  expect(await lawOf(() => query(`SELECT count(*)::int AS n FROM notes`))).toEqual([
    "twin: note.act answers another thing",
  ]);
  const copies = async () => {
    await query(
      `INSERT INTO notes (owner, title) SELECT 1, title FROM notes ORDER BY id DESC LIMIT 1`,
    );
    return "done";
  };
  expect(await lawOf(copies)).toEqual(["twin: note.act leaves other rows"]);
});

test("a table that rules everyone gets no twin when the app says so", async () => {
  const most = () => query(`SELECT sum(most)::int AS most FROM limits`);

  expect(await lawOf(most)).toEqual([]);
  expect(await lawOf(most, [])).toEqual(["twin: note.act answers another thing"]);
});

test("a random value is noise, and noise in one column does not hide a fault in the next", async () => {
  const random = (where: string) => () =>
    query(`UPDATE notes SET title = 'n' || random() ${where}; SELECT 1 AS ok`);

  expect(await lawOf(random("WHERE id = 1"))).toEqual([]);
  expect(await lawOf(random(""))).toEqual(["twin: note.act changes a row of others"]);
});

test("a read shows my lines the same, and none of others when it is my own", async () => {
  const other = await place(bobAndNotes);
  const from = await place(annAndNotes);
  const reads = [
    { name: "all", read: () => query(`SELECT id, title FROM notes ORDER BY id`) },
    {
      name: "mine",
      own: true,
      read: () => query(`SELECT id, title FROM notes WHERE owner = 1 ORDER BY id`),
    },
    { name: "leaky", own: true, read: () => query(`SELECT id, title FROM notes ORDER BY id`) },
    { name: "unordered", read: () => query(`SELECT id, title FROM notes`) },
    { name: "first", read: () => query(`SELECT id, title FROM notes ORDER BY id DESC LIMIT 2`) },
  ];
  const { found } = await twinReadsOf({ world, shared: ["limits"] }, reads)(from, other, from);

  expect(found.map(({ rule }) => rule)).toEqual([
    "twin: leaky shows a line of others",
    "twin: unordered shows my lines another way",
    "twin: first shows my lines another way",
  ]);
});

test("a query in a loop is told, with how often it ran and that it grows", async () => {
  const other = await place(bobAndNotes);
  const from = await place(annAndNotes);
  const load = loadOf({ world, shared: ["limits"], hear: (told) => void (heard = told) });
  const loop = async () => {
    for (const { owner } of await query(`SELECT owner FROM notes`)) {
      await query(`SELECT name FROM people WHERE id = $1`.replace("$1", String(owner)));
    }
  };
  const once = () => query(`SELECT n.title, p.name FROM notes n JOIN people p ON p.id = n.owner`);
  const now = await load.read({ name: "loop", read: loop }, from, other, from);
  await load.read({ name: "once", read: once }, from, other, now);
  const [looped, joined] = load.lines();

  expect(looped).toMatchObject({
    name: "loop",
    statements: [3, 3],
    grows: { alone: 3, beside: 4 },
  });
  expect(joined).toEqual({ name: "once", statements: [1, 1], again: [] });
});

test("a call is marked by the rows it writes over, and by what they held", async () => {
  const from = await place(annAndNotes);
  await query(`UPDATE notes SET title = 'oat milk' WHERE id = 1; DELETE FROM notes WHERE id = 2;
INSERT INTO people (name) VALUES ('cat')`);

  expect(world.marksOf(from, await world.read())).toEqual(
    new Set(["notes#1", "milk", "notes#2", "bread"]),
  );
  expect(world.marksOf(from, from)).toEqual(new Set());
});
