import { createScope, operation } from "@tinkered/core";
import { Client, Pool, type PoolClient } from "pg";
import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { z } from "zod";

import { type PgWorld, type Walk, pgWorld, walk } from "@/walk/index";

/** Two calls at once need the real locks of Postgres: `PG_URL` names a server for the tests. */
const { PG_URL } = process.env;

export const onServer = (name: string, run: () => Promise<void>) => test.skipIf(!PG_URL)(name, run);

type App = Partial<Walk.Options> & Pick<Walk.Options, "parts">;

/** A database of its own for one test file, with these tables again before each test. */
export function useServer(file: string, tables: string, app: App) {
  vi.setConfig({ testTimeout: 15_000, hookTimeout: 30_000 });

  const database = `walk_${file}_${process.pid}`;
  const url = new URL(PG_URL ?? "postgres://127.0.0.1/none");
  url.pathname = `/${database}`;
  const server = new Client(PG_URL);
  const direct = new Client(url.href);
  const scope = createScope();
  const query: PgWorld.Query = async (text) => {
    const ran = await direct.query(text);
    return [ran].flat().at(-1)?.rows ?? [];
  };

  beforeAll(async () => {
    await server.connect();
    await server.query(`CREATE DATABASE ${database}`);
    await server.query(`ALTER DATABASE ${database} SET deadlock_timeout = '20ms'`);
    await direct.connect();
  });
  afterAll(async () => {
    await scope.close();
    await direct.end();
    await server.query(`DROP DATABASE ${database} WITH (FORCE)`);
    await server.end();
  });
  beforeEach(async () => {
    await query(`DROP SCHEMA public CASCADE; CREATE SCHEMA public; ${tables}`);
  });

  let pool: Pool;
  const tried: string[] = [];

  /** Runs in one transaction on a connection from the app's pool. */
  const inTurn = async (run: (db: PoolClient) => Promise<unknown>) => {
    const db = await pool.connect();
    try {
      await db.query("BEGIN");
      const said = await run(db);
      await db.query("COMMIT");
      return said;
    } catch (error) {
      await db.query("ROLLBACK");
      throw error;
    } finally {
      db.release();
    }
  };

  return {
    scope,
    url: url.href,
    query,
    inTurn,
    /** One statement on a connection of the app's pool. */
    send: (text: string, values: unknown[] = []) => pool.query(text, values),
    /** An operation of the app that runs in one transaction and names one row. */
    onRow: (label: string, run: (db: PoolClient, id: number) => Promise<unknown>) =>
      operation({
        label,
        input: z.object({ id: z.int() }),
        run: (_deps, { input: { id } }) => inTurn((db) => run(db, id)),
      }),
    /** Notes a call, so that a test sees what the walk tried. */
    note: (call: string) => void tried.push(call),
    /** The calls that `atOnce` made, two by two. */
    pairs: () => tried.flatMap((one, at) => (at % 2 ? [] : [[one, tried[at + 1]]])),
    atOnce: async (operations: object, how?: Walk.AtOnce, more: Partial<Walk.Options> = {}) => {
      const world = await pgWorld(query, { url: url.href });
      pool = new Pool({ connectionString: world.gate.url });
      try {
        const found = await walk({
          world,
          people: { ann: scope },
          operations: [operations],
          states: 1,
          beside: 0,
          ...app,
          ...more,
        });
        expect(found.broken).toEqual([]);

        tried.length = 0;
        return await found.atOnce({ places: 1, ...how });
      } finally {
        await pool.end();
        world.gate.close();
      }
    },
  };
}
