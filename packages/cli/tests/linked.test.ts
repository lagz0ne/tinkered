import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterAll, expect, test } from "vitest";

import { graphOf, unitsOf } from "@/graph";
import { keptFindings, linkingOf, namedOf } from "@/linked";
import { withTypes } from "@/typed";

/** This package's folder: an app links its `node_modules`, with Core and zod. */
const at = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url));

const folders: string[] = [];

afterAll(() => {
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});

/** The types of Bun's database and of a sign-in package: only what the apps below call. */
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
    `interface Changes { set(values: object): Promise<void> }`,
    `interface Rows { from(table: { name: string }): Promise<object[]> }`,
    `export declare class OrmDatabase {`,
    `  update(table: { name: string }): Changes;`,
    `  select(): Rows;`,
    `}`,
  ].join("\n"),
  "node_modules/sign-in/package.json": `{ "name": "sign-in", "types": "index.d.ts" }`,
  "node_modules/sign-in/index.d.ts": [
    `export declare function signIn(options: { database: object }): { user(): string };`,
    `export declare function load(database: object): void;`,
  ].join("\n"),
};

const store = [
  `/// <reference types="bun-types" />`,
  `import { Database } from "bun:sqlite";`,
  `import { capsule } from "@tinkered/core";`,
  `import { load } from "sign-in";`,
  ``,
  `export const db = capsule({`,
  `  label: "db",`,
  `  hooks: {`,
  `    async start({ next }) {`,
  `      await next();`,
  `      const made = new Database();`,
  `      load(made);`,
  `      made.run("delete from mail where id = 0");`,
  `      return made;`,
  `    },`,
  `  },`,
  `});`,
].join("\n");

/** An operation of the app: its `const`, with the SQL it runs. */
const op = (name: string, sql: string, own = "export ") =>
  [
    `${own}const ${name} = operation({`,
    `  label: "mail.${name}",`,
    `  depends: { db },`,
    `  run: ({ db }) => db.query(${JSON.stringify(sql)}).all(),`,
    `});`,
  ].join("\n");

const mail = [
  `import { operation } from "@tinkered/core";`,
  ``,
  `import { db } from "./store";`,
  ``,
  op("titles", "select title from mail where seen = 0"),
  op("all", "select * from mail"),
  op("count", "select count(*) from mail"),
  op("tags", "select name from tag"),
  op("look", "update mail set seen = (select max(at) from mail where id = 1), at = 2 where id = 1"),
  op("drop", "delete from mail where id = 1"),
].join("\n");

const cmd = [
  `import { createScope, operation, rpc } from "@tinkered/core";`,
  `import { z } from "zod";`,
  ``,
  `const word = { input: z.string(), output: z.string() };`,
  `const say = operation({ label: "say", input: z.string(), run: (_, { input }) => input });`,
  `const log = operation({ label: "log", run: () => undefined });`,
  `const api = rpc({ "say.plain": word, "say.logged": word });`,
  `createScope({`,
  `  capsules: [api({ implement: { "say.plain": say, "say.logged": { run: say, onStart: log } } })],`,
  `});`,
].join("\n");

const tsconfig = JSON.stringify({
  extends: at("base/tsconfig.json"),
  compilerOptions: { target: "esnext", module: "esnext", moduleResolution: "bundler" },
  include: ["src", "cmds"],
});

/** An app with `more` files: what `tinker build` links in it. */
function written(more: Record<string, string> = {}) {
  const app = mkdtempSync(join(tmpdir(), "tinker-linked-"));
  folders.push(app);
  const files = {
    "tsconfig.json": tsconfig,
    "src/store.ts": store,
    "src/mail.ts": mail,
    "cmds/server.ts": cmd,
    ...shipped,
    ...more,
  };
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(app, path)), { recursive: true });
    writeFileSync(join(app, path), text);
  }
  for (const name of ["@tinkered", "zod"]) {
    symlinkSync(at(`node_modules/${name}`), join(app, "node_modules", name));
  }

  const { text, opened, servers, routes, keeps } = linkingOf(withTypes(app, unitsOf));
  const lines = text.split("\n");
  /** The tables an operation is listed with, in `keeps` or in `writes`. */
  const listed = (name: string) =>
    lines
      .find((line) => line.startsWith(`    [mail.${name}`))
      ?.match(/"[^"]+"/g)
      ?.map((word) => word.slice(1, -1));
  return { root: app, lines, listed, opened, servers, routes, keeps };
}

test("the file names each read with its tables, and the columns it may see that are set alone", () => {
  const { listed } = written();
  expect(listed("titles")).toEqual(["mail", "mail.seen"]);
  expect(listed("all")).toEqual(["mail", "mail.at", "mail.seen"]);
  expect(listed("count")).toEqual(["mail"]);
  expect(listed("tags")).toEqual(["tag"]);
});

test("a write is listed by the columns it sets, a nested query's own words left out", () => {
  const { listed } = written();
  expect(listed("look")).toEqual(["mail.at", "mail.seen"]);
  expect(listed("drop")).toEqual(["mail"]);
});

test("only an address with no hook around it takes the direct path", () => {
  const { lines, servers, routes, keeps } = written();
  expect(lines).toContain(`    "say.plain",`);
  expect(lines).not.toContain(`    "say.logged",`);
  expect({ servers, routes, keeps }).toEqual({ servers: ["cmds/server.ts"], routes: 1, keeps: 4 });
});

test("the file, line by line", () => {
  const one = [mail.slice(0, mail.indexOf("export const")), op("tags", "select name from tag")];
  const inside = op("hidden", "insert into mail values (1)", "").replaceAll("\n", "\n  ");
  const made = `export const made = () => {\n  ${inside}\n  return hidden;\n};`;
  const { lines } = written({
    "src/mail.ts": [...one, op("rename", "update tag set name = 1"), made].join("\n"),
  });

  expect(lines).toEqual([
    "// Written by `tinker build` from the code's graph (ADR 0220). The server has it inside.",
    `import { createScope as start } from "@tinkered/core";`,
    `import { shortcuts } from "@tinkered/core/linked";`,
    `import type { Linked } from "@tinkered/core/linked";`,
    "",
    `import * as mail from "../src/mail";`,
    `export * from "@tinkered/core";`,
    "",
    "/** Made at the call: by then each file above has run. */",
    "const linked = (): Linked => ({",
    "  routes: [",
    `    "say.plain",`,
    "  ],",
    "  keeps: [",
    `    [mail.tags, "tag", "tag.name"],`,
    "  ],",
    "  writes: [",
    `    [mail.rename, "tag.name"],`,
    "  ],",
    "});",
    "",
    "/** Core's own, with the shortcuts first. A scope with no capsule serves no call: it gets none. */",
    "export const createScope = ((options) =>",
    "  options?.capsules",
    "    ? start({ ...options, capsules: [shortcuts(linked()), options.capsules] })",
    "    : start(options)) as typeof start;",
    "",
    "// In full on each call:",
    "// - mail.hidden writes mail: give it a `const` of its own",
    "",
  ]);
});

test("a private operation is listed, and the bundle exports it for the file", () => {
  const { lines, listed, opened } = written({
    "src/mail.ts": `${mail}\n${op("hidden", "insert into mail values (1)", "")}`,
  });
  expect(listed("hidden")).toEqual(["mail"]);
  expect(listed("titles")).toEqual(["mail", "mail.seen"]);
  expect(opened).toEqual({ "src/mail.ts": ["hidden"] });
  expect(lines.filter((line) => line.startsWith("// -"))).toEqual([]);
});

test("a writer no top-level const holds keeps the reads of its table out, and says so", () => {
  const inside = op("hidden", "insert into mail values (1)", "").replaceAll("\n", "\n  ");

  const { lines, listed, opened } = written({
    "src/mail.ts": `${mail}\nexport const made = () => {\n  ${inside}\n  return hidden;\n};`,
  });
  expect(listed("titles")).toBeUndefined();
  expect(listed("tags")).toEqual(["tag"]);
  expect(opened).toEqual({});
  expect(lines).toContain("// - mail.hidden writes mail: give it a `const` of its own");
  expect(lines).toContain("// - mail.titles: a writer of mail, mail.seen is above");
});

test("a write outside an operation keeps the reads of its table out", () => {
  const { lines, listed } = written({
    "src/loose.ts": [
      `import type { Database } from "bun:sqlite";`,
      `export const wipe = (db: Database) => db.run("delete from tag");`,
    ].join("\n"),
  });
  expect(listed("tags")).toBeUndefined();
  expect(listed("titles")).toEqual(["mail", "mail.seen"]);
  expect(lines).toContain("// - src/loose.ts:2 writes tag: no operation");
});

test("a place that writes two tables names both", () => {
  const both = "with old as (delete from tag returning id) insert into mail select id from old";
  const { lines } = written({
    "src/loose.ts": [
      `import type { Database } from "bun:sqlite";`,
      `export const move = (db: Database) => db.run("${both}");`,
    ].join("\n"),
  });
  expect(lines).toContain("// - src/loose.ts:2 writes mail, tag: no operation");
});

test("a write as a capsule starts is no stray; one that runs later, or in another hook, is", () => {
  const db = `import { Database } from "bun:sqlite";`;
  const { lines } = written({
    "src/start.ts": [
      db,
      `const made = new Database();`,
      `export const hooks = {`,
      `  start: async () => {`,
      `    made.run("delete from a1");`,
      `    ["x"].forEach((word) => made.run("delete from a2", [word]));`,
      `    ["x"].map(function (word) { made.run("delete from a3", [word]); });`,
      `    made.transaction(() => made.run("delete from a4"))();`,
      `    setTimeout(() => made.run("delete from b1"), 9);`,
      `    return { clear: () => made.run("delete from b2") };`,
      `  },`,
      `  "stop": () => made.run("delete from b3"),`,
      `  close() { made.run("delete from b4"); },`,
      `};`,
    ].join("\n"),
    "src/again.ts": [
      db,
      `const made = new Database();`,
      `export const hooks = { start() { made.run("delete from a5"); } };`,
      `export const start = () => made.run("delete from b5");`,
      `made.run("delete from b6");`,
      `export const any = (table: string) => made.run("delete from " + table);`,
      `made.query("select id from a6").all();`,
    ].join("\n"),
  });

  expect(lines.filter((line) => line.endsWith(": no operation"))).toEqual([
    "// - src/again.ts:4 writes b5: no operation",
    "// - src/again.ts:5 writes b6: no operation",
    "// - src/again.ts:6 writes *: no operation",
    "// - src/start.ts:9 writes b1: no operation",
    "// - src/start.ts:10 writes b2: no operation",
    "// - src/start.ts:12 writes b3: no operation",
    "// - src/start.ts:13 writes b4: no operation",
  ]);
});

test("a package that keeps the database may write any table: no read is kept", () => {
  const { lines, listed } = written({
    "src/auth.ts": [
      `import type { Database } from "bun:sqlite";`,
      `import { signIn } from "sign-in";`,
      `export const auth = (db: Database) => signIn({ database: db });`,
    ].join("\n"),
  });
  expect(listed("titles")).toBeUndefined();
  expect(listed("tags")).toBeUndefined();
  expect(lines).toContain("// - sign-in at src/auth.ts:3 writes *: no operation");
});

test("a call of the language that is given the database writes nothing", () => {
  const { lines, listed } = written({
    "src/seen.ts": [
      `import type { Database } from "bun:sqlite";`,
      `export const kept = (db: Database) => Object.freeze({ db }).db;`,
    ].join("\n"),
  });
  expect(listed("titles")).toEqual(["mail", "mail.seen"]);
  expect(lines.filter((line) => line.includes("writes *"))).toEqual([]);
});

test("a trigger makes each write end every read", () => {
  const { listed } = written({
    "migrations/1.sql": "create trigger seen after update on mail begin delete from tag; end;",
  });
  expect(listed("look")).toEqual(["*", "mail.at", "mail.seen"]);
});

test("a cascade makes a change of the rows others refer to end every read", () => {
  const { listed } = written({
    "migrations/1.sql": `create table tag (id text references "mail" ("id") on delete cascade);`,
  });
  expect(listed("drop")).toEqual(["*", "mail"]);
});

test("a view reads tables of its own: a read of it ends with any write", () => {
  const { listed } = written({ "migrations/1.sql": "create view tag as select id from mail;" });
  expect(listed("tags")).toEqual(["*"]);
});

/** An operation that reads a table and hands a row to a package. */
const parsed = {
  "node_modules/mail-parse/package.json": `{ "name": "mail-parse", "types": "index.d.ts" }`,
  "node_modules/mail-parse/index.d.ts": `export declare function parse(rows: object): string;`,
  "src/mail.ts": [
    mail,
    `import { parse } from "mail-parse";`,
    `export const parsed = operation({`,
    `  label: "mail.parsed",`,
    `  depends: { db },`,
    `  run: ({ db }) => parse(db.query("select title from mail").all()),`,
    `});`,
  ].join("\n"),
};

/** A drizzle database over the `tag` table. */
const orm = {
  "src/orm.ts": [
    `import { capsule } from "@tinkered/core";`,
    `import { OrmDatabase, sqliteTable } from "drizzle-orm";`,
    ``,
    `export const tag = sqliteTable("tag", {});`,
    `export const orm = capsule({`,
    `  label: "orm",`,
    `  hooks: { start: async ({ next }) => (await next(), new OrmDatabase()) },`,
    `});`,
  ].join("\n"),
};

/** An operation on the drizzle database. */
const ormOp = (name: string, run: string) =>
  [
    `export const ${name} = operation({`,
    `  label: "mail.${name}",`,
    `  depends: { orm },`,
    `  run: ({ orm }) => ${run},`,
    `});`,
  ].join("\n");

test("a drizzle set ends each read of its table: SQL text may spell its column another way", () => {
  const { listed } = written({
    ...orm,
    "src/mail.ts": [
      mail,
      `import { orm, tag } from "./orm";`,
      ormOp("usedAt", "orm.update(tag).set({ usedAt: 1 })"),
      op("used", "select used_at from tag"),
    ].join("\n"),
  });
  expect(listed("usedAt")).toEqual(["tag"]);
  expect(listed("used,")).toEqual(["tag"]);
});

test("a read with no SQL text of its own may read each column of its table", () => {
  const { listed } = written({
    ...orm,
    "src/mail.ts": [
      mail,
      `import { orm, tag } from "./orm";`,
      ormOp("rows", "orm.select().from(tag)"),
      op("mark", "update tag set used = 1 where id = 1"),
    ].join("\n"),
  });
  expect(listed("rows")).toEqual(["tag", "tag.used"]);
  expect(listed("tags")).toEqual(["tag"]);
});

test("SQL in capitals names the same columns", () => {
  const { listed } = written({
    "src/mail.ts": `${mail}\n${op("loud", "SELECT SEEN FROM mail")}`,
  });
  expect(listed("loud")).toEqual(["mail", "mail.seen"]);
});

test("a write is listed only when it may end a kept read", () => {
  const { listed } = written({
    "src/mail.ts": `${mail}\n${op("note", "insert into diary values (1)")}`,
  });
  expect(listed("note")).toBeUndefined();
  expect(listed("drop")).toEqual(["mail"]);

  const writers = [mail.slice(0, mail.indexOf("export const")), op("drop", "delete from mail")];
  const alone = written({
    "src/mail.ts": writers.join("\n"),
    "migrations/1.sql": "create trigger seen after update on mail begin delete from tag; end;",
  });
  expect(alone.keeps).toBe(0);
  expect(alone.listed("drop")).toBeUndefined();
});

test("a write to a table the graph cannot name ends every read", () => {
  const { listed } = written({
    "src/mail.ts": [
      mail,
      `import { z } from "zod";`,
      `export const wipe = operation({`,
      `  label: "mail.wipe",`,
      `  input: z.string(),`,
      `  depends: { db },`,
      `  run: ({ db }, { input }) => db.run("delete from " + input),`,
      `});`,
    ].join("\n"),
  });
  expect(listed("wipe")).toEqual(["*"]);
  expect(listed("titles")).toEqual(["mail", "mail.seen"]);
});

test("an answer with no table is kept only when one call may ask for it twice", () => {
  const pure = (label: string, depends: string, run: string) =>
    `export const ${label} = operation({ label: "${label}", depends: { ${depends} }, run: ${run} });`;
  const { lines } = written({
    ...parsed,
    "tinker.json": JSON.stringify({ graph: { pure: { "mail-parse": "It only reads text." } } }),
    "src/open.ts": [
      `import { operation } from "@tinkered/core";`,
      `import { parse } from "mail-parse";`,
      pure("text", "", `() => parse({})`),
      pure("lone", "", `() => parse([])`),
      pure("left", "text", `({ text }) => text.run()`),
      pure("right", "text", `({ text }) => text.run()`),
      pure(
        "open",
        "left, right, lone",
        `({ left, right, lone }) => [left.run(), right.run(), lone.run()].join()`,
      ),
    ].join("\n"),
    "cmds/server.ts": [
      `import { createScope, rpc } from "@tinkered/core";`,
      `import { z } from "zod";`,
      `import { open } from "../src/open";`,
      `const api = rpc({ open: { output: z.string() } });`,
      `createScope({ capsules: [api({ implement: { open } })] });`,
    ].join("\n"),
  });
  expect(lines.filter((line) => line.startsWith("    [open."))).toEqual(["    [open.text],"]);
});

test("a package may write: its answer is kept only when tinker.json names it as pure", () => {
  const unnamed = written(parsed);
  expect(unnamed.listed("parsed")).toBeUndefined();
  expect(unnamed.listed("titles")).toEqual(["mail", "mail.seen"]);
  expect(unnamed.lines).toContain(
    "// - mail.parsed: mail-parse may write; if not, name it in `graph.pure` of tinker.json",
  );

  const twice = parsed["src/mail.ts"].replace(
    /export const parsed[^]*/,
    (text) => `${text}\n${text.replaceAll("parsed", "again")}`,
  );
  expect(written({ ...parsed, "src/mail.ts": twice }).lines).toContain(
    "// - mail.again, mail.parsed: mail-parse may write; if not, name it in `graph.pure` of tinker.json",
  );

  const named = written({
    ...parsed,
    "tinker.json": JSON.stringify({ graph: { pure: { "mail-parse": "It only reads text." } } }),
  });
  expect(named.listed("parsed")).toEqual(["mail"]);
});

test("a read whose SQL asks for the time is not kept", () => {
  const { listed } = written({
    "src/mail.ts": `${mail}\n${op("late", "select id from mail where at > unixepoch()")}`,
  });
  expect(listed("late")).toBeUndefined();
  expect(listed("titles")).toEqual(["mail", "mail.seen"]);
});

test("the tests prove the same lists, by the operations' labels", () => {
  const app = written();
  const { keeps, writes } = withTypes(app.root, (typed) => namedOf(graphOf(typed)));

  expect(keeps).toMatchObject({ "mail.count": ["mail"], "mail.tags": ["tag"] });
  expect(writes).toMatchObject({ "mail.drop": ["mail"], "mail.look": ["mail.at", "mail.seen"] });
});

test("a natural join names no column: each column of its tables counts", () => {
  const { listed } = written({
    "src/mail.ts": `${mail}\n${op("both", "select id from mail natural join tag")}`,
  });
  expect(listed("both")).toEqual(["mail", "mail.at", "mail.seen", "tag"]);
});

test("a read no top-level const holds runs in full, and the file says so", () => {
  const inside = op("inner", "select name from tag", "").replaceAll("\n", "\n  ");
  const { lines, listed } = written({
    "src/mail.ts": `${mail}\nexport const made = () => {\n  ${inside}\n  return inner;\n};`,
  });

  expect(listed("inner")).toBeUndefined();
  expect(lines).toContain("// - mail.inner: give it a `const` of its own");
});

test("a kept answer that changed is one finding, with its first test and what ends it", () => {
  const app = written();
  const ops = withTypes(app.root, (typed) => graphOf(typed).ops);
  const lineOf = (label: string) => ops.find((each) => each.label === label)?.line;
  const keeps = { "mail.tags": ["mail", "tag"], "mail.all": [], "mail.count": ["mail"] };
  const lines = ["mail.tags\tb.test.ts:2", "mail.tags\ta.test.ts:1", "mail.all", "", "gone\tx:1"];

  const why = "its answer changed, and no operation wrote what it reads";
  const found = keptFindings(lines, ops, { keeps, writes: {} });
  expect(found).toEqual([
    {
      path: "src/mail.ts",
      line: lineOf("mail.all"),
      rule: "tinker/kept",
      what: `mail.all: ${why} (no test's call). \`tinker build\` keeps it for good`,
    },
    {
      path: "src/mail.ts",
      line: lineOf("mail.tags"),
      rule: "tinker/kept",
      what: `mail.tags: ${why} (a.test.ts:1). \`tinker build\` keeps it until mail or tag is written`,
    },
  ]);
});
