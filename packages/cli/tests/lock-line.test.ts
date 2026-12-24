import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, beforeEach, expect, test } from "vitest";

import { main } from "@/index";

/** This package's folder: an app links its `node_modules`, with Core, zod and Drizzle. */
const at = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url));

/** The operation `lock.<label>`, with its `depends` and its code. */
const lockOp = (label: string, deps: string, run: string) =>
  `const ${label} = operation({ label: "lock.${label}", depends: { ${deps} }, run: async (deps) => { const { ${deps.replaceAll(/: \w+\.controller/g, "")} } = deps; ${run} } });`;

const ops = [
  `import { operation } from "@tinkered/core";`,
  `import { eq, sql } from "drizzle-orm";`,
  ``,
  `import * as table from "./schema";`,
  `import { db, tx } from "./store";`,
  ``,
  `const { teams, users, seats, gates, rooms, halls } = table;`,
  lockOp("team", "tx", `await tx.update(teams).set({ name: "a" });`),
  lockOp("user", "tx", `await tx.delete(users); await tx.delete(users);`),
  lockOp(
    "both",
    "team: team.controller, user: user.controller",
    `await team.run(); await user.run();`,
  ),
  lockOp("above", "both: both.controller", `await both.run();`),
  lockOp(
    "again",
    "tx, both: both.controller",
    `await both.run(); await tx.update(teams).set({ name: "b" });`,
  ),
  lockOp(
    "third",
    "tx, both: both.controller",
    `await tx.select().from(seats).for("update"); await both.run();`,
  ),
  lockOp(
    "begun",
    "db",
    `await db.transaction(async (tx) => { await tx.delete(users); await tx.delete(seats); });`,
  ),
  lockOp(
    "text",
    "tx",
    "await tx.execute(sql`delete from ${teams}`); await tx.execute(sql`update ${seats} set name = 'a'`);",
  ),
  lockOp("loose", "db", `await db.delete(seats); await db.delete(users);`),
  lockOp(
    "plain",
    "tx",
    `await tx.select().from(seats); await tx.insert(teams).values({ id: 1 }); await tx.delete(users);`,
  ),
  lockOp(
    "sides",
    "tx",
    `if (Date.now() > 0) await tx.update(teams).set({ name: "a" }); else await tx.update(users).set({ name: "a" }); await tx.delete(gates);`,
  ),
  lockOp(
    "leaves",
    "tx",
    `if (Date.now() > 0) { await tx.delete(gates); return; } await tx.delete(seats);`,
  ),
  lockOp(
    "cases",
    "tx",
    `switch (Date.now()) { case 1: await tx.delete(gates); break; default: await tx.delete(seats); } await tx.delete(rooms);`,
  ),
  lockOp(
    "maybe",
    "tx",
    `await tx.delete(rooms); if (Date.now() > 0) await tx.delete(seats); await tx.delete(halls);`,
  ),
  lockOp(
    "turns",
    "tx",
    `for (const at of [1, 2]) { if (at > Date.now()) await tx.delete(halls); else await tx.delete(gates); }`,
  ),
  lockOp(
    "apart",
    "db",
    `await db.transaction(async (tx) => { await tx.delete(halls); }); await db.transaction(async (tx) => { await tx.delete(teams); });`,
  ),
  lockOp(
    "joined",
    "tx",
    `await tx.select().from(halls).leftJoin(teams, eq(teams.id, halls.id)).for("update", { of: halls }); await tx.delete(users);`,
  ),
  `export { above, again, apart, begun, cases, joined, leaves, loose, maybe, plain, sides, text, third, turns };`,
];

const files = {
  "package.json": JSON.stringify({ name: "app", private: true, type: "module" }),
  "tsconfig.json": JSON.stringify({
    extends: at("base/tsconfig.json"),
    compilerOptions: {
      target: "esnext",
      module: "esnext",
      moduleResolution: "bundler",
      skipLibCheck: true,
    },
    include: ["src"],
  }),
  "vite.config.ts": `import { defineConfig } from "vite-plus";\n\nexport default defineConfig({});\n`,
  "src/store.ts": [
    `import { resource } from "@tinkered/core";`,
    `import type { PgAsyncDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";`,
    ``,
    `type Db = PgAsyncDatabase<PgQueryResultHKT>;`,
    `type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];`,
    `declare const opened: { db: Db; tx: Tx };`,
    `export const db = resource({ label: "db", factory: () => opened.db });`,
    `export const tx = resource({ label: "tx", factory: () => opened.tx });`,
  ].join("\n"),
  "src/schema.ts": [
    `import { integer, pgTable, text } from "drizzle-orm/pg-core";`,
    ``,
    ...["teams", "users", "seats", "gates", "rooms", "halls"].map(
      (name) =>
        `export const ${name} = pgTable("${name}", { id: integer("id"), name: text("name") });`,
    ),
  ].join("\n"),
  "src/ops.ts": ops.join("\n"),
};

let app = "";

beforeEach(() => {
  app = mkdtempSync(join(tmpdir(), "tinker-lock-line-"));
  symlinkSync(at("node_modules"), join(app, "node_modules"));
  mkdirSync(join(app, "src"));
  for (const [path, text] of Object.entries(files)) writeFileSync(join(app, path), text);
});

afterEach(() => rmSync(app, { recursive: true, force: true }));

test("a lock line names the lowest operation that takes the locks in that order", () => {
  const lines = main(["graph", app], "/").out.split("\n");

  expect(lines.filter((line) => line.startsWith("lock "))).toEqual([
    "lock gates>halls by{lock.turns}",
    "lock gates>rooms by{lock.cases}",
    "lock halls>gates by{lock.turns}",
    "lock halls>users by{lock.joined}",
    "lock rooms>seats>halls by{lock.maybe}",
    "lock seats>rooms by{lock.cases}",
    "lock seats>teams>users by{lock.third}",
    "lock teams>gates by{lock.sides}",
    "lock teams>seats by{lock.text}",
    "lock teams>users by{lock.both}",
    "lock users>gates by{lock.sides}",
    "lock users>seats by{lock.begun}",
  ]);
}, 60_000);
