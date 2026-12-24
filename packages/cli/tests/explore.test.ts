import { PGlite } from "@electric-sql/pglite";
import { rpc } from "@tinkered/core";
import * as fc from "fast-check";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { z } from "zod";

import { callsOf } from "@/model/calls";
import { type Explore, explore } from "@/model/explore";
import { type Query, pgWorld } from "@/model/pg-world";
import { type World, type Shot } from "@/model/world";

const db = new PGlite();
const query: Query = async (text) => (await db.exec(text)).at(-1)?.rows ?? [];
let world: World;
let empty: Shot;

beforeAll(async () => {
  await query(`
CREATE TABLE lists (id serial PRIMARY KEY, name text NOT NULL, state text NOT NULL DEFAULT 'open');
CREATE TABLE items (id serial PRIMARY KEY, list_id int NOT NULL REFERENCES lists (id), done boolean NOT NULL DEFAULT false);`);
  world = await pgWorld(query);
  empty = await world.read();
}, 60_000);

beforeEach(async () => world.put(empty, await world.read()));
afterAll(() => db.close());

const one = z.object({ id: z.int().positive() });

const api = rpc({
  "list.create": { input: z.object({ name: z.string().max(9) }), output: z.null() },
  "list.close": { input: one, output: z.null() },
  "list.reopen": { input: one, output: z.null() },
  "item.add": { input: one, output: z.null() },
  "item.finish": { input: one, output: z.null() },
});

type Changes = Partial<Record<Explore.Act["op"], (id: number) => Promise<unknown>>>;

/** A small app: a list closes when all its items are done, and a closed list takes no item. */
const appWith =
  (changes: Changes = {}) =>
  async ({ op, input }: Explore.Act): Promise<unknown> => {
    const { id = 0, name = "" } = z
      .object({ id: z.number().optional(), name: z.string().optional() })
      .parse(input);
    const changed = changes[op];
    if (changed) return changed(id);

    const done = async (sql: string) =>
      (await query(`${sql} RETURNING id`)).length ? { kind: "done" } : { kind: "failed" };
    switch (op) {
      case "list.create":
        return done(`INSERT INTO lists (name) VALUES ('${name.replaceAll("'", "''")}')`);
      case "list.close":
        return done(`UPDATE lists SET state = 'closed' WHERE id = ${id} AND state = 'open'
AND NOT EXISTS (SELECT 1 FROM items WHERE list_id = lists.id AND NOT done)`);
      case "list.reopen":
        return done(`UPDATE lists SET state = 'open' WHERE id = ${id} AND state = 'closed'`);
      case "item.add":
        return done(
          `INSERT INTO items (list_id) SELECT id FROM lists WHERE id = ${id} AND state = 'open'`,
        );
      default:
        return done(`UPDATE items SET done = true WHERE id = ${id}`);
    }
  };

/** What a walk of the app finds, with one rule of its own. */
async function walk(changes?: Changes) {
  const { broken, states, empty } = await explore({
    world,
    calls: callsOf(api, { id: fc.integer({ min: 1, max: 3 }) }),
    people: ["ann"],
    send: appWith(changes),
    parts: ({ lists = [], items = [] }) => [
      ...lists.map(({ state }) => `list ${String(state)}`),
      ...items.map(({ done }) => `item ${String(done)}`),
    ],
    always: {
      "a closed list has no item to do": ({ lists = [], items = [] }) =>
        items.some(
          ({ list_id, done }) =>
            !done && lists.some(({ id, state }) => id === list_id && state === "closed"),
        )
          ? "it has"
          : undefined,
    },
    states: 40,
  });
  return { rules: broken.map(({ rule }) => rule), broken, states, empty };
}

test("a sound app breaks no rule, and the walk reaches every part of it", async () => {
  const { rules, states, empty } = await walk();

  expect(rules).toEqual([]);
  expect(empty).toEqual([]);
  expect(new Set(states.flatMap(({ parts }) => parts))).toEqual(
    new Set(["list open", "list closed", "item true", "item false"]),
  );
});

test("a table no call ever fills is named: no rule can speak for it", async () => {
  const { empty } = await walk({ "item.add": async () => ({ kind: "failed" }) });

  expect(empty).toEqual(["items"]);
});

test("a broken rule comes with the shortest way to it", async () => {
  const { rules, broken } = await walk({
    "list.close": async (id) => {
      await query(`UPDATE lists SET state = 'closed' WHERE id = ${id}`);
      return { kind: "done" };
    },
  });

  expect(rules).toEqual(["always: a closed list has no item to do"]);
  expect(broken[0]?.path.map(({ op }) => op)).toEqual(["list.create", "item.add", "list.close"]);
});

test(
  "a refusal that wrote, a lost where, and a raw error are told with no rule of the app",
  { timeout: 60_000 },
  async () => {
    const wrote = await walk({
      "list.reopen": async (id) => {
        await query(`UPDATE lists SET name = 'x' WHERE id = ${id}`);
        return { kind: "failed" };
      },
    });
    expect(wrote.rules).toEqual(["says no but writes: list.reopen"]);

    const lost = await walk({
      "item.finish": async () => {
        await query(`UPDATE items SET done = true`);
        return { kind: "done" };
      },
    });
    expect(lost.rules).toEqual(["touches a row it does not name: item.finish"]);

    const threw = await walk({
      "item.add": async () => ({ kind: "threw", reason: "null value" }),
    });
    expect(threw.rules).toEqual(["threw: item.add null value"]);
  },
);

test("a call that seldom works gets more tries than one that always does", async () => {
  const tried = new Map<string, number>();
  await explore({
    world,
    calls: callsOf(api, { id: fc.integer({ min: 1, max: 3 }) }),
    people: ["ann"],
    send: async (act) => {
      tried.set(act.op, (tried.get(act.op) ?? 0) + 1);
      return act.op === "list.reopen" ? { kind: "failed" } : appWith()(act);
    },
    parts: ({ lists = [], items = [] }) => [`lists ${lists.length}`, `items ${items.length}`],
    states: 12,
  });

  const [often = 0, seldom = 0] = [tried.get("list.create"), tried.get("list.reopen")];
  expect(often).toBeGreaterThan(0);
  expect(seldom).toBeGreaterThan(2 * often);
}, 60_000);

test("a call that names a person is also made by that person", async () => {
  const made: string[] = [];
  await explore({
    world,
    calls: callsOf(api, { id: fc.constant(2) }),
    people: ["ann", "bob"],
    who: (by) => ({ ann: "1", bob: "2" })[by] ?? by,
    send: appWith(),
    parts: ({ lists = [] }) => [`${lists.length} lists`],
    steps: ({ act }) => {
      if (act.op === "list.close") made.push(act.by);
    },
    states: 1,
  });

  const byAnn = made.filter((by) => by === "ann").length;
  expect(made.filter((by) => by === "bob").length).toBeGreaterThanOrEqual(byAnn);
  expect(made).toContain("bob");
});
