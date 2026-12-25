import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterAll, afterEach, expect, test, vi } from "vitest";

import { main } from "@/index";

// `tinker walk` (ADR 0231), as an app runs it: the app's own file, loaded by the real Bun in a
// process for each lane.

const { PG_URL } = process.env;
const at = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url));

/** The packages the app has: Stryker runs these tests in a copy that has none beside it. */
const has = {
  "@tinkered/core": realpathSync(at("node_modules/@tinkered/core")),
  "fast-check": realpathSync(at("node_modules/fast-check")),
  zod: realpathSync(at("node_modules/zod")),
  pg: realpathSync(at("node_modules/pg")),
};

const folders: string[] = [];

vi.setConfig({ testTimeout: 30_000 });

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

afterAll(() => {
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});

/** An app whose `tests/walk.ts` is this text; `@/…` is its `src`, as its tsconfig.json says. */
function appOf(walk: string, config: object = { walk: "tests/walk.ts" }) {
  const root = mkdtempSync(join(tmpdir(), "tinker-walk-"));
  folders.push(root);

  const files = {
    "package.json": JSON.stringify({ name: "app", type: "module" }),
    "tsconfig.json": JSON.stringify({
      compilerOptions: { module: "esnext", paths: { "@/*": ["./src/*"] } },
    }),
    "tinker.json": JSON.stringify(config),
    "src/notes.ts": notes,
    "tests/walk.ts": walk,
  };
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), text);
  }

  for (const [name, target] of Object.entries(has)) {
    const link = join(root, "node_modules", name);
    mkdirSync(dirname(link), { recursive: true });
    symlinkSync(target, link);
  }
  return root;
}

async function run(root: string, ...words: string[]) {
  const said = main(["walk", ...words], root);
  return said.walk ? await said.walk() : said;
}

/** Two operations on one table. `drop` is the statement of the second one. */
const notes = `
import { operation } from "@tinkered/core";
import { z } from "zod";

export const notes = (db, drop) => ({
  add: operation({
    label: "note.add",
    input: z.object({ text: z.literal("a") }),
    run: (_deps, { input }) => {
      db.query("INSERT INTO notes (text) VALUES (?)").run(input.text);
      return { kind: "added" };
    },
  }),
  drop: operation({
    label: "note.drop",
    input: z.object({ id: z.int().min(1).max(2) }),
    run: (_deps, { input }) => {
      db.query(drop).run({ $id: input.id });
      return { kind: "done" };
    },
  }),
  crash: operation({ label: "note.crash", run: () => { throw new Error("no such page"); } }),
  refuse: operation({
    label: "note.refuse",
    run: () => {
      db.query("INSERT INTO notes (text) VALUES ('b')").run();
      return { kind: "failed" };
    },
  }),
  swap: operation({
    label: "note.swap",
    input: z.object({ id: z.int().min(1).max(2) }),
    run: (_deps, { input }) => {
      db.query("UPDATE notes SET text = text || 'x' WHERE id = 3 - ?").run(input.id);
      return { kind: "done" };
    },
  }),
  total: operation({
    label: "note.total",
    run: () => ({ kind: "done", all: db.query("SELECT count(*) AS n FROM notes").get().n }),
  }),
  clear: operation({
    label: "note.clear",
    run: () => {
      db.query("DELETE FROM notes WHERE (SELECT count(*) FROM notes) > 1").run();
      return { kind: "done" };
    },
  }),
  count: operation({ label: "note.count", run: () => db.query("SELECT 1 AS n").get().n }),
});
`;

const walkOf = (drop: string, more = "") => `
import { Database } from "bun:sqlite";
import { writeFileSync } from "node:fs";
import { createScope } from "@tinkered/core";
import { sqliteWorld } from ${JSON.stringify(at("src/walk/index.ts"))};
import { notes } from "@/notes";

export default async ({ lane }) => {
  const db = new Database(":memory:");
  db.exec("CREATE TABLE notes (id INTEGER PRIMARY KEY, text TEXT); CREATE TABLE tags (id INTEGER PRIMARY KEY)");
  const scope = createScope();
  return {
    world: sqliteWorld({ rows: (sql) => db.query(sql).all(), exec: (sql) => db.exec(sql) }),
    people: { ann: scope },
    operations: [notes(db, ${JSON.stringify(drop)})],
    parts: ({ notes }) => [String(notes.length)],
    states: 3,
    ${leave}
    ${more}
  };
};
`;

const faulty = ["note.crash", "note.refuse", "note.swap", "note.total", "note.clear"];
const leave = `leave: ${JSON.stringify(Object.fromEntries(faulty.map((op) => [op, "wrong"])))},`;
const sound = "DELETE FROM notes WHERE id = $id";
const lost = "DELETE FROM notes WHERE $id > 0";

test("a sound app ends in OK, with what no rule could see, and is closed", async () => {
  const root = appOf(walkOf(sound, `close: () => writeFileSync("closed", String(lane)),`));
  const { code, out, err } = await run(root);

  expect([code, err]).toEqual([0, ""]);
  expect(out).toMatch(
    /^changed nothing: note\.count\nno row in any state: tags\n\ntinker walk: OK, 3 states, \d+ calls\n$/,
  );
  expect(readFileSync(join(root, "closed"), "utf8")).toBe("0");
});

test("a broken rule prints with its way and its fix, and the exit is 1", async () => {
  const { code, out } = await run(appOf(walkOf(lost)));

  expect(code).toBe(1);
  expect(out.split("\n\n")[0]).toBe(
    [
      "touches a row it does not name: note.drop",
      '  notes {"id":1,"text":"a"}',
      '  ann: note.add {"text":"a"}',
      '  ann: note.drop {"id":2}',
      "  fix: look for a lost `where`, or name the link in `links`",
    ].join("\n"),
  );
  expect(out).toMatch(
    /\ntinker walk: 2 findings, 3 states, \d+ calls\. Fix each, then run it again\.\nmore: tinker skill load @tinkered\/cli#walk\n$/,
  );
});

test("one finding is told as one, and a full walk names nothing it did not see", async () => {
  const always = `always: { "no tag": () => "none" },`;
  const setup = `parts: ({ notes }) => [String(notes.length)],`;
  const text = walkOf(sound, always)
    .replace("leave: {", `leave: { "note.count": "a read", `)
    .replace("; CREATE TABLE tags (id INTEGER PRIMARY KEY)", "")
    .replace(setup, `${setup} beside: 0,`);
  const { out } = await run(appOf(text));

  expect(out).toMatch(
    /^always: no tag\n {2}none\n {2}fix: fix the last call: after it, the rule does not hold\n\ntinker walk: 1 finding, 3 states/,
  );
});

test("each kind of finding has its own fix", async () => {
  const judge = `judge: ({ act }) => act.op === "note.add" ? "the model says no" : undefined,`;
  const text = walkOf(sound, judge).replace(leave, "").replace("states: 3", "states: 6");
  const { out } = await run(appOf(text));
  const told = out.split("\n\n").map((each) => each.split("\n"));

  expect(told.map((lines) => `${lines[0]} ${lines.at(-1)?.trim()}`).slice(0, -1)).toEqual([
    "model: note.add fix: fix the operation, or the model when the model is wrong",
    "threw: note.crash no such page fix: refuse that input in the schema, or answer with a `kind`",
    "says no but writes: note.refuse fix: put the check and the write in one transaction",
    "touches a row it does not name: note.swap fix: look for a lost `where`, or name the link in `links`",
    "touches a row it does not name: note.clear fix: look for a lost `where`, or name the link in `links`",
    "answers another thing beside others: note.total fix: look for a read with no `where`, or with no `order by`",
    "changes a row of others: note.clear fix: look for a lost `where`",
    "changed nothing: note.crash, note.total, note.count no row in any state: tags",
  ]);
});

test("tinker.json names the file that opens the app", async () => {
  const none =
    'tinker.json: `tinker walk` needs `"walk": "tests/walk.ts"`, the file that opens the app\n';
  expect(await run(appOf("", {}))).toMatchObject({ code: 2, out: "", err: none });

  const gone = "tinker.json: `walk` names no file: tests/none.ts\n";
  expect(await run(appOf("", { walk: "tests/none.ts" }))).toMatchObject({ code: 2, err: gone });

  const wrong = "tinker.json: `walk` is the file that opens the app to walk\n";
  expect(await run(appOf("", { walk: 1 }))).toMatchObject({ code: 2, err: wrong });

  expect(await run(appOf(""), "nowhere")).toMatchObject({
    code: 2,
    err: expect.stringMatching(/^tinker walk: no folder at .*nowhere\n$/),
  });
});

test("a file that cannot open the app stops the walk, with the reason", async () => {
  const errOf = async (text: string, ...words: string[]) => {
    const { code, out, err } = await run(appOf(text), ...words);
    expect([code, out]).toEqual([2, ""]);
    return err;
  };

  expect(await errOf("export default 1;")).toMatch(
    /^tinker walk: lane 1 failed: .*tests\/walk\.ts has no function as its default export\n$/,
  );
  expect(await errOf(`throw new Error("no database");`)).toBe(
    "tinker walk: lane 1 failed: no database\n",
  );
  expect(await errOf("process.exit(3);")).toBe(
    "tinker walk: lane 1 failed: it stopped with code 3\n",
  );
  expect(await errOf(`process.kill(process.pid, "SIGKILL"); await new Promise(() => {});`)).toBe(
    "tinker walk: lane 1 failed: it stopped with SIGKILL\n",
  );
  expect(await errOf(walkOf(sound), "--at-once")).toBe(
    "tinker walk: lane 1 failed: NoGate: two calls at once need `pgWorld` with a `url`\n",
  );
  expect(await errOf(walkOf(sound, `close: () => { throw new Error("busy"); },`))).toBe(
    "tinker walk: lane 1 failed: busy\n",
  );
});

/** Counts the calls that its lane makes: a rule of the app reads each one. */
const counted = `
    judge: () => void (globalThis.calls = (globalThis.calls ?? 0) + 1),
    close: () => writeFileSync("calls-" + lane, String(globalThis.calls)),`;

test("lanes share one walk: they find what one lane finds, and each makes a part of the calls", async () => {
  const walkIn = async (lanes: number) => {
    const root = appOf(walkOf(sound, counted).replace("states: 3", "states: 8"));
    const said = await run(root, "--lanes", String(lanes));
    const calls = Array.from({ length: lanes }, (_, lane) =>
      Number(readFileSync(join(root, `calls-${lane}`), "utf8")),
    );
    return { said, calls };
  };
  const [one, two, three] = await Promise.all([1, 2, 3].map(walkIn));

  expect(one.said).toMatchObject({ code: 0, err: "" });
  expect([two.said, three.said]).toEqual([one.said, one.said]);

  const all = one.calls[0];
  for (const { calls } of [two, three]) {
    expect(calls.reduce((sum, each) => sum + each)).toBe(all);
    expect(Math.min(...calls)).toBeGreaterThan(all / calls.length / 2);
  }
});

test("lanes tell a broken rule once, with the same shortest way and the same words", async () => {
  const faulty = walkOf(lost).replace(leave, "").replace("states: 3", "states: 6");
  const [one, four] = await Promise.all(
    ["1", "4"].map((lanes) => run(appOf(faulty), "--lanes", lanes)),
  );

  expect(one.code).toBe(1);
  expect(four).toEqual(one);
});

test("lanes that are not alike stop the walk, for they cannot share it", async () => {
  const errOf = async (from: string, to: string) => {
    const text = walkOf(sound).replace(from, to);
    expect(text).not.toBe(walkOf(sound));
    const { code, out, err } = await run(appOf(text), "--lanes", "2");
    expect([code, out]).toEqual([2, ""]);
    /** Every lane sees that they differ; any of them may be the first one to say so. */
    return err.replace(/^tinker walk: lane [12] failed: /, "");
  };
  const start = "const scope = createScope();";
  const rowOf = (value: string) => `db.query("INSERT INTO notes (text) VALUES (?)").run(${value});`;

  expect(await errOf("{ ann: scope }", `{ ["ann" + lane]: scope }`)).toBe(
    "LanesDiffer: the lanes have other people or operations: ann0 | ann1\n",
  );
  expect(await errOf(start, `${rowOf("String(lane)")} ${start}`)).toBe(
    'LanesDiffer: the lanes start from other rows: notes {"id":1,"text":"0"} | notes {"id":1,"text":"1"}\n',
  );
  expect(await errOf(start, `if (lane) ${rowOf('"a"')} ${start}`)).toMatch(
    /start from other rows: undefined \| notes \{"id":1,"text":"a"\}\n$/,
  );
  expect(await errOf("states: 3,", "states: 3, seed: lane + 1,")).toMatch(
    /^LanesDiffer: the lanes make other calls: ann: .* \| ann: .*\n$/,
  );
});

test("the time a row was made is no difference between lanes", async () => {
  const text = walkOf(sound)
    .replace("text TEXT);", "text TEXT, made_at TEXT);")
    .replace(
      "const scope = createScope();",
      `db.query("INSERT INTO notes (text, made_at) VALUES ('a', ?)").run("2026-01-0" + (lane + 1));
  const scope = createScope();`,
    );
  expect(await run(appOf(text), "--lanes", "2")).toMatchObject({ code: 0, err: "" });
});

const isAlive = (pid: number) => {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
};

test("when one lane fails, no other one stays", async () => {
  const root = appOf(`
import { existsSync, writeFileSync } from "node:fs";

export default async ({ lane }) => {
  if (lane) {
    writeFileSync("pid", String(process.pid));
    return new Promise(() => setInterval(() => {}, 1000));
  }
  while (!existsSync("pid")) await new Promise((next) => setTimeout(next, 5));
  throw new Error("no database");
};
`);
  const { code, err } = await run(root, "--at-once", "--lanes", "2");
  const pid = Number(readFileSync(join(root, "pid"), "utf8"));

  expect([code, err]).toEqual([2, "tinker walk: lane 1 failed: no database\n"]);
  await vi.waitFor(() => expect(isAlive(pid)).toBe(false));
});

test("a machine with no Bun is told", async () => {
  const root = appOf(walkOf(sound));
  vi.stubEnv("PATH", root);
  expect(await run(root)).toEqual({
    code: 2,
    out: "",
    err: "tinker walk: lane 1 failed: spawn bun ENOENT\n",
  });
});

/** A box that two calls add to: it reads, then writes what it worked out. */
const boxes = (read: string, only: string) => `
import { Client, Pool } from "pg";
import { appendFileSync } from "node:fs";
import { createScope, operation } from "@tinkered/core";
import { pgWorld } from ${JSON.stringify(at("src/walk/index.ts"))};
import { z } from "zod";

export default async ({ lane }) => {
  const server = new Client(process.env.PG_URL);
  await server.connect();
  const name = "walk_command_${process.pid}_" + lane;
  await server.query("DROP DATABASE IF EXISTS " + name);
  await server.query("CREATE DATABASE " + name);
  const url = new URL(process.env.PG_URL);
  url.pathname = "/" + name;
  const db = new Client(url.href);
  await db.connect();
  const query = async (text) => [await db.query(text)].flat().at(-1).rows;
  await query("CREATE TABLE box (id int PRIMARY KEY, n int); INSERT INTO box VALUES (1, 0)");
  const world = await pgWorld(query, { url: url.href });
  const pool = new Pool({ connectionString: world.gate.url });
  const adds = (label) => operation({
    label,
    input: z.object({ id: z.literal(1) }),
    run: async () => {
      const app = await pool.connect();
      try {
        await app.query("BEGIN");
        const { rows } = await app.query("SELECT n FROM box WHERE id = 1${read}");
        await app.query("UPDATE box SET n = $1 WHERE id = 1", [rows[0].n + 1]);
        await app.query("COMMIT");
        return { kind: "done" };
      } finally {
        app.release();
      }
    },
  });
  const scope = createScope();
  return {
    world,
    people: { ann: scope },
    operations: [{ put: adds("put"), add: adds("add") }],
    parts: ({ box }) => [String(box[0].n)],
    states: 1,
    beside: 0,
    atOnce: { places: 1, only: (pair) => ${only} },
    close: async () => {
      appendFileSync("closed", String(lane));
      await scope.close();
      await pool.end();
      await db.end();
      world.gate.close();
      await server.query("DROP DATABASE " + name);
      await server.end();
    },
  };
};
`;

test.skipIf(!PG_URL)("two lanes share the pairs, and the findings are put together", async () => {
  const told = vi.spyOn(console, "error").mockImplementation(() => {});
  const root = appOf(boxes("", "true"));
  const { code, out, err } = await run(root, "--at-once", "--lanes", "2");

  expect([code, err]).toEqual([1, ""]);
  expect(out).toMatch(/^mixed: (add|put), in /);
  expect(out).toContain(
    "\n  fix: read with a lock, or put the condition in the `where` of the write\n",
  );
  expect(out).toMatch(/\ntinker walk: 2 findings, 1 state, \d+ calls, 3 pairs\. Fix each/);
  expect(["01", "10"]).toContain(readFileSync(join(root, "closed"), "utf8"));
  expect(told.mock.calls.flat()).toEqual([1, 2, 3].map((at) => `tinker walk: pair ${at} of 3`));
});

test.skipIf(!PG_URL)("a read with a lock ends in OK, and `only` picks the pairs", async () => {
  const told = vi.spyOn(console, "error").mockImplementation(() => {});
  const root = appOf(boxes(" FOR UPDATE", `pair === "add | put"`));
  const { code, out } = await run(root, "--at-once");

  expect(out).toMatch(/^tinker walk: OK, 1 state, \d+ calls, 1 pair\n$/);
  expect(code).toBe(0);
  expect(told.mock.calls).toEqual([["tinker walk: pair 1 of 1"]]);
});
