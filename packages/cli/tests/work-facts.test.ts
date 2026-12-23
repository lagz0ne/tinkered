import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";

import { main } from "@/index";

/** This package's folder: an app links its `node_modules`, with Core and zod. */
const at = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url));

let app = "";

/** The types of Bun's database, of drizzle and of a mail parser: only what the app below calls. */
const shipped = {
  "node_modules/bun-types/package.json": `{ "name": "bun-types", "types": "sqlite.d.ts" }`,
  "node_modules/bun-types/sqlite.d.ts": [
    `declare module "bun:sqlite" {`,
    `  export class Statement { all(values?: object): unknown[]; run(values?: object): void }`,
    `  export class Database {`,
    `    query(sql: string): Statement;`,
    `    run(sql: string, values?: unknown[]): void;`,
    `    transaction(run: () => void): () => void;`,
    `  }`,
    `}`,
  ].join("\n"),
  "node_modules/drizzle-orm/package.json": `{ "name": "drizzle-orm", "types": "index.d.ts" }`,
  "node_modules/drizzle-orm/index.d.ts": [
    `export declare function sqliteTable(name: string, columns: object): { name: string };`,
    `type Table = ReturnType<typeof sqliteTable>;`,
    `interface Rows extends Promise<object[]> { where(on: object): Rows; as(name: string): Table }`,
    `export declare function alias(table: Table, name: string): Table;`,
    `interface Query { findMany(on?: object): Promise<object[]> }`,
    `export declare function sql(text: TemplateStringsArray, ...values: unknown[]): object;`,
    `interface Changes { set(values: object): Rows }`,
    `export declare class Orm {`,
    `  select(): { from(table: Table): Rows };`,
    `  insert(table: Table): { values(row: object): Rows };`,
    `  update(table: Table): Changes;`,
    `  delete(table: Table): Rows;`,
    `  execute(text: object): Promise<object[]>;`,
    `  query: { task: Query };`,
    `}`,
    `export declare class OrmDatabase extends Orm {}`,
  ].join("\n"),
  "node_modules/mail-parse/package.json": `{ "name": "mail-parse", "types": "index.d.ts" }`,
  "node_modules/mail-parse/index.d.ts": `export declare function parse(raw: string): string;`,
};

const units = [
  `/// <reference types="bun-types" />`,
  `import { Database } from "bun:sqlite";`,
  `import { Orm, OrmDatabase, sqliteTable } from "drizzle-orm";`,
  `import { capsule, resource } from "@tinkered/core";`,
  ``,
  `export const db = capsule({`,
  `  label: "db",`,
  `  hooks: {`,
  `    async start({ next }) {`,
  `      await next();`,
  `      return new Database();`,
  `    },`,
  `  },`,
  `});`,
  `export const orm = capsule({`,
  `  label: "orm",`,
  `  hooks: {`,
  `    async start({ next }) {`,
  `      await next();`,
  `      return new Orm();`,
  `    },`,
  `  },`,
  `});`,
  `export const task = sqliteTable("task", {});`,
  `export const person = sqliteTable("Person", {});`,
  `type Turn = { db(): Promise<OrmDatabase>; next(): number };`,
  `declare const made: Turn;`,
  `export const turn = resource({ label: "turn", factory: () => made });`,
].join("\n");

const needing = [
  `import { operation, tag } from "@tinkered/core";`,
  `import { z } from "zod";`,
  ``,
  `const soon = (at: Date) => at.getTime() < Date.now();`,
  `const upper = (text: string) => text.toUpperCase();`,
  `let count = 0;`,
  `const say = tag<(text: string) => string>({ label: "say" });`,
  ``,
  `export const pure = operation({`,
  `  label: "need.nothing",`,
  `  input: z.string(),`,
  `  run: (_, { input }) => upper(new URL(input).host),`,
  `});`,
  `export const guard = operation({`,
  `  label: "need.guard",`,
  `  input: z.date(),`,
  `  run: (_, { input }) => soon(input),`,
  `});`,
  `export const tools = operation({`,
  `  label: "need.tools",`,
  `  run: async (_, { clock, log }) => log.info(String(clock.now())),`,
  `});`,
  `export const loose = operation({ label: "need.state", run: () => (count += 1) });`,
  `export const handed = operation({`,
  `  label: "need.given",`,
  `  depends: { say },`,
  `  run: ({ say }) => say("a"),`,
  `});`,
].join("\n");

/** Each way a run is not the same for one input: hidden state, time, or a function handed in. */
const impure = [
  `import { operation, tag } from "@tinkered/core";`,
  `import { z } from "zod";`,
  ``,
  `const cache = new Map<string, number>();`,
  `const hits = { n: 0 };`,
  `const seen: string[] = [];`,
  `const sizes = { small: 1, large: 2 };`,
  `const none: readonly string[] = [];`,
  `const next = /a/g;`,
  `const table = { a: () => 1, b: () => 2 };`,
  `const words = new Set(["a", "b"]);`,
  `const counter = () => {`,
  `  const own = { n: 0 };`,
  `  return { up: () => (own.n += 1) };`,
  `};`,
  `const count = counter();`,
  `const late = (at = Date.now()) => at;`,
  `const own = <T>(x: T) => {`,
  `  const out: T[] = [];`,
  `  const all = { push: () => out.push(x) };`,
  `  all.push();`,
  `  return out;`,
  `};`,
  `class Stamp {`,
  `  at = Date.now();`,
  `}`,
  `const say = tag<(text: string) => string>({ label: "say2" });`,
  ``,
  `const op = { input: z.enum(["a", "b"]) };`,
  `export const a = operation({ label: "im.cached", ...op, run: (_, { input }) => cache.get(input) });`,
  `export const b = operation({ label: "im.counted", ...op, run: () => (hits.n += 1) });`,
  `export const c = operation({ label: "im.listed", ...op, run: () => seen.length });`,
  `export const d = operation({ label: "im.stamped", ...op, run: () => new Stamp().at });`,
  `export const e = operation({ label: "im.picked", ...op, run: (_, { input }) => table[input]() });`,
  `export const f = operation({ label: "im.global", ...op, run: () => next.test("a") });`,
  `export const g = operation({ label: "im.closed", ...op, run: () => count.up() });`,
  `export const h = operation({ label: "im.late", ...op, run: () => late() });`,
  `export const i = operation({`,
  `  label: "im.passed",`,
  `  depends: { say },`,
  `  run: ({ say }) => ["a"].map(say),`,
  `});`,
  `export const j = operation({ label: "im.fixed", ...op, run: () => [sizes.small, none, words.has("a")] });`,
  `export const k = operation({ label: "im.own", ...op, run: (_, { input }) => own(input) });`,
].join("\n");

/** SQL texts, each with the tables it touches. */
const forms = {
  "with f as (select id from mail) update teams set name = 'a' where id in (select id from f)":
    "read:mail,set:teams.name",
  "with f as (select 1) delete from teams": "drop:teams",
  "delete from hit; insert into sent (id) values (1)": "drop:hit,put:sent",
  "select * from visits v, teams t where v.team = t.id": "read:teams,read:visits",
  "select * from visits v join teams t on v.team = t.id, person":
    "read:person,read:teams,read:visits",
  "truncate table visits, teams": "drop:teams,drop:visits",
  "update public.teams set name = 'a', size = 2": "set:teams.name,set:teams.size",
  "select extract(epoch from now()) from visits": "read:visits",
  "select value from json_each(?), tag": "read:tag",
  "select * from visits where a is not distinct from 'b'": "read:visits",
  "with mail as (select * from mail) select * from mail": "read:mail",
  "insert into tag (id) select id from mail where true on conflict (id) do update set a = 1, b = 2":
    "put:tag,read:mail",
  "select * from mail -- from hit": "read:mail",
  "select ' from hit ' from [Mail] where id = $from": "read:mail",
  "select * from mail for update of mail": "read:mail",
  "merge into teams t using visits v on t.id = v.team when matched then delete":
    "drop:teams,put:teams,read:visits,set:teams",
  "drop table if exists hit": "drop:hit",
  "alter table hit add column a": "set:hit",
  "call refresh_all()": "put:?,read:?",
  "pragma table_info(mail)": "",
};

const written = [
  `import { operation } from "@tinkered/core";`,
  ``,
  `import { db } from "./units";`,
  ``,
  ...Object.keys(forms).map(
    (sql, at) =>
      `export const f${at} = operation({ label: "form.n${at}", depends: { db }, run: ({ db }) => db.query(${JSON.stringify(sql)}).all() });`,
  ),
  `export const now = operation({`,
  `  label: "form.now",`,
  `  depends: { db },`,
  `  run: ({ db }) => db.query("select * from mail where at > unixepoch()").all(),`,
  `});`,
].join("\n");

const storing = [
  `import { operation } from "@tinkered/core";`,
  `import { z } from "zod";`,
  ``,
  `import { alias, sql } from "drizzle-orm";`,
  `import type { Orm } from "drizzle-orm";`,
  `import { db, orm, person, task, turn } from "./units";`,
  ``,
  `export const people = operation({`,
  `  label: "orm.people",`,
  `  depends: { orm },`,
  `  run: async ({ orm }) => {`,
  `    await orm.select().from(person);`,
  `    await orm.execute(sql\`delete from \${person}\`);`,
  `  },`,
  `});`,
  ``,
  `const parent = alias(task, "parent");`,
  `export const nested = operation({`,
  `  label: "orm.nested",`,
  `  depends: { orm },`,
  `  run: async ({ orm }) => {`,
  `    const recent = orm.select().from(person).as("recent");`,
  `    await orm.select().from(recent);`,
  `    await orm.select().from(parent);`,
  `  },`,
  `});`,
  `const save = (to: Orm) => to.insert(task).values({});`,
  `export const helped = operation({`,
  `  label: "orm.helped",`,
  `  depends: { orm },`,
  `  run: ({ orm }) => save(orm),`,
  `});`,
  ``,
  `const unread = "m.unread = 1";`,
  ``,
  `export const list = operation({`,
  `  label: "sql.list",`,
  `  depends: { db },`,
  `  run: ({ db }) =>`,
  `    db.query(\`with f as (select * from mail m where \${unread})`,
  `      select * from f join folder on folder.id = f.folder\`).all(),`,
  `});`,
  `export const flag = operation({`,
  `  label: "sql.flag",`,
  `  depends: { db },`,
  `  run: ({ db }) =>`,
  `    db.transaction(() => {`,
  `      db.query("update mail set unread = $on, seen = $at where id = $id").run({});`,
  `      db.run("delete from hit where id = ?", [1]);`,
  `    })(),`,
  `});`,
  `export const pick = operation({`,
  `  label: "sql.pick",`,
  `  input: z.boolean(),`,
  `  depends: { db },`,
  `  run: ({ db }, { input }) => {`,
  `    const step = input ? "insert into sent (id) values (1)" : "delete from sent";`,
  `    db.query(step).run();`,
  `  },`,
  `});`,
  `export const any = operation({`,
  `  label: "sql.any",`,
  `  input: z.string(),`,
  `  depends: { db },`,
  `  run: ({ db }, { input }) => db.query(input).all(),`,
  `});`,
  `export const page = operation({`,
  `  label: "sql.page",`,
  `  input: z.string(),`,
  `  depends: { db },`,
  `  run: ({ db }, { input }) => db.query(\`select * from mail \${input}\`).all(),`,
  `});`,
  `export const raw = operation({`,
  `  label: "orm.raw",`,
  `  input: z.string(),`,
  `  depends: { orm },`,
  `  run: ({ orm }, { input }) => orm.execute(sql\`update \${task} set status = \${input}\`),`,
  `});`,
  `export const lent = operation({`,
  `  label: "orm.lent",`,
  `  depends: { turn },`,
  `  run: async ({ turn }) => (await turn.db()).select().from(task),`,
  `});`,
  `export const taken = operation({`,
  `  label: "orm.taken",`,
  `  depends: { turn },`,
  `  run: ({ turn }) => turn.next(),`,
  `});`,
  `export const many = operation({`,
  `  label: "orm.many",`,
  `  depends: { orm },`,
  `  run: ({ orm }) => orm.query.task.findMany(),`,
  `});`,
  `export const move = operation({`,
  `  label: "orm.move",`,
  `  depends: { orm },`,
  `  run: async ({ orm }) => {`,
  `    await orm.select().from(task);`,
  `    await orm.update(task).set({ status: "done" });`,
  `    await orm.insert(task).values({});`,
  `  },`,
  `});`,
].join("\n");

const tagged = [
  `import { createScope, operation, tag } from "@tinkered/core";`,
  ``,
  `export const viewer = tag<string>({ label: "viewer" });`,
  `export const place = tag<string>({ label: "place" });`,
  `export const mine = operation({`,
  `  label: "tag.mine",`,
  `  depends: { viewer },`,
  `  run: ({ viewer }) => viewer,`,
  `});`,
  `export const where = operation({`,
  `  label: "tag.where",`,
  `  depends: { place },`,
  `  run: ({ place }) => place,`,
  `});`,
  `export const scope = createScope({ tags: [place("here")] });`,
  `export const flag = tag<string>({ label: "flag" });`,
  `export const flagged = operation({`,
  `  label: "tag.flagged",`,
  `  depends: { flag },`,
  `  run: ({ flag }) => flag,`,
  `});`,
  `export const serve = (name: string) => scope.createSession({ tags: [viewer(name)] });`,
].join("\n");

/** A tag bound under another name. */
const renamed = [
  `import { flag as which, scope } from "./tagged";`,
  ``,
  `export const open = (name: string) => scope.createSession({ tags: [which(name)] });`,
].join("\n");

const serving = [
  `import { operation, rpc } from "@tinkered/core";`,
  `import { parse } from "mail-parse";`,
  `import { z } from "zod";`,
  ``,
  `import { flag, helped, list } from "./storing";`,
  ``,
  `export const parts = operation({`,
  `  label: "mail.parts",`,
  `  input: z.string(),`,
  `  run: (_, { input }) => parse(input),`,
  `});`,
  `export const small = operation({`,
  `  label: "mail.small",`,
  `  input: z.string(),`,
  `  run: (_, { input }) => input.trim(),`,
  `});`,
  `export const text = operation({`,
  `  label: "mail.text",`,
  `  depends: { parts, small, list },`,
  `  run: ({ parts, small, list }) => [list.run(), small.run({ input: parts.run({ input: "a" }) })],`,
  `});`,
  `export const also = operation({`,
  `  label: "mail.also",`,
  `  depends: { flag, helped },`,
  `  run: ({ flag, helped }) => [flag.run(), helped.run()],`,
  `});`,
  `export const open = operation({`,
  `  label: "mail.open.do",`,
  `  output: z.string(),`,
  `  depends: { parts, small, text, list, flag, also, helped },`,
  `  run: ({ parts, small, text, list, flag, also, helped }) => {`,
  `    list.run();`,
  `    text.run();`,
  `    flag.run();`,
  `    also.run();`,
  `    void helped.run();`,
  `    return small.run({ input: parts.run({ input: "a" }) });`,
  `  },`,
  `});`,
  `export const api = rpc({ "mail.open": { input: z.void(), output: z.string() } });`,
].join("\n");

const cmd = [
  `import { createScope } from "@tinkered/core";`,
  ``,
  `import { api, open } from "../src/serving";`,
  ``,
  `createScope({ capsules: [api({ implement: { "mail.open": open } })] });`,
].join("\n");

const tsconfig = JSON.stringify({
  extends: at("base/tsconfig.json"),
  compilerOptions: { target: "esnext", module: "esnext", moduleResolution: "bundler" },
  include: ["src", "cmds"],
});

let lines: string[] = [];

beforeAll(() => {
  app = mkdtempSync(join(tmpdir(), "tinker-work-"));
  const files = {
    "tsconfig.json": tsconfig,
    "src/units.ts": units,
    "src/needing.ts": needing,
    "src/storing.ts": storing,
    "src/impure.ts": impure,
    "src/written.ts": written,
    "src/tagged.ts": tagged,
    "src/renamed.ts": renamed,
    "src/serving.ts": serving,
    "cmds/server.ts": cmd,
    ...shipped,
  };
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(app, path)), { recursive: true });
    writeFileSync(join(app, path), text);
  }
  for (const name of ["@tinkered", "zod"]) {
    symlinkSync(at(`node_modules/${name}`), join(app, "node_modules", name));
  }
}, 60_000);

// One graph per test, so a planted bug runs only the tests that reach it.
beforeEach(() => {
  lines = main(["graph", app], "/").out.split("\n");
}, 60_000);

afterAll(() => rmSync(app, { recursive: true, force: true }));

/** One part of an operation's line: `needs{await}`. */
const partOf = (label: string, name: string) =>
  lines
    .find((line) => line.startsWith(`${label} `))
    ?.split(" ")
    .find((part) => part.startsWith(`${name}{`));

test("a run that only makes a value from its input needs nothing, a helper's code included", () => {
  expect(partOf("need.nothing", "needs")).toBe("needs{}");
});

test.each([
  ["im.cached", "state"],
  ["im.counted", "state"],
  ["im.listed", "state"],
  ["im.stamped", "Date.now"],
  ["im.picked", "given"],
  ["im.global", "state"],
  ["im.closed", "state"],
  ["im.late", "Date.now"],
  ["im.passed", "given"],
  ["im.fixed", ""],
  ["im.own", ""],
])("what a run hides is a need: %s", (label, needs) => {
  expect(partOf(label, "needs")).toBe(`needs{${needs}}`);
});

test("SQL that reads the time is a need", () => {
  expect(partOf("form.now", "needs")).toBe("needs{bun:sqlite,sql.now}");
});

test("a tag bound under another name is a need too", () => {
  expect(partOf("tag.flagged", "needs")).toBe("needs{tag:flag}");
});

test.each(Object.values(forms).map((tables, at) => [at, tables] as const))(
  "the tables of SQL text %i",
  (at, tables) => {
    expect(partOf(`form.n${at}`, "tables")).toBe(`tables{${tables}}`);
  },
);

test("an alias is its table, a subquery is none, and a helper's statement is its caller's", () => {
  expect(partOf("orm.nested", "tables")).toBe("tables{read:person,read:task}");
  expect(partOf("orm.helped", "tables")).toBe("tables{put:task}");
});

test("a guard that reads the clock is a run that reads the clock", () => {
  expect(partOf("need.guard", "needs")).toBe("needs{Date.now}");
});

test("a tool the run takes, a wait, module state and a function handed in are needs", () => {
  expect(partOf("need.tools", "needs")).toBe("needs{await,clock,log}");
  expect(partOf("need.state", "needs")).toBe("needs{state}");
  expect(partOf("need.given", "needs")).toBe("needs{given}");
});

test("a tag a session gives a value is a need; one only the scope gives is none", () => {
  expect(partOf("tag.mine", "needs")).toBe("needs{tag:viewer}");
  expect(partOf("tag.where", "needs")).toBe("needs{}");
});

test("a package's work is a need, by the package's name", () => {
  expect(partOf("mail.parts", "needs")).toBe("needs{mail-parse}");
});

test("SQL text names its tables, with its const holes filled, and not a table a with makes", () => {
  expect(partOf("sql.list", "tables")).toBe("tables{read:folder,read:mail}");
});

test("a write names its columns when it sets them, inside a transaction too", () => {
  expect(partOf("sql.flag", "tables")).toBe("tables{drop:hit,set:mail.seen,set:mail.unread}");
});

test("a choice between two texts may do either; a text the code does not have is ?", () => {
  expect(partOf("sql.pick", "tables")).toBe("tables{drop:sent,put:sent}");
  expect(partOf("sql.any", "tables")).toBe("tables{put:?,read:?}");
});

test("a select with a part the code does not have may read any table; it writes none", () => {
  expect(partOf("sql.page", "tables")).toBe("tables{read:?,read:mail}");
});

test("drizzle's sql text names the table its const is made with, and a relational query is ?", () => {
  expect(partOf("orm.raw", "tables")).toBe("tables{set:task.status}");
  expect(partOf("orm.many", "tables")).toBe("tables{read:?}");
});

test("a method that hands on the database is no need; any other method of a dep is", () => {
  expect(partOf("orm.lent", "needs")).toBe("needs{await,drizzle-orm}");
  expect(partOf("orm.lent", "tables")).toBe("tables{read:task}");
  expect(partOf("orm.taken", "needs")).toBe("needs{given}");
});

test("a drizzle call names the table its const is made with", () => {
  expect(partOf("orm.move", "tables")).toBe("tables{put:task,read:task,set:task.status}");
});

test("one table has one name, however its const and the SQL text spell it", () => {
  expect(partOf("orm.people", "tables")).toBe("tables{drop:person,read:person}");
});

test("a served call that reaches the same heavy work from two operations has a twice line", () => {
  expect(lines.filter((line) => line.startsWith("twice "))).toEqual([
    "twice mail.open mail.parts by{mail.open.do,mail.text}",
    "twice mail.open sql.list by{mail.open.do,mail.text}",
  ]);
});
