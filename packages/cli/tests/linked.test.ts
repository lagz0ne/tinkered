import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterAll, expect, test } from "vitest";

import { main } from "@/index";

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
    `export declare class OrmDatabase { update(table: { name: string }): Changes }`,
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

/** An app that asks for the file, with `more` files; the lines `--write` puts in the file. */
function written(more: Record<string, string> = {}) {
  const app = mkdtempSync(join(tmpdir(), "tinker-linked-"));
  folders.push(app);
  const files = {
    "tsconfig.json": tsconfig,
    "tinker.linked.ts": "",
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

  main(["graph", app, "--write"], "/");
  const lines = readFileSync(join(app, "tinker.linked.ts"), "utf8").split("\n");
  /** The tables an operation is listed with, in `reads` or in `writes`. */
  const listed = (name: string) =>
    lines
      .find((line) => line.startsWith(`    [mail.${name}`))
      ?.match(/"[^"]+"/g)
      ?.map((word) => word.slice(1, -1));
  return { lines, listed };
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
  const { lines } = written();
  expect(lines).toContain(`    "say.plain",`);
  expect(lines).not.toContain(`    "say.logged",`);
});

test("a writer the file cannot import keeps the reads of its table out, and says so", () => {
  const { lines, listed } = written({
    "src/mail.ts": `${mail}\n${op("hidden", "insert into mail values (1)", "")}`,
  });
  expect(listed("titles")).toBeUndefined();
  expect(listed("tags")).toEqual(["tag"]);
  expect(lines).toContain("// - mail.hidden writes mail: export it");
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

test("a check finds a file that is not what the graph gives", { timeout: 60_000 }, () => {
  const app = mkdtempSync(join(tmpdir(), "tinker-linked-"));
  folders.push(app);
  symlinkSync(at("node_modules"), join(app, "node_modules"));
  mkdirSync(join(app, "src"));
  const files = {
    "package.json": JSON.stringify({ name: "app", private: true, type: "module" }),
    "tsconfig.json": tsconfig,
    "vite.config.ts": [
      `import { defineConfig } from "vite-plus";`,
      ``,
      `import { gates } from "${at("src/config.ts")}";`,
      ``,
      `export default defineConfig({`,
      `  lint: {`,
      `    ignorePatterns: ["node_modules/**"],`,
      `    options: { typeAware: true },`,
      `    overrides: [{ files: ["src/**"], rules: gates }],`,
      `  },`,
      `});`,
    ].join("\n"),
    "src/say.ts": [
      `import { operation } from "@tinkered/core";`,
      ``,
      `export const say = operation({ label: "say", run: () => "a" });`,
    ].join("\n"),
    "tinker.linked.ts": "",
  };
  for (const [path, text] of Object.entries(files)) writeFileSync(join(app, path), text);

  main(["graph", app, "--write"], "/");
  const clean = main(["check", app], "/");
  expect(clean.err).toBe("");
  expect(clean.out).not.toContain("tinker/linked");

  writeFileSync(join(app, "tinker.linked.ts"), "export const linked = {};\n");
  expect(main(["check", app], "/").out).toContain("tinker.linked.ts:1 tinker/linked");
});

test("a drizzle set ends each read of its table: SQL text may spell its column another way", () => {
  const { listed } = written({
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
    "src/mail.ts": [
      mail,
      `import { orm, tag } from "./orm";`,
      `export const usedAt = operation({`,
      `  label: "mail.usedAt",`,
      `  depends: { orm },`,
      `  run: ({ orm }) => orm.update(tag).set({ usedAt: 1 }),`,
      `});`,
      op("used", "select used_at from tag"),
    ].join("\n"),
  });
  expect(listed("usedAt")).toEqual(["tag"]);
  expect(listed("used,")).toEqual(["tag"]);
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

test("a package may write: its answer is kept only when tinker.json names it as pure", () => {
  const unnamed = written(parsed);
  expect(unnamed.listed("parsed")).toBeUndefined();
  expect(unnamed.listed("titles")).toEqual(["mail", "mail.seen"]);
  expect(unnamed.lines).toContain(
    "// - mail.parsed: mail-parse may write; if not, name it in `graph.pure` of tinker.json",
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
