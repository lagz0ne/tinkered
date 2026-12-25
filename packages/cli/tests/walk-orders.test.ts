import { createScope, operation, tag } from "@tinkered/core";
import * as fc from "fast-check";
import { Client } from "pg";
import { expect } from "vitest";
import { z } from "zod";

import { pgWorld } from "@/walk/index";

import { onServer, useServer } from "./walk-server";

const { atOnce, note, onRow, pairs, query, send, url } = useServer(
  "orders",
  `
CREATE TABLE stock (id int PRIMARY KEY, left_over int NOT NULL);
CREATE TABLE people (name text PRIMARY KEY, active boolean NOT NULL);
CREATE TABLE posts (id serial PRIMARY KEY, body text NOT NULL);
CREATE TABLE seats (id serial PRIMARY KEY, seat text NOT NULL UNIQUE);
CREATE TABLE log (id serial PRIMARY KEY, seen text NOT NULL);
INSERT INTO stock VALUES (1, 2), (2, 5);
INSERT INTO people VALUES ('ann', true), ('bob', true);
INSERT INTO posts (body) VALUES ('first');`,
  {
    values: { id: fc.constantFrom(1, 2), who: fc.constantFrom("ann", "bob") },
    parts: () => ["one"],
  },
);

/** An input that is never made twice, so that a state has many places for one pair. */
const odd = z.object({ any: z.uuid() });

const add = "UPDATE stock SET left_over = left_over + 1 WHERE id = $1";

/** The places in the order tried: each run is two calls, and a place has many runs. */
const places = (nameOf: (one: string, two: string) => string) =>
  pairs()
    .map(([one, two]) => nameOf(one, two))
    .filter((each, at, all) => each !== all[at - 1]);

onServer("a place where two calls meet goes first, then one where they do not", async () => {
  const sell = onRow("sell", async (db, id) => {
    note(String(id));
    await db.query(add, [id]);
    return { kind: "sold" };
  });

  expect(await atOnce({ sell }, { places: 2 })).toEqual([]);
  const tried = places((one, two) => (one === two ? "same row" : "other rows"));
  expect(tried).toEqual(["same row", "other rows"]);
});

onServer("a call that takes a person's rights goes first with a call by that person", async () => {
  const who = tag<string>({ label: "who" });
  const ban = operation({
    label: "ban",
    input: z.object({ who: z.string() }),
    run: async (_deps, { input }) => {
      note(`ban ${input.who}`);
      await send("UPDATE people SET active = NOT active WHERE name = $1", [input.who]);
      return { kind: "done" };
    },
  });
  const post = operation({
    label: "post",
    depends: { who },
    run: async ({ who }) => {
      note(`post ${who}`);
      await send("INSERT INTO posts (body) SELECT 'x' FROM people WHERE name = $1", [who]);
      return { kind: "done" };
    },
  });
  const people = {
    ann: createScope({ tags: [who("ann")] }),
    bob: createScope({ tags: [who("bob")] }),
  };

  const how = { places: 2, only: (pair: string) => pair === "ban | post" };
  expect(await atOnce({ ban, post }, how, { people })).toEqual([]);
  const nameOf = (call: string) => call.split(" ")[1];
  const tried = places((one, two) => (nameOf(one) === nameOf(two) ? "that person" : "another"));
  expect(tried).toEqual(["that person", "another"]);
  await Promise.all([people.ann.close(), people.bob.close()]);
});

onServer("a cut is made only where the other call can tell", async () => {
  const quiet = onRow("quiet", async (db, id) => {
    note("quiet");
    await db.query("SELECT * FROM posts");
    await db.query("SELECT * FROM posts");

    await db.query(add, [id]);
    await db.query("SELECT * FROM posts");
    return { kind: "done" };
  });

  /** Both orders two times, then a cut after the write and one after the commit, from each side. */
  expect(await atOnce({ quiet })).toEqual([]);
  expect(pairs()).toHaveLength(4 + 2 * 2);
});

onServer("a lock is a place to cut, though it names no table", async () => {
  const turn = onRow("turn", async (db, id) => {
    note("turn");
    await db.query("SELECT pg_advisory_xact_lock(1)");
    await db.query(add, [id]);
    return { kind: "done" };
  });

  expect(await atOnce({ turn })).toEqual([]);
  expect(pairs()).toHaveLength(4 + 2 * 3);
});

onServer(
  "two calls that touch no table in common are not cut, and count for no place",
  async () => {
    const sell = onRow("sell", async (db, id) => {
      note("sell");
      await db.query(add, [id]);
      return { kind: "done" };
    });
    const say = operation({
      label: "say",
      input: odd,
      run: async () => {
        note("say");
        await send("INSERT INTO posts (body) VALUES ('x')");
        return { kind: "done" };
      },
    });

    expect(await atOnce({ sell, say }, { only: (pair) => pair === "say | sell" })).toEqual([]);
    expect(pairs()).toHaveLength(4 * 2);
  },
);

onServer("two new rows meet only where a key of the table must be unique", async () => {
  const say = operation({
    label: "say",
    input: odd,
    run: async () => {
      note("say");
      await send("INSERT INTO posts (body) VALUES ('x')");
      return { kind: "done" };
    },
  });
  const sit = operation({
    label: "sit",
    run: async () => {
      const { rows } = await send("SELECT 1 FROM seats");
      if (rows.length) return { kind: "failed", reason: "TAKEN" };
      await send("INSERT INTO seats (seat) VALUES ('a1')");
      return { kind: "done" };
    },
  });
  const put = operation({
    label: "put",
    run: async () => {
      await send("INSERT INTO seats (seat) VALUES (gen_random_uuid()::text)");
      note("put");
      return { kind: "done" };
    },
  });

  expect(await atOnce({ say })).toEqual([]);
  expect(pairs()).toHaveLength(4 * 2);
  expect(await atOnce({ put })).toEqual([]);
  expect(pairs()).toHaveLength(4 + 2 * 1);
  expect(await atOnce({ sit })).toEqual([expect.stringMatching(/^threw: sit, in sit \| sit/)]);
});

onServer("a value made by chance or by the clock is no fault of the order", async () => {
  const mark = onRow("mark", async (db, id) => {
    await db.query(add, [id]);
    await db.query("INSERT INTO log (seen) VALUES (gen_random_uuid()::text)");
    const { rows } = await db.query("SELECT gen_random_uuid()::text AS code");
    return { kind: "done", code: rows[0].code };
  });

  expect(await atOnce({ mark })).toEqual([]);
});

onServer("a finding says the calls, the cut, the way there, and what differs", async () => {
  const lose = onRow("lose", async (db, id) => {
    const { rows } = await db.query("SELECT left_over FROM stock WHERE id = $1", [id]);
    const left = Number(rows[0].left_over) + 1;
    await db.query("UPDATE stock SET left_over = $2 WHERE id = $1", [id, left]);
    return { kind: "done", left };
  });

  const [found] = await atOnce({ lose }, {}, { values: { id: fc.constant(1) } });
  expect(found.split("\n")).toEqual([
    "mixed: lose, in lose | lose",
    '  ann: lose {"id":1}',
    '  ann: lose {"id":1}, after 1 statements of the first',
    "  from: the start",
    '  answer 2: {"kind":"done","left":3}, not {"kind":"done","left":4}',
    "  stock: {left_over:3}, not {left_over:4}",
  ]);
});

onServer("two calls that ask for the same new thing go first", async () => {
  const sit = operation({
    label: "sit",
    input: z.object({ seat: z.string(), row: z.string() }),
    run: async (_deps, { input: { seat, row } }) => {
      note(seat);
      const { rows } = await send("SELECT 1 FROM seats WHERE seat = $1", [seat]);
      if (rows.length) return { kind: "failed", reason: "TAKEN" };
      await send("INSERT INTO seats (seat) VALUES ($1)", [seat]);
      return { kind: "done", row };
    },
  });
  const values = {
    seat: fc.constantFrom("a1", "b2", "c3", "d4", "e5", "f6"),
    row: fc.constantFrom("a1", "b2", "c3", "d4", "e5", "f6"),
  };

  const [found] = await atOnce({ sit }, {}, { values });
  expect(new Set(pairs().map(([one, two]) => one === two))).toEqual(new Set([true]));
  expect(found).toMatch(/^threw: sit, in sit \| sit\n/);
  expect(found).toContain("duplicate key");
});

onServer("a call that names what the other one takes away goes first", async () => {
  const drop = onRow("drop", async (db, id) => {
    const name = ["ann", "bob"][id - 1];
    note(name);
    await db.query("DELETE FROM people WHERE name = $1", [name]);
    return { kind: "done", name };
  });
  const greet = operation({
    label: "greet",
    input: z.object({ who: z.string() }),
    run: async (_deps, { input: { who } }) => {
      note(who);
      await send("INSERT INTO log (seen) SELECT name FROM people WHERE name = $1", [who]);
      return { kind: "done" };
    },
  });

  const how = { places: 2, only: (pair: string) => pair === "drop | greet" };
  expect(await atOnce({ drop, greet }, how)).toEqual([]);
  expect(places((one, two) => (one === two ? "that one" : "another"))).toEqual([
    "that one",
    "another",
  ]);
});

onServer("a slow statement is waited for: it is no call that waits", async () => {
  const slow = onRow("slow", async (db, id) => {
    await db.query("SELECT pg_sleep(0.07)");
    const { rows } = await db.query("SELECT left_over FROM stock WHERE id = $1", [id]);
    const left = Number(rows[0].left_over) + 1;
    await db.query("UPDATE stock SET left_over = $2 WHERE id = $1", [id, left]);
    return { kind: "done" };
  });

  const [found] = await atOnce({ slow }, {}, { values: { id: fc.constant(1) } });
  expect(found).toContain("after 2 statements of the first");
});

onServer("rows read page by page go through the gate", async () => {
  const page = onRow("page", async (db, id) => {
    const paged = { text: "SELECT id FROM stock ORDER BY id", values: [], rows: 1 };
    const { rows } = await db.query(paged);
    await db.query(add, [id]);
    return { kind: "done", rows };
  });

  expect(await atOnce({ page })).toEqual([]);
});

onServer("a history that differs hides no other difference", async () => {
  const lose = onRow("lose", async (db, id) => {
    const { rows } = await db.query("SELECT left_over FROM stock WHERE id = $1", [id]);
    const left = Number(rows[0].left_over) + 1;
    await db.query("UPDATE stock SET left_over = $2 WHERE id = $1", [id, left]);
    await db.query("INSERT INTO log (seen) VALUES ($1)", [`now ${left}`]);
    return { kind: "done" };
  });

  const [found] = await atOnce({ lose }, { logs: ["log"] }, { values: { id: fc.constant(1) } });
  expect(found.split("\n").slice(-2)).toEqual([
    '  log: 2 rows, not {seen:"now 4"}',
    "  stock: {left_over:3}, not {left_over:4}",
  ]);
});

onServer("the call in most bad pairs is named first, each pair once", async () => {
  const lose = (label: string, table: string) =>
    onRow(label, async (db, id) => {
      const { rows } = await db.query(`SELECT count(*)::int AS n FROM ${table}`);
      await db.query("UPDATE stock SET left_over = left_over + $2 WHERE id = $1", [id, rows[0].n]);
      await db.query(`INSERT INTO ${table} DEFAULT VALUES`);
      return { kind: "done" };
    });
  await query(
    "ALTER TABLE posts ALTER body SET DEFAULT 'x'; ALTER TABLE log ALTER seen SET DEFAULT 'x'",
  );
  const operations = {
    a: lose("a", "log"),
    b: lose("b", "posts"),
    c: lose("c", "posts"),
  };

  const found = await atOnce(operations);
  expect(found.map((each) => each.split("\n")[0])).toEqual([
    "mixed: b, in b | b, b | c",
    "mixed: a, in a | a",
    "mixed: c, in c | c",
  ]);
});

onServer("a fault that needs calls before it tells them, in their order", async () => {
  const open = onRow("open", async (db, id) => {
    await db.query("UPDATE stock SET left_over = 0 WHERE id = $1 AND left_over = 2", [id]);
    return { kind: "done" };
  });
  const fill = onRow("fill", async (db, id) => {
    const { rows } = await db.query("SELECT left_over FROM stock WHERE id = $1", [id]);
    if (rows[0].left_over !== 0) return { kind: "failed", reason: "NOT_EMPTY" };
    await db.query("UPDATE stock SET left_over = 9 WHERE id = $1", [id]);
    await db.query("INSERT INTO log (seen) VALUES ('filled')");
    return { kind: "done" };
  });

  const [found] = await atOnce(
    { open, fill },
    { only: (pair) => pair === "fill | fill" },
    {
      states: 3,
      values: { id: fc.constant(1) },
      parts: ({ stock }) => stock.map((row) => String(row.left_over)),
    },
  );
  expect(found.split("\n").slice(0, 4)).toEqual([
    "mixed: fill, in fill | fill",
    '  ann: fill {"id":1}',
    '  ann: fill {"id":1}, after 1 statements of the first',
    '  from: ann: open {"id":1}',
  ]);
});

onServer("a call that says no and still writes is a fault", async () => {
  const claim = onRow("claim", async (db, id) => {
    const { rows } = await db.query("SELECT 1 FROM stock WHERE id = $1 FOR UPDATE SKIP LOCKED", [
      id,
    ]);
    if (rows.length) {
      await db.query(add, [id]);
      return { kind: "done" };
    }
    await db.query("INSERT INTO log (seen) VALUES ('busy')");
    return { kind: "failed", reason: "BUSY" };
  });

  const [found] = await atOnce({ claim });
  expect(found).toMatch(/^mixed: claim/);
  expect(found).toContain('log: {seen:"busy"}, not 0 rows');
});

onServer("two calls that wait for each other inside the app are stuck, which is told", async () => {
  let inside = 0;
  const waiting: (() => void)[] = [];
  const meet = operation({
    label: "meet",
    input: z.object({ id: z.int() }),
    run: async (_deps, { input: { id } }) => {
      inside++;
      await send("SELECT 1 FROM stock");
      await send(add, [id]);

      if (inside > 1) await new Promise<void>((go) => waiting.push(go));
      inside--;
      return { kind: "done" };
    },
  });

  const [found, ...more] = await atOnce({ meet }, { limit: 300 });
  expect(more).toEqual([]);
  expect(found).toMatch(/^stuck: meet, in meet \| meet\n/);
  for (const go of waiting) go();
});

onServer("the gate has no TLS, and says so as Postgres does", async () => {
  const world = await pgWorld(query, { url });
  const client = new Client({ connectionString: world.gate.url, ssl: true });

  await expect(client.connect()).rejects.toThrow("does not support SSL");
  world.gate.close();
});
