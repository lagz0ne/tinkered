import { createScope, operation } from "@tinkered/core";
import * as fc from "fast-check";
import { Client, Pool, type PoolClient } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { z } from "zod";

import { type PgWorld, type Walk, pgWorld, walk } from "@/walk/index";

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

/** Two calls at once need the real locks of Postgres: `PG_URL` names a server for the tests. */
const { PG_URL } = process.env;

describe.skipIf(!PG_URL)("two calls at once", () => {
  const database = `walk_${process.pid}`;
  const url = new URL(PG_URL ?? "postgres://127.0.0.1/none");
  url.pathname = `/${database}`;
  const server = new Client(PG_URL);
  const direct = new Client(url.href);
  const scope = createScope();
  const query: PgWorld.Query = async (text) => {
    const ran = await direct.query(text);
    return [ran].flat().at(-1)?.rows ?? [];
  };

  let world: PgWorld.Gated;
  let pool: Pool;
  beforeAll(async () => {
    await server.connect();
    await server.query(`CREATE DATABASE ${database}`);
    await direct.connect();
  });
  afterAll(async () => {
    await scope.close();
    await direct.end();
    await server.query(`DROP DATABASE ${database} WITH (FORCE)`);
    await server.end();
  });

  beforeEach(async () => {
    await query(`
DROP SCHEMA public CASCADE; CREATE SCHEMA public;
CREATE TABLE stock (id int PRIMARY KEY, left_over int NOT NULL);
CREATE TABLE orders (id serial PRIMARY KEY, stock_id int NOT NULL REFERENCES stock (id));
CREATE TABLE log (id serial PRIMARY KEY, seen int NOT NULL);
INSERT INTO stock VALUES (1, 2), (2, 5);`);
  });

  /** An operation of the app that runs in one transaction on a connection from its pool. */
  const inTurn = (label: string, run: (db: PoolClient, id: number) => Promise<unknown>) =>
    operation({
      label,
      input: z.object({ id: z.int() }),
      run: async (_deps, { input: { id } }) => {
        const db = await pool.connect();
        try {
          await db.query("BEGIN");
          const said = await run(db, id);
          await db.query("COMMIT");
          return said;
        } catch (error) {
          await db.query("ROLLBACK");
          throw error;
        } finally {
          db.release();
        }
      },
    });

  /** Reads what is left, then takes one: `lock` holds the row from the read on. */
  const buy = (lock: string) =>
    inTurn("buy", async (db, id) => {
      const read = await db.query(`SELECT left_over FROM stock WHERE id = $1 ${lock}`, [id]);
      const left = Number(read.rows[0].left_over);
      if (left < 1) return { kind: "failed" };

      await db.query("UPDATE stock SET left_over = $2 WHERE id = $1", [id, left - 1]);
      await db.query("INSERT INTO orders (stock_id) VALUES ($1)", [id]);
      return { kind: "bought" };
    });

  const atOnce = async (operations: object, options?: Walk.AtOnce) => {
    world = await pgWorld(query, { url: url.href });
    pool = new Pool({ connectionString: world.gate.url });
    try {
      const found = await walk({
        world,
        people: { ann: scope },
        operations: [operations],
        values: { id: fc.constantFrom(1, 2) },
        parts: ({ stock }) => stock.map((row) => `${String(row.id)} has ${String(row.left_over)}`),
        states: 3,
        beside: 0,
      });
      expect(found.broken).toEqual([]);
      return await found.atOnce(options);
    } finally {
      await pool.end();
      world.gate.close();
    }
  };

  test("a read that holds no lock loses a write, and both calls are named with the cut", async () => {
    const [lost, ...more] = await atOnce({ buy: buy("") });

    expect(more).toEqual([]);
    expect(lost).toMatch(
      /^mixed: buy, in buy \| buy\n {2}ann: buy \{"id":(\d)\}\n {2}ann: buy \{"id":\1\}, after 1 statements of the first\n/,
    );
    expect(lost).toContain("stock: {left_over:");
  });

  test("a read that locks its row is the same in each order", async () => {
    expect(await atOnce({ buy: buy("FOR UPDATE") })).toEqual([]);
  });

  test("two calls that lock two rows in two orders end in a deadlock, which is told", async () => {
    const move = (label: string, from: number, to: number) =>
      inTurn(label, async (db) => {
        await db.query("UPDATE stock SET left_over = left_over - 1 WHERE id = $1", [from]);
        await db.query("UPDATE stock SET left_over = left_over + 1 WHERE id = $1", [to]);
        return { kind: "moved", rows: [from, to] };
      });
    const operations = { there: move("there", 1, 2), back: move("back", 2, 1) };

    const found = await atOnce(operations, { only: (pair) => pair === "back | there" });
    expect(found).toEqual([expect.stringMatching(/^threw: .*in back \| there\n/)]);
    expect(found[0]).toContain("deadlock detected");
  });

  test("an order seen only in a table of history is no fault when the app says so", async () => {
    const note = inTurn("note", async (db, id) => {
      const { rows } = await db.query("SELECT count(*)::int AS n FROM orders");
      await db.query("INSERT INTO log (seen) VALUES ($1)", [rows[0].n]);
      await db.query("INSERT INTO orders (stock_id) VALUES ($1)", [id]);
      return { kind: "noted" };
    });

    expect(await atOnce({ note })).toEqual([
      expect.stringMatching(/^mixed: note, in note \| note/),
    ]);
    expect(await atOnce({ note }, { logs: ["log"] })).toEqual([]);
  });

  test("each lane takes its own part of the pairs", async () => {
    const operations = { buy: buy(""), sell: buy("") };
    const lanes = [
      await atOnce(operations, { lane: [0, 2] }),
      await atOnce(operations, { lane: [1, 2] }),
    ];

    const pairs = lanes.map((found) => found.join().match(/\w+ \| \w+/g) ?? []);
    expect(pairs.flat().toSorted()).toEqual(["buy | buy", "buy | sell", "sell | sell"]);
    expect(pairs.every((each) => each.length > 0)).toBe(true);
  });
});
