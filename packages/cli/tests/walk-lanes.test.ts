import { DatabaseSync } from "node:sqlite";

import { createScope, operation } from "@tinkered/core";
import * as fc from "fast-check";
import { afterAll, expect, test } from "vitest";
import { z } from "zod";

import type { Crew } from "@/walk/crew";
import { type Walk, runWalk } from "@/walk/run";
import { sqliteWorld } from "@/walk/sqlite-world";

// The lanes of ADR 0232 in one process. `tinker walk` runs each in a process of its own
// (`walk-command.test.ts`); here they trade the same JSON.

const scope = createScope();

afterAll(() => scope.close());

/** Lanes that meet at each trade: the last one to come lets all go on. */
function crewOf(of: number): Crew.Handle[] {
  let come: { at: number; text: string; go: (all: string[]) => void }[] = [];
  const meet = (at: number, text: string) =>
    new Promise<string[]>((go) => {
      come.push({ at, text, go });
      if (come.length < of) return;

      const all = come.toSorted((one, two) => one.at - two.at);
      come = [];
      for (const each of all) each.go(all.map((other) => other.text));
    });

  return Array.from({ length: of }, (_, at) => ({
    at,
    of,
    trade: async <Mine>(mine: Mine) =>
      (await meet(at, JSON.stringify(mine))).map((text): Mine => JSON.parse(text)),
  }));
}

type Made = { act: Walk.Call; notes: number };

/** One lane of an app of notes. `drop` with a wrong id takes a note that its call does not name. */
function appOf(more: Partial<Walk.Options> = {}, start = "") {
  const db = new DatabaseSync(":memory:");
  db.exec(`CREATE TABLE notes (id INTEGER PRIMARY KEY, text TEXT, made_at TEXT)`);
  if (start) db.exec(start);
  const made: Made[] = [];
  const count = () => Number(db.prepare("SELECT count(*) AS n FROM notes").get()?.n);

  const add = operation({
    label: "note.add",
    input: z.object({ text: z.enum(["a", "b"]), odd: z.int() }),
    run: (_deps, { input }) => {
      const { lastInsertRowid } = db
        .prepare("INSERT INTO notes (text, made_at) VALUES (?, ?)")
        .run(input.text, "2026-01-05");
      return { kind: "added", id: Number(lastInsertRowid) };
    },
  });
  const drop = operation({
    label: "note.drop",
    input: z.object({ id: z.int() }),
    run: (_deps, { input }) => {
      db.prepare("DELETE FROM notes WHERE id >= ?").run(input.id);
      return { kind: "done" };
    },
  });
  const total = operation({ label: "note.total", run: () => ({ kind: "done", all: count() }) });

  const options: Walk.Options = {
    world: sqliteWorld({ rows: (sql) => db.prepare(sql).all(), exec: (sql) => db.exec(sql) }),
    people: { ann: scope, bob: scope },
    operations: [{ add, drop, total }],
    values: { id: fc.integer({ min: 1, max: 3 }) },
    parts: ({ notes }) => notes.map(({ text }, at) => `${at} ${String(text)}`),
    always: { "two notes at most": ({ notes }) => (notes.length > 2 ? "three" : undefined) },
    judge: ({ act }) => {
      made.push({ act, notes: count() });
      return undefined;
    },
    states: 8,
    beside: 60,
    ...more,
  };
  return { options, made, rows: () => db.prepare("SELECT * FROM notes").all() };
}

/** Walks one app in this many lanes, and gives what each of them says. */
async function walkIn(of: number, more?: Partial<Walk.Options>) {
  const lanes = crewOf(of).map((crew) => ({ crew, app: appOf(more) }));
  const all = await Promise.all(
    lanes.map(async ({ crew, app }) => {
      const { found, pairs } = await runWalk(app.options, crew);
      return { found, pairs, made: app.made.length, rows: app.rows() };
    }),
  );
  return all;
}

test("each lane finds all that one lane finds, in the same words", async () => {
  const [one] = await walkIn(1);
  expect(one.found.broken.map((text) => text.split("\n")[0])).toEqual([
    "always: two notes at most",
    "touches a row it does not name: note.drop",
    "changes a row of others: note.drop",
    "answers another thing beside others: note.total",
  ]);

  for (const of of [2, 3, 5]) {
    const lanes = await walkIn(of);
    for (const { found, pairs, rows } of lanes) {
      expect({ found, pairs }).toEqual({ found: one.found, pairs: one.pairs });
      expect(rows).toEqual([]);
    }
  }
});

test("each lane makes its part of the calls, and no call is made in two lanes", async () => {
  const sound = { always: {}, beside: 0, leave: { "note.drop": "it has a fault" } };
  const [one] = await walkIn(1, sound);
  expect(one.found.broken).toEqual([]);

  const lanes = await walkIn(4, sound);
  const made = lanes.map((lane) => lane.made);
  expect(made.reduce((sum, each) => sum + each)).toBe(one.made);
  expect(Math.max(...made) - Math.min(...made)).toBeLessThanOrEqual(8);
});

test("the calls beside others are shared out too", async () => {
  const quiet = { always: {}, leave: { "note.drop": "a fault", "note.total": "a fault" } };
  const callsOf = async (of: number, beside: number) => {
    let calls = 0;
    const lanes = crewOf(of).map((crew) => {
      const { options } = appOf({ ...quiet, beside });
      const { put } = options.world;
      const world = {
        ...options.world,
        put: (...rows: Parameters<typeof put>) => {
          calls++;
          return put(...rows);
        },
      };
      return runWalk({ ...options, world }, crew);
    });
    await Promise.all(lanes);
    return calls;
  };

  const more = (await callsOf(1, 20)) - (await callsOf(1, 0));
  expect(more).toBe(20);
  expect((await callsOf(3, 20)) - (await callsOf(3, 0))).toBe(more);
});

test("lanes that are not alike stop, and say what differs", async () => {
  const reasonsOf = async (second: Partial<Walk.Options>, start = "") => {
    const [one, two] = crewOf(2);
    const lanes = [runWalk(appOf().options, one), runWalk(appOf(second, start).options, two)];

    const ends = await Promise.allSettled(lanes);
    const reasons = ends.map((end) =>
      end.status === "rejected" ? end.reason.message : "no error",
    );
    expect(reasons[0]).toBe(reasons[1]);
    return reasons[0];
  };

  expect(await reasonsOf({ people: { ann: scope, eve: scope } })).toBe(
    "LanesDiffer: the lanes have other people or operations: bob | eve",
  );
  expect(await reasonsOf({ leave: { "note.total": "slow" } })).toBe(
    "LanesDiffer: the lanes have other people or operations: note.total | undefined",
  );
  expect(await reasonsOf({}, `INSERT INTO notes (text) VALUES ('a')`)).toBe(
    'LanesDiffer: the lanes start from other rows: undefined | notes {"id":1,"text":"a","made_at":"a time"}',
  );
  expect(await reasonsOf({ seed: 2 })).toMatch(
    /^LanesDiffer: the lanes make other calls: (ann|bob): note\..* \| (ann|bob): note\./,
  );
});

test("a time in the first rows may differ: every lane walks from the rows of the first one", async () => {
  const lanes = crewOf(2).map((crew) => {
    const text = `INSERT INTO notes (text, made_at) VALUES ('a', '2026-01-0${crew.at + 1}')`;
    const app = appOf({}, text);
    return { app, walked: runWalk(app.options, crew) };
  });
  const [one, two] = await Promise.all(lanes.map(({ walked }) => walked));

  expect(two.found).toEqual(one.found);
  expect(one.found.broken.join("\n")).toContain('"made_at":"2026-01-01"');
  expect(lanes.map(({ app }) => app.rows()[0].made_at)).toEqual(["2026-01-01", "2026-01-02"]);
});
