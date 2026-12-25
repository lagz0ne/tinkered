import { DatabaseSync } from "node:sqlite";

import { PGlite } from "@electric-sql/pglite";
import { createScope, operation } from "@tinkered/core";
import * as fc from "fast-check";
import { afterAll, beforeEach, expect, test } from "vitest";
import { z } from "zod";

import { type PgWorld, type Walk, type World, pgWorld, sqliteWorld, walk } from "@/walk/index";

const lite = new PGlite();

const sent: string[] = [];

const query: PgWorld.Query = async (text) => {
  sent.push(text);
  return (await lite.exec(text)).at(-1)?.rows.map((row) => Object(row)) ?? [];
};

const scope = createScope();

afterAll(async () => {
  await scope.close();
  await lite.close();
});

beforeEach(async () => {
  await query(`DROP SCHEMA public CASCADE; CREATE SCHEMA public;`);
});

/** What the two databases must say alike of tables of the same form. */
const described = ({ tables, facts, keys, names, unique, links }: World.Handle) => ({
  tables,
  facts,
  keys,
  names,
  unique: [...unique],
  links,
});

const more: World.Options = {
  keep: ["trails"],
  links: [
    { table: "notes", column: "team", to: "teams", at: "id" },
    { table: "notes", column: "score", to: "trails", at: "id" },
    { table: "trails", column: "id", to: "teams", at: "id" },
  ],
  names: { notes: ["body"] },
};

const plain = { time: false, id: false };
const id = { time: false, id: true };

test("a SQLite database is told by its keys, names, links and clocks", () => {
  const db = new DatabaseSync(":memory:");
  db.exec(`
CREATE TABLE teams (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, "odd ""one" TEXT,
  made_at INTEGER, format INTEGER, nr INTEGER UNIQUE);
CREATE TABLE people (email TEXT PRIMARY KEY, team_id INTEGER REFERENCES teams (id),
  boss TEXT REFERENCES people, seen_at TEXT);
CREATE TABLE seats (room INTEGER, nr INTEGER, held_by TEXT, PRIMARY KEY (room, nr));
CREATE TABLE notes (id INTEGER PRIMARY KEY, body TEXT, score REAL, team INTEGER);
CREATE INDEX by_score ON notes (body);
CREATE TABLE trails (id INTEGER PRIMARY KEY);`);

  const world = sqliteWorld(
    { rows: (sql) => db.prepare(sql).all(), exec: (sql) => db.exec(sql) },
    more,
  );
  expect(described(world)).toEqual({
    tables: ["notes", "people", "seats", "teams"],
    facts: {
      notes: { id, body: plain, score: plain, team: { ...plain, refers: "teams" } },
      people: {
        email: plain,
        team_id: { ...plain, refers: "teams" },
        boss: plain,
        seen_at: plain,
      },
      seats: { room: plain, nr: plain, held_by: plain },
      teams: {
        id,
        name: plain,
        'odd "one': plain,
        made_at: { time: true, id: false },
        format: plain,
        nr: plain,
      },
    },
    keys: { notes: ["id"], people: ["email"], seats: ["room", "nr"], teams: ["id"] },
    names: { notes: ["body"], people: ["email"], seats: [], teams: ["name"] },
    unique: ["people", "seats", "teams"],
    links: [
      { table: "people", column: "boss", to: "people", at: "email" },
      { table: "people", column: "team_id", to: "teams", at: "id" },
      { table: "notes", column: "team", to: "teams", at: "id" },
    ],
  });
});

test("a Postgres database is told by its keys, names, links and clocks", async () => {
  await query(`
CREATE TABLE teams (id serial PRIMARY KEY, name text NOT NULL UNIQUE, "odd ""one" text,
  made_at timestamptz, format int, nr int UNIQUE);
CREATE TABLE people (email text PRIMARY KEY, team_id int REFERENCES teams (id),
  boss text REFERENCES people (email), seen_at text);
CREATE TABLE seats (room int, nr int, held_by text, PRIMARY KEY (room, nr));
CREATE TABLE notes (id text PRIMARY KEY, body text, score real, team int);
CREATE TABLE trails (id int PRIMARY KEY);`);

  expect(described(await pgWorld(query, more))).toEqual({
    tables: ["notes", "people", "seats", "teams"],
    facts: {
      notes: { id: plain, body: plain, score: plain, team: { ...plain, refers: "teams" } },
      people: {
        email: plain,
        team_id: { ...plain, refers: "teams" },
        boss: plain,
        seen_at: plain,
      },
      seats: { room: plain, nr: plain, held_by: plain },
      teams: {
        id,
        name: plain,
        'odd "one': plain,
        made_at: { time: true, id: false },
        format: plain,
        nr: plain,
      },
    },
    keys: { notes: ["id"], people: ["email"], seats: ["room", "nr"], teams: ["id"] },
    names: { notes: ["id", "body"], people: ["email"], seats: [], teams: ["name"] },
    unique: ["teams"],
    links: [
      { table: "people", column: "team_id", to: "teams", at: "id" },
      { table: "people", column: "boss", to: "people", at: "email" },
      { table: "notes", column: "team", to: "teams", at: "id" },
    ],
  });
});

test("SQLite rows go back as they were, and only the tables that differ are written", async () => {
  const db = new DatabaseSync(":memory:");
  const ran: string[] = [];
  db.exec(`
CREATE TABLE teams (id INTEGER PRIMARY KEY, name TEXT);
CREATE TABLE notes (id INTEGER PRIMARY KEY AUTOINCREMENT, body TEXT, bytes BLOB, score REAL,
  team INTEGER REFERENCES teams (id));
INSERT INTO teams VALUES (7, 'it''s');
INSERT INTO notes (body, bytes, score, team) VALUES ('a', x'00ff', 1.5, 7), (NULL, NULL, 2, 7);`);
  const world = sqliteWorld({
    rows: (sql) => db.prepare(sql).all(),
    exec: (sql) => {
      ran.push(sql);
      db.exec(sql);
    },
  });
  const all = () =>
    ["teams", "notes", "sqlite_sequence"].map((table) =>
      db.prepare(`SELECT * FROM ${table}`).all(),
    );

  const [first, was] = [await world.read(), all()];
  expect(first.sequences).toEqual({ notes: "2" });
  await world.put(first, await world.read());
  expect(ran).toEqual([]);

  db.exec(`DELETE FROM notes; INSERT INTO notes (body) VALUES ('new')`);
  await world.put(first, await world.read());
  expect(all()).toEqual(was);
  expect(ran).toEqual([
    `PRAGMA foreign_keys = OFF; BEGIN;`,
    [
      `DELETE FROM "notes";`,
      `INSERT INTO "notes" ("id","body","bytes","score","team") VALUES (1,'a',x'00FF',1.5,7);`,
      `INSERT INTO "notes" ("id","body","bytes","score","team") VALUES (2,NULL,NULL,2,7);`,
      `DELETE FROM sqlite_sequence;`,
      `INSERT INTO sqlite_sequence (name, seq) VALUES ('notes', 2); COMMIT;`,
    ].join(" "),
    `PRAGMA foreign_keys = ON;`,
  ]);

  /** Only the count has moved: it goes back too. */
  db.exec(`INSERT INTO notes (body) VALUES ('new'); DELETE FROM notes WHERE body = 'new'`);
  await world.put(first, await world.read());
  expect(all()).toEqual(was);

  const twice = { ...first, tables: { ...first.tables, teams: `[{"id":1},{"id":1}]` } };
  await expect(world.put(twice, first)).rejects.toThrow("UNIQUE");
  expect(all()).toEqual(was);
  expect(ran.slice(-2)).toEqual([`ROLLBACK;`, `PRAGMA foreign_keys = ON;`]);
});

test("a SQLite database that counts nothing has no counts to put back", async () => {
  const db = new DatabaseSync(":memory:");
  db.exec(
    `CREATE TABLE teams (id INTEGER PRIMARY KEY, name TEXT); INSERT INTO teams VALUES (1, 'a')`,
  );
  const world = sqliteWorld({
    rows: (sql) => db.prepare(sql).all(),
    exec: (sql) => db.exec(sql),
  });

  const first = await world.read();
  expect(first).toEqual({ tables: { teams: `[{"id":1,"name":"a"}]` }, sequences: {} });
  db.exec(`DELETE FROM teams`);
  await world.put(first, await world.read());
  expect(await world.read()).toEqual(first);
});

test("Postgres rows go back as they were, and only what differs is written", async () => {
  await query(`
CREATE TABLE teams (id serial PRIMARY KEY, name text);
CREATE TABLE notes (id serial PRIMARY KEY, body text, bytes bytea, tags text[],
  team int REFERENCES teams (id));
INSERT INTO teams (name) VALUES ('it''s');
INSERT INTO notes (body, bytes, tags, team) VALUES ('a', '\\x00ff', '{x,y}', 1);`);
  const world = await pgWorld(query);
  const all = () => Promise.all([query(`SELECT * FROM teams`), query(`SELECT * FROM notes`)]);

  const [first, was] = [await world.read(), await all()];
  expect(first.sequences).toEqual({ notes_id_seq: "1", teams_id_seq: "1" });
  const same = await world.read();
  sent.length = 0;
  await world.put(first, same);
  expect(sent).toEqual([]);

  await query(`DELETE FROM notes; INSERT INTO notes (body) VALUES ('new')`);
  const now = await world.read();
  sent.length = 0;
  await world.put(first, now);
  expect(sent).toEqual([
    [
      `BEGIN; SET LOCAL session_replication_role = replica; DELETE FROM "notes";`,
      `INSERT INTO "notes" ("id","body","bytes","tags","team") OVERRIDING SYSTEM VALUE`,
      `SELECT "id","body","bytes","tags","team" FROM`,
      `jsonb_populate_recordset(NULL::public."notes", '${first.tables.notes}');`,
      `SELECT setval('"notes_id_seq"', 1, true); COMMIT;`,
    ].join(" "),
  ]);
  expect(await all()).toEqual(was);
});

test("the function that reads Postgres is no part of the app, and it follows new tables", async () => {
  await query(`CREATE TABLE teams (id serial PRIMARY KEY)`);
  expect((await pgWorld(query)).tables).toEqual(["teams"]);

  await query(`CREATE TABLE notes (id int PRIMARY KEY); INSERT INTO notes VALUES (4)`);
  const world = await pgWorld(query);
  expect(world.tables).toEqual(["notes", "teams"]);
  expect(await world.read()).toEqual({
    tables: { notes: `[{"id": 4}]`, teams: "[]" },
    sequences: { teams_id_seq: null },
  });
});

test("a table named as a Postgres type, with a column Postgres works out, goes back", async () => {
  await query(`
CREATE TABLE box (id int PRIMARY KEY, n int, twice int GENERATED ALWAYS AS (n * 2) STORED);
INSERT INTO box VALUES (1, 2)`);
  const world = await pgWorld(query);
  const first = await world.read();
  await query(`UPDATE box SET n = 3`);
  await world.put(first, await world.read());

  expect(await query(`SELECT * FROM box`)).toEqual([{ id: 1, n: 2, twice: 4 }]);
});

const story = `
CREATE TABLE lists (id serial PRIMARY KEY, name text NOT NULL, made_at timestamptz DEFAULT now());
CREATE TABLE events (id serial PRIMARY KEY, list_id int REFERENCES lists (id), what text,
  other_id int, meta jsonb, nr int, code text);`;

/** Walks one operation that makes a list and an event, and may let `nr` out into either. */
async function walkStory(nr: { row: string; said: string }) {
  await query(`DROP SCHEMA public CASCADE; CREATE SCHEMA public; ${story}`);
  const make = operation({
    label: "make",
    input: z.object({ name: z.string() }),
    run: async (_deps, { input: { name } }) => {
      const [list] = await query(`INSERT INTO lists (name) VALUES ('${name}') RETURNING *`);
      const id = Number(list.id);
      const [{ all }] = await query(`SELECT ${nr.said} AS all`);
      const [event] = await query(`INSERT INTO events (list_id, what, other_id, meta, nr, code)
VALUES (${id}, 'made', ${id}, '{"id": ${id}, "who": null, "n": 5}', ${nr.row}, gen_random_uuid()::text)
RETURNING *`);
      return {
        kind: "done",
        id,
        madeAt: list.made_at,
        made: { at: list.made_at, made_at: String(list.made_at) },
        events: [{ id: event.id, listId: id, code: event.code, n: 5 }],
        none: null,
        gone: undefined,
        all,
      };
    },
  });

  const options: Partial<Walk.Options> = {
    values: { name: fc.constant("one") },
    parts: ({ lists }) => [`${Math.min(2, lists.length)} lists`],
    states: 3,
  };
  const { broken } = await walk({
    world: await pgWorld(query),
    people: { ann: scope },
    operations: [{ make }],
    parts: () => [],
    ...options,
  });
  return broken;
}

const everyone = "(SELECT count(*)::int FROM lists)";

test("ids, clocks and random texts are no difference beside others", async () => {
  expect(await walkStory({ row: "1", said: "1" })).toEqual([]);
});

test("an answer made from everyone's rows is told, with no id, clock or random text", async () => {
  const [found, ...others] = await walkStory({ row: "1", said: everyone });
  const answerWith = (all: number) =>
    `{"kind":"done","id":"#","madeAt":"time","made":{"at":"time","made_at":"time"},"events":[{"id":"#","listId":"#","code":"~","n":5}],"none":null,"all":${all}}`;

  expect(others).toEqual([]);
  expect(found.split("\n")).toEqual([
    "answers another thing beside others: make",
    `  ${answerWith(1)} alone, ${answerWith(2)} beside others`,
    '  ann: make {"name":"one"}',
  ]);
});

test("a row made from everyone's rows is told, with what the rows it names hold", async () => {
  const [found, ...others] = await walkStory({ row: everyone, said: "1" });
  const rowWith = (nr: number) =>
    `{nr:${nr} code:any meta:{"n":5,"id":"#","who":null} what:"made" list_id:{name:"one" made_at:any} other_id:#}`;

  expect(others).toEqual([]);
  expect(found.split("\n")).toEqual([
    "leaves other rows beside others: make",
    `  events: ${rowWith(1)} alone, ${rowWith(2)} beside others`,
    '  ann: make {"name":"one"}',
  ]);
});
