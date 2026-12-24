import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { main } from "@/index";

/**
 * One way to write a run, and what its line must say in `needs{}` or `tables{}`. `go` is the code
 * of the run, which has `db`, `orm` and its `input`. `beside` is code of its module, and `other`
 * code of another one, that it has as `other`. `depends` are more deps of the operation.
 */
export type Work = {
  go: string;
  beside?: string;
  other?: string;
  depends?: string;
  needs?: string;
  tables?: string;
};

/** This package's folder: an app links its `node_modules`, with Core and zod. */
const at = (path: string) => fileURLToPath(new URL(`../../${path}`, import.meta.url));

/** The types of Bun's database, of drizzle and of a mail parser: only what the app below calls. */
export const shipped = {
  "node_modules/bun-types/package.json": `{ "name": "bun-types", "types": "sqlite.d.ts" }`,
  "node_modules/bun-types/sqlite.d.ts": [
    `/// <reference path="./sql.d.ts" />`,
    `/// <reference path="./bun.d.ts" />`,
    `declare module "bun:sqlite" {`,
    `  export class Statement { all(values?: object): unknown[]; run(values?: object): void }`,
    `  export class Database {`,
    `    query(sql: string): Statement;`,
    `    prepare(sql: string): Statement;`,
    `    exec(sql: string): void;`,
    `    serialize(): Uint8Array;`,
    `    close(): void;`,
    `    run(sql: string, values?: unknown[]): void;`,
    `    transaction(run: () => void): () => void;`,
    `  }`,
    `}`,
  ].join("\n"),
  "node_modules/bun-types/bun.d.ts": `declare module "bun" { export function openInEditor(path: string): void }`,
  "node_modules/bun-types/sql.d.ts": [
    `declare module "bun" {`,
    `  export interface SQL { (text: TemplateStringsArray, ...values: unknown[]): Promise<unknown[]> }`,
    `  export class SQL {`,
    `    unsafe(text: string, values?: unknown[]): Promise<unknown[]>;`,
    `    file(path: string): Promise<unknown[]>;`,
    `    close(): Promise<void>;`,
    `  }`,
    `}`,
  ].join("\n"),
  "node_modules/drizzle-orm/package.json": `{ "name": "drizzle-orm", "types": "index.d.ts" }`,
  "node_modules/drizzle-orm/index.d.ts": [
    `export declare function sqliteTable(name: string, columns: object): { name: string };`,
    `type Table = ReturnType<typeof sqliteTable>;`,
    `interface Rows extends Promise<object[]> {`,
    `  where(on: object): Rows;`,
    `  as(name: string): Table;`,
    `  leftJoin(table: Table, on: object): Rows;`,
    `  innerJoinLateral(table: Table, on: object): Rows;`,
    `}`,
    `export declare function alias(table: Table, name: string): Table;`,
    `interface View { existing(): Table; as(build: (from: Orm) => Rows): Table }`,
    `export declare function pgView(name: string): View;`,
    `interface Query { findMany(on?: object): Promise<object[]>; findFirst(): Promise<object> }`,
    `export declare class SQL { as(name: string): SQL }`,
    `export declare function sql(text: TemplateStringsArray, ...values: unknown[]): SQL;`,
    `export declare namespace sql { function raw(text: string): SQL }`,
    `interface Changes { set(values: object): Rows }`,
    `export declare class Orm {`,
    `  select(): { from(table: Table): Rows };`,
    `  insert(table: Table): { values(row: object): Rows };`,
    `  update(table: Table): Changes;`,
    `  delete(table: Table): Rows;`,
    `  execute(text: SQL | string): Promise<object[]>;`,
    `  $count(table: Table): Promise<number>;`,
    `  refresh(name: string): Promise<void>;`,
    `  transaction<T>(run: (tx: Orm) => Promise<T>): Promise<T>;`,
    `  query: { task: Query };`,
    `}`,
    `export declare class OrmDatabase extends Orm {}`,
  ].join("\n"),
  "node_modules/mail-parse/package.json": `{ "name": "mail-parse", "types": "index.d.ts" }`,
  "node_modules/mail-parse/index.d.ts": `export declare function parse(raw: string): string;`,
};

export const units = [
  `/// <reference types="bun-types" />`,
  `import { Database } from "bun:sqlite";`,
  `import { OrmDatabase, sqliteTable } from "drizzle-orm";`,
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
  `      return new OrmDatabase();`,
  `    },`,
  `  },`,
  `});`,
  `export const task = sqliteTable("task", {});`,
  `export const person = sqliteTable("Person", {});`,
  `type Turn = { db(): Promise<OrmDatabase>; next(): number };`,
  `declare const made: Turn;`,
  `export const turn = resource({ label: "turn", factory: () => made });`,
].join("\n");

const tsconfig = JSON.stringify({
  extends: at("base/tsconfig.json"),
  compilerOptions: { target: "esnext", module: "esnext", moduleResolution: "bundler" },
  include: ["src"],
});

const headOf = (name: string) =>
  [
    `import { operation, tag } from "@tinkered/core";`,
    `import { alias, sql } from "drizzle-orm";`,
    `import { z } from "zod";`,
    ``,
    `import * as other from "./${name}.other";`,
    `import { db, orm, person, task } from "./units";`,
    ``,
    `const input = z.object({ text: z.string(), n: z.number(), key: z.enum(["a", "b"]) });`,
    ``,
  ].join("\n");

/** The module of a form, and the other one beside it. */
const modulesOf = ([name, work]: [string, Work]) => ({
  [`src/${name}.ts`]: [
    headOf(name),
    work.beside ?? "",
    `export const go = operation({`,
    `  label: "${name}.go",`,
    `  input,`,
    `  depends: { db, orm, ${work.depends ?? ""} },`,
    `  run: ({ db, orm, ...ownDeps }, { input }) => { ${work.go} },`,
    `});`,
  ].join("\n"),
  [`src/${name}.other.ts`]: work.other ?? "export {};",
});

/** The lines of one app with these forms. Each test reads its own app. */
function graphOf(works: Record<string, Work>) {
  const folder = mkdtempSync(join(tmpdir(), "tinker-works-"));
  const files: Record<string, string> = {
    ...shipped,
    "tsconfig.json": tsconfig,
    "src/units.ts": units,
  };
  for (const each of Object.entries(works)) Object.assign(files, modulesOf(each));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), text);
  }
  for (const name of ["@tinkered", "zod"]) {
    symlinkSync(at(`node_modules/${name}`), join(folder, "node_modules", name));
  }

  const { out } = main(["graph", folder], "/");
  rmSync(folder, { recursive: true });
  return out.split("\n");
}

/** What the line of each form says in the parts that the form names. */
export function saidOf(works: Record<string, Work>) {
  const lines = graphOf(works);
  return Object.entries(works).map(([name, work]) => {
    const parts = lines.find((line) => line.startsWith(`${name}.go `))?.split(" ") ?? [];
    const said = (key: string) =>
      parts.find((part) => part.startsWith(`${key}{`))?.slice(key.length + 1, -1);
    return {
      name,
      ...(work.needs === undefined ? {} : { needs: said("needs") }),
      ...(work.tables === undefined ? {} : { tables: said("tables") }),
    };
  });
}

/** What `saidOf` must give. */
export const wanted = (works: Record<string, Work>) =>
  Object.entries(works).map(([name, { needs, tables }]) => ({
    name,
    ...(needs === undefined ? {} : { needs }),
    ...(tables === undefined ? {} : { tables }),
  }));
