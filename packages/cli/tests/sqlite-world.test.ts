import { DatabaseSync } from "node:sqlite";

import { expect, test } from "vitest";

import { sqliteWorld } from "@/model/sqlite-world";
import { twinsOf } from "@/model/twins";

function boxes() {
  const db = new DatabaseSync(":memory:");
  db.exec(`
CREATE TABLE accounts (id text PRIMARY KEY, email text NOT NULL);
CREATE TABLE mails (account text NOT NULL, folder text NOT NULL, pid text NOT NULL, unread integer NOT NULL,
  seen_at integer, mime blob, score real, PRIMARY KEY (account, folder, pid));
CREATE TABLE notes (id integer PRIMARY KEY AUTOINCREMENT, account text REFERENCES accounts (id), text text);
CREATE VIRTUAL TABLE search USING fts5(account UNINDEXED, body);`);
  const world = sqliteWorld({ rows: (sql) => db.prepare(sql).all(), exec: (sql) => db.exec(sql) });
  return { db, world };
}

const ann = `
INSERT INTO accounts VALUES ('a', 'ann@x.org');
INSERT INTO mails VALUES ('a', 'INBOX', 'm1', 1, 1700, x'00ff27', 0.5), ('a', 'INBOX', 'm2', 0, NULL, NULL, NULL);
INSERT INTO notes (account, text) VALUES ('a', 'it''s "odd" \\ é');
INSERT INTO search VALUES ('a', 'bread and milk');`;

test("a database goes back to what it was: bytes, texts, counts and the search index", async () => {
  const { db, world } = boxes();
  const empty = await world.read();
  db.exec(ann);
  const full = await world.read();
  const rowsOf = () => [
    db.prepare(`SELECT * FROM mails ORDER BY pid`).all(),
    db.prepare(`SELECT * FROM notes`).all(),
    db.prepare(`SELECT account FROM search WHERE search MATCH 'milk'`).all(),
  ];
  const was = rowsOf();

  await world.put(empty, full);
  expect(rowsOf()).toEqual([[], [], []]);
  expect(await world.read()).toEqual(empty);

  await world.put(full, empty);
  expect(rowsOf()).toEqual(was);
  expect(await world.read()).toEqual(full);

  db.exec(`INSERT INTO notes (text) VALUES ('next')`);
  expect(db.prepare(`SELECT max(id) AS id FROM notes`).get()).toEqual({ id: 2 });
});

test("one account goes, and the law of the twin sees when the others go with it", async () => {
  const { db, world } = boxes();
  db.exec(ann);
  const from = await world.read();
  const act = { op: "account.drop", input: { id: "a" }, by: "ann" };
  const lawOf = async (mails: string) => {
    const send = async () => {
      db.exec(
        `DELETE FROM notes WHERE account = 'a'; DELETE FROM accounts WHERE id = 'a'; ${mails}`,
      );
      return { kind: "removed" };
    };

    await world.put(from, await world.read());
    const said = await send();
    const to = await world.read();

    const law = twinsOf({ world, send, alike: { mails: ["folder"] } });
    const noise = { columns: new Set<string>(), fields: new Set<string>() };
    return (await law({ from, act, said, to }, from, to, noise)).found.map(({ what }) => what);
  };

  expect(await lawOf(`DELETE FROM mails WHERE account = 'a'`)).toEqual([]);

  const [lost] = await lawOf(`DELETE FROM mails`);
  expect(lost).toContain(`"account":"twin.a","folder":"INBOX","pid":"twin.m1"`);
});

test("a state that cannot be put back says so, and leaves the database as it was", async () => {
  const { db, world } = boxes();
  db.exec(ann);
  const from = await world.read();
  const broken = {
    ...from,
    tables: { ...from.tables, accounts: `[{"id":"a","email":null}]`, notes: "[]" },
  };

  await expect(world.put(broken, from)).rejects.toThrow("NOT NULL");
  expect(await world.read()).toEqual(from);
  await world.put(from, from);
  db.exec(`BEGIN; COMMIT;`);
});

test("a call that names one mail, and changes another, is told", async () => {
  const { db, world } = boxes();
  db.exec(ann);
  const from = await world.read();
  const after = async (sql: string) => {
    db.exec(sql);
    const to = await world.read();
    await world.put(from, to);
    return to;
  };
  const input = { account: "a", pid: "m1", rows: [{ pid: "m2" }] };

  const right = await after(`UPDATE mails SET unread = 0 WHERE pid = 'm1'`);
  expect(world.mistaken(from, right, input)).toEqual([]);

  const lost = await after(`UPDATE mails SET unread = 7`);
  expect(world.mistaken(from, lost, input)).toEqual([expect.stringContaining(`"pid":"m2"`)]);
  expect(world.mistaken(from, lost, { account: "a", pid: ["m1", "m2"] })).toEqual([]);
  expect(world.mistaken(from, lost, { account: "a" })).toEqual([]);

  const more = await after(
    `INSERT INTO mails (account, folder, pid, unread) VALUES ('b', 'x', 'm9', 1)`,
  );
  expect(world.mistaken(from, more, input)).toEqual([]);
});

test("a link with no foreign key is said by the app: then its rows are no strangers", async () => {
  const db = new DatabaseSync(":memory:");
  db.exec(`
CREATE TABLE prs (id integer PRIMARY KEY, name text);
CREATE TABLE bills (id integer PRIMARY KEY, pr_id integer, state text);
INSERT INTO prs VALUES (1, 'one'), (3, 'three');
INSERT INTO bills VALUES (5, 1, 'open'), (6, 3, 'open');`);
  const store = {
    rows: (sql: string) => db.prepare(sql).all(),
    exec: (sql: string) => db.exec(sql),
  };
  const link = { table: "bills", column: "pr_id", to: "prs", at: "id" };
  const [blind, told] = [sqliteWorld(store), sqliteWorld(store, { links: [link] })];
  const from = await told.read();
  db.exec(`UPDATE bills SET state = 'paid' WHERE pr_id = 1`);
  const to = await told.read();

  expect(blind.strangers(from, to, [{ id: 1 }])).toHaveLength(1);
  expect(told.strangers(from, to, [{ id: 1 }])).toEqual([]);
  expect(told.strangers(from, to, [{ id: 3 }])).toHaveLength(1);
});
