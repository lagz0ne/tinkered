import { expect, test } from "vitest";

import { saidOf, wanted } from "./forms/works";
import type { Work } from "./forms/works";

const statements: Record<string, Work> = {
  lite_query: { go: `return db.query("delete from hit");`, tables: `drop:hit` },
  lite_run: { go: `return db.run("delete from hit");`, tables: `drop:hit` },
  lite_exec: { go: `return db.exec("delete from hit");`, tables: `drop:hit` },
  lite_prepare: { go: `return db.prepare("delete from hit");`, tables: `drop:hit` },
  liteTransaction: {
    go: `db.transaction(() => { db.run('delete from hit'); })(); return 1;`,
    tables: `drop:hit`,
  },
  liteClose: { go: `return db.close();`, tables: `` },
  liteOdd: { go: `return db.serialize();`, tables: `put:?,read:?` },
  liteMany: { go: `return db['query']('select 1');`, tables: `put:?,read:?` },
  eitherText: {
    go: `return db.query(input.n ? 'select * from hit' : 'select * from mail').all();`,
    tables: `read:hit,read:mail`,
  },
  eitherConst: {
    go: `const text = input.n ? 'select * from hit' : 'select * from mail'; return db.query(text).all();`,
    tables: `read:hit,read:mail`,
  },
  eitherOpen: {
    go: `return db.query(input.n ? 'select * from hit' : input.text).all();`,
    tables: `put:?,read:?`,
  },
  ofConst: {
    go: `return db.query(list).all();`,
    beside: `const list = 'select * from mail';`,
    tables: `read:mail`,
  },
  ofOther: {
    go: `return db.query(other.list).all();`,
    other: `export const list = 'select * from mail';`,
    tables: `put:?,read:?`,
  },
  ofHelper: {
    go: `return read(db);`,
    beside: `const read = (from: import('bun:sqlite').Database) => from.query('select * from mail').all();`,
    tables: `read:mail`,
  },
  holeConst: {
    go: "return db.query(`select * from ${name}`).all();",
    beside: `const name = 'mail';`,
    tables: `read:mail`,
  },
  holeDeep: {
    go: "return db.query(`select * from mail ${more}`).all();",
    beside: "const last = 'hit'; const more = `join ${last} on true`;",
    tables: `read:hit,read:mail`,
  },
  holeWord: { go: "return db.query(`select ${input.key} from mail`).all();", tables: `read:mail` },
  holeAny: {
    go: "return db.query(`select ${input.text} from mail`).all();",
    tables: `read:?,read:mail`,
  },
  holeWith: {
    go: "return db.query(`with x as (select 1) select * from mail ${input.text}`).all();",
    tables: `read:?,read:mail`,
  },
  holeWrite: {
    go: "return db.query(`update mail set seen = 1 ${input.text}`).all();",
    tables: `put:?,read:?,set:mail.seen`,
  },
  holeInsert: {
    go: "return db.query(`insert into mail values (${input.text})`).all();",
    tables: `put:?,put:mail,read:?`,
  },
  holeDelete: {
    go: "return db.query(`delete from mail ${input.text}`).all();",
    tables: `drop:mail,put:?,read:?`,
  },
  holeSpaced: {
    go: "return db.query(`  select * from mail ${input.text}`).all();",
    tables: `read:?,read:mail`,
  },
  holeNumber: {
    go: "return db.query(`select * from mail limit ${input.n}`).all();",
    tables: `read:?,read:mail`,
  },
  from: { go: `return orm.select().from(task);`, tables: `read:task` },
  fromTwo: {
    go: `return orm.select().from(task).where(orm.select().from(person));`,
    tables: `read:person,read:task`,
  },
  insert: { go: `return orm.insert(task).values({ a: 1 });`, tables: `put:task` },
  update: { go: `return orm.update(task).set({ a: 1, b: 2 });`, tables: `set:task.a,set:task.b` },
  updateQuoted: { go: `return orm.update(task).set({ 'a-b': 1 });`, tables: `set:task.a-b` },
  updateSpread: {
    go: `return orm.update(task).set({ a: 1, ...input });`,
    tables: `set:task.?,set:task.a`,
  },
  updateAny: { go: `return orm.update(task).set(input);`, tables: `set:task.?` },
  updateNone: { go: `return orm.update(task);`, tables: `set:task.?` },
  updateShort: { go: `const a = 1; return orm.update(task).set({ a });`, tables: `set:task.a` },
  remove: { go: `return orm.delete(task);`, tables: `drop:task` },
  relational: { go: `return orm.query.task.findMany();`, tables: `read:?` },
  ofAlias: { go: `return orm.select().from(alias(task, 'parent'));`, tables: `read:task` },
  ofAliasTwo: {
    go: `return orm.select().from(second);`,
    beside: `const first = alias(task, 'a'); const second = alias(first, 'b');`,
    tables: `read:task`,
  },
  ofModule: {
    go: `return orm.select().from(other.hit);`,
    other: `import { sqliteTable } from 'drizzle-orm'; export const hit = sqliteTable('Hit', {});`,
    tables: `read:hit`,
  },
  ofText: {
    go: `return orm.select().from(hit);`,
    beside: "import { sqliteTable } from 'drizzle-orm'; const hit = sqliteTable(`hit`, {});",
    tables: `read:hit`,
  },
  ofParameter: {
    go: `return list(task);`,
    beside: `import type { OrmDatabase } from 'drizzle-orm'; declare const from: OrmDatabase; const list = (table: typeof task) => from.select().from(table);`,
    tables: `read:?`,
  },
  ofTyped: {
    go: `return orm.select().from(hit);`,
    beside: `declare const hit: { name: string; _: { name: 'Hit' } };`,
    tables: `read:hit`,
  },
  ofTypedOpen: {
    go: `return orm.select().from(hit);`,
    beside: `declare const hit: { name: string; _: { name: string } };`,
    tables: `read:?`,
  },
  named: {
    go: `const recent = orm.select().from(task).as('recent'); return orm.select().from(recent);`,
    tables: `read:task`,
  },
  notDrizzle: {
    go: `return list.from(task);`,
    beside: `const list = { from: (_: object) => 1 };`,
    tables: ``,
  },
  transacted: {
    go: `return orm.transaction(async (tx) => { await tx.insert(task).values({}); });`,
    tables: `put:task`,
  },
  sqlText: { go: "return orm.execute(sql`delete from ${task}`);", tables: `drop:task` },
  sqlPlain: { go: "return orm.execute(sql`delete from hit`);", tables: `drop:hit` },
  sqlValue: {
    go: "return orm.execute(sql`update ${task} set a = ${input.n}`);",
    tables: `set:task.a`,
  },
  sqlRaw: { go: `return orm.execute(sql.raw('delete from hit'));`, tables: `drop:hit` },
  sqlString: { go: `return orm.execute('delete from hit');`, tables: `drop:hit` },
  sqlConst: {
    go: `return orm.execute(wipe);`,
    beside: "const wipe = sql`delete from hit`;",
    tables: `drop:hit`,
  },
  sqlOther: {
    go: `return orm.execute(other.wipe);`,
    other: "import { sql } from 'drizzle-orm'; export const wipe = sql`delete from hit`;",
    tables: `drop:hit`,
  },
  sqlHanded: {
    go: "return wipe(sql`select 1`);",
    beside: `import type { OrmDatabase, SQL } from 'drizzle-orm'; declare const from: OrmDatabase; const wipe = (text: SQL) => from.execute(text);`,
    tables: `put:?,read:?`,
  },
  sqlNone: { go: `return orm.execute();`, tables: `` },
  sqlNotTag: {
    go: "return word`delete from hit`;",
    beside: `const word = (text: TemplateStringsArray) => text[0];`,
    tables: ``,
  },
  sqlNow: {
    go: "return orm.select().from(task).where(sql`at > now()`);",
    tables: `read:task`,
    needs: `drizzle-orm,sql.now`,
  },
  sqlNowHole: {
    go: "return orm.select().from(task).where(sql`at > now() - ${input.n}`);",
    tables: `read:task`,
    needs: `drizzle-orm,sql.now`,
  },
  sqlNowRaw: {
    go: `return orm.select().from(task).where(sql.raw('at > now()'));`,
    tables: `read:task`,
    needs: `drizzle-orm,sql.now`,
  },
  sqlNowConst: {
    go: `return orm.select().from(task).where(soon);`,
    beside: "const soon = sql`at > now()`;",
    tables: `read:task`,
    needs: `drizzle-orm,sql.now`,
  },
  sqlNowSent: {
    go: `return orm.execute('select now()');`,
    tables: ``,
    needs: `drizzle-orm,sql.now`,
  },
  sqlNowNot: {
    go: "return orm.select().from(task).where(word`now()`);",
    beside: `const word = (text: TemplateStringsArray) => ({ text });`,
    tables: `read:task`,
    needs: `drizzle-orm`,
  },
  sqlNoTime: {
    go: "return orm.select().from(task).where(sql`at > ${input.n}`);",
    tables: `read:task`,
    needs: `drizzle-orm`,
  },
  taken: { go: `const { query } = db; return query('delete from hit');`, tables: `put:?,read:?` },
  bound: { go: `return db.query.bind(db)('delete from hit');`, tables: `put:?,read:?` },
  handed: { go: `return ['delete from hit'].map(db.query);`, tables: `put:?,read:?` },
  heldConst: {
    go: `return kept.all();`,
    beside: `declare const from: import('bun:sqlite').Database; const kept = from.query('select * from mail');`,
    tables: `read:mail`,
  },
  heldMember: {
    go: `return kept.list.all();`,
    beside: `declare const from: import('bun:sqlite').Database; const kept = { list: from.query('select * from mail'), wipe: from.query('delete from mail') };`,
    tables: `read:mail`,
  },
  heldDeclared: {
    go: `return kept.list.all();`,
    beside: `declare const kept: { list: import('bun:sqlite').Statement };`,
    tables: `put:?,read:?`,
  },
  heldText: {
    go: `return db.query(kept.list).all();`,
    beside: `const kept = { list: 'select * from mail', wipe: 'delete from mail' };`,
    tables: `put:?,read:?`,
  },
  table: { go: `return task.name;`, tables: `` },
  handedPackage: {
    go: `return parse(input.text);`,
    beside: `import { parse } from 'mail-parse';`,
    tables: ``,
  },
};

const pg = `declare const pg: import("bun").SQL;`;

const others: Record<string, Work> = {
  bunTag: { go: `return pg\`select * from hit\`;`, beside: pg, tables: `read:hit` },
  bunUnsafe: { go: `return pg.unsafe("delete from hit");`, beside: pg, tables: `drop:hit` },
  bunFile: { go: `return pg.file("a.sql");`, beside: pg, tables: `put:?,read:?` },
  bunClose: { go: `return pg.close();`, beside: pg, tables: `` },
  joined: {
    go: `return orm.select().from(task).leftJoin(person, {});`,
    tables: `read:person,read:task`,
  },
  joinedLateral: {
    go: `return orm.select().from(task).innerJoinLateral(person, {});`,
    tables: `read:person,read:task`,
  },
  counted: { go: `return orm.$count(task);`, tables: `read:task` },
  first: { go: `return orm.query.task.findFirst();`, tables: `read:?` },
  named: {
    go: `const some = orm.select().from(task).as("some"); return orm.select().from(some);`,
    tables: `read:task`,
  },
  namedView: {
    go: `return orm.select().from(view);`,
    beside: `import { pgView } from "drizzle-orm"; const view = pgView("some").as((from) => from.select().from(task));`,
    tables: `read:task`,
  },
  madeName: {
    go: `return orm.select().from(made);`,
    beside: `import { sqliteTable } from "drizzle-orm"; declare const name: string; const made = sqliteTable(name, {});`,
    tables: `read:?`,
  },
  madeWithTime: {
    go: `return orm.select().from(made);`,
    beside: `import { sqliteTable } from "drizzle-orm"; const made = sqliteTable("made", { at: sql\`now()\` });`,
    tables: `read:made`,
    needs: `drizzle-orm`,
  },
  textOfAnother: { go: `return input.text.includes("now()");`, tables: ``, needs: `` },
  orderOfTwo: {
    go: `const order = input.n ? "order by at" : "limit 1"; return db.query(\`select * from hit \${order}\`).all();`,
    tables: `read:?,read:hit`,
  },
  columnOfTwo: {
    go: `return db.query(\`select * from hit order by \${input.key}\`).all();`,
    tables: `read:hit`,
  },
  openPragma: { go: `return db.exec(\`pragma \${input.text}\`);`, tables: `put:?,read:?` },
  openTable: {
    go: `return db.exec(\`create table copy as select \${input.text}\`);`,
    tables: `put:?,read:?`,
  },
};

test.each([
  ["the tables of a statement, however the code gives it to the database", statements],
  ["the tables of a query, by each way that Bun and drizzle have to name one", others],
])("%s", { timeout: 60_000 }, (_, works) => {
  const said = saidOf(works);

  expect(said).toEqual(wanted(works));
});
