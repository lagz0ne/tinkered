import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { afterAll, expect, test } from "vitest";

import { schemaOf } from "@/graph/schema";

// What a schema makes the database do by itself (ADR 0218), from the text of the app's files.

const folders: string[] = [];

afterAll(() => {
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});

/** An app with these files: what its schema does by itself, as plain values. */
function schemaIn(files: Record<string, string>) {
  const app = mkdtempSync(join(tmpdir(), "tinker-schema-"));
  folders.push(app);
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(app, path)), { recursive: true });
    writeFileSync(join(app, path), text);
  }

  symlinkSync(join(app, "nowhere"), join(app, "gone.sql"));
  const { triggers, parents, views } = schemaOf(app);
  return { triggers, parents: Object.fromEntries(parents), views: Object.fromEntries(views) };
}

const none = { triggers: [], parents: {}, views: {} };

test("a table others refer to with a cascade is a parent, by its plain name", () => {
  const parentIn = (rule: string) => Object.keys(schemaIn({ "a.sql": rule }).parents);
  const cascades = [
    `a text references mail (id) on delete cascade`,
    `a text references "Mail" ("id") ON DELETE CASCADE`,
    "a text references `mail`(id)\n  on update  cascade",
    `a text references 'mail' (id) on delete set null`,
    `a text references mail (id) match full on delete set  default`,
  ];
  for (const rule of cascades) expect(parentIn(rule)).toEqual(["mail"]);

  const others = [
    `a text references mail (id)`,
    `a text references mail (id) on delete restrict`,
    `a text references mail (id), b text on delete cascade`,
    `a text references mail (id); on delete cascade`,
    `a text xreferences mail (id) on delete cascade`,
  ];
  for (const rule of others) expect(parentIn(rule)).toEqual([]);
});

test("a drizzle cascade names no table: it counts for each", () => {
  const rules = [`onDelete: "cascade"`, `onUpdate:'set null'`, `onDelete: "set default"`];
  for (const rule of rules) {
    expect(schemaIn({ "src/a.ts": `x.references(() => mail.id, { ${rule} })` })).toEqual({
      ...none,
      parents: { "*": "src/a.ts" },
    });
  }

  expect(
    schemaIn({ "src/a.ts": `x.references(() => mail.id, { onDelete: "no action" })` }),
  ).toEqual(none);
});

test("each view is known by its name, from SQL or from drizzle", () => {
  const text = [
    `create view one as select 1;`,
    `create or replace view "Two" as select 1;`,
    `CREATE TEMP VIEW IF NOT EXISTS three as select 1;`,
    `create temporary view four as select 1;`,
    `create  materialized  view  if  not  exists  \`five\` as select 1;`,
    `create table six (view text);`,
  ].join("\n");

  expect(Object.keys(schemaIn({ "a.sql": text }).views)).toEqual([
    "one",
    "two",
    "three",
    "four",
    "five",
  ]);
  expect(
    schemaIn({ "src/a.ts": `sqliteView("Seven"); pgView( 'eight'); View("no");` }).views,
  ).toEqual({ seven: "src/a.ts", eight: "src/a.ts" });
});

test("a trigger names its file; a table with that word in its name is none", () => {
  const files = {
    "a.sql": "create trigger t after update on mail begin select 1; end;",
    "b.sql": "CREATE  TEMPORARY  TRIGGER t after update on mail begin select 1; end;",
    "c.sql": "create temp trigger t after update on mail begin select 1; end;",
    "d.sql": "create table trigger_log (id text);",
  };
  expect(schemaIn(files).triggers.sort()).toEqual(["a.sql", "b.sql", "c.sql"]);
});

test("only SQL and code are read, and not a test's own schema", () => {
  const trigger = "create trigger t after update on mail begin select 1; end;";
  const read = ["a.sql", "b.ts", "c.mjs", "d.cjs", "e.js", "f.mts", "g.cts", "contests/h.sql"];
  const left = [
    "a.md",
    "b.tsql",
    "c.sql.txt",
    "d.d.ts",
    "tests/e.sql",
    "test/f.ts",
    "src/tests/g.sql",
    "src/h.test.ts",
  ];
  const all = Object.fromEntries([...read, ...left].map((path) => [path, trigger]));

  expect(schemaIn(all).triggers.sort()).toEqual([...read].sort());
});
