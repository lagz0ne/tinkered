import {
  appendFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterAll, expect, test } from "vitest";

import { main } from "@/index";

/** This package's folder: an app links its `node_modules`, with Core, zod and Drizzle. */
const at = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url));

const folders: string[] = [];

afterAll(() => {
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});

const schema = [
  `import { integer, pgTable, text } from "drizzle-orm/pg-core";`,
  `import { integer as int, sqliteTable, text as word } from "drizzle-orm/sqlite-core";`,
  ``,
  `export const pr = pgTable("pr", {`,
  `  id: integer("id").notNull(),`,
  `  status: text("status").notNull(),`,
  `  kind: text("kind").notNull(),`,
  `});`,
  `export const teams = pgTable("teams", { id: integer("id"), name: text("name") });`,
  `export const users = pgTable("users", { id: integer("id"), team: text("team") });`,
  `export const claim = pgTable("claim", { id: integer("id"), status: text("status") });`,
  `export const job = sqliteTable("job", { id: int("id"), status: word("status") });`,
  `export const run = sqliteTable("run", { id: int("id"), status: word("status") });`,
].join("\n");

/** The types of Bun's database: only what the app calls. */
const sqlite = [
  `declare module "bun:sqlite" {`,
  `  export class Statement { run(...values: unknown[]): void }`,
  `  export class Database { constructor(path: string); query(sql: string): Statement }`,
  `}`,
].join("\n");

const store = [
  `import { Database } from "bun:sqlite";`,
  `import { resource } from "@tinkered/core";`,
  `import type { PgAsyncDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";`,
  `import type { SQLiteAsyncDatabase } from "drizzle-orm/sqlite-core";`,
  ``,
  `type Db = PgAsyncDatabase<PgQueryResultHKT>;`,
  `type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];`,
  `declare const opened: { db: Db; tx: Tx; lite: SQLiteAsyncDatabase<"sync", unknown> };`,
  `export const db = resource({ label: "db", factory: () => opened.db });`,
  `export const tx = resource({ label: "tx", factory: () => opened.tx });`,
  `export const lite = resource({ label: "lite", factory: () => opened.lite });`,
  `export const file = resource({ label: "file", factory: () => new Database("app.db") });`,
].join("\n");

const ops = [
  `import { operation } from "@tinkered/core";`,
  `import { and, eq, inArray } from "drizzle-orm";`,
  `import { z } from "zod";`,
  ``,
  `import { job, pr, run, teams, users } from "./schema";`,
  `import { db, file, lite, tx } from "./store";`,
  ``,
  `const one = z.object({ id: z.number() });`,
  `const status = z.enum(["draft", "requested", "approved", "paid"]);`,
  `const gone = { kind: "failed", reason: "GONE" } as const;`,
  ``,
  `const locked = operation({`,
  `  label: "pr.locked",`,
  `  input: one,`,
  `  depends: { tx },`,
  `  run: async ({ tx }, { input }) => {`,
  `    await tx.select({ id: pr.id }).from(pr).where(eq(pr.id, input.id)).for("update");`,
  `    const [row] = await tx.select().from(pr).where(eq(pr.id, input.id));`,
  `    return row ?? null;`,
  `  },`,
  `});`,
  `const move = operation({`,
  `  label: "pr.move",`,
  `  input: one.extend({ status, from: z.array(status) }),`,
  `  depends: { tx },`,
  `  run: async ({ tx }, { input }) => {`,
  `    await tx`,
  `      .update(pr)`,
  `      .set({ status: input.status })`,
  `      .where(and(eq(pr.id, input.id), inArray(pr.status, input.from)));`,
  `  },`,
  `});`,
  `export const request = operation({`,
  `  label: "pr.request",`,
  `  input: one,`,
  `  depends: { move: move.controller },`,
  `  run: ({ move }, { input }) =>`,
  `    move.run({ input: { ...input, status: "requested", from: ["draft"] } }),`,
  `});`,
  `const settle = operation({`,
  `  label: "pr.settle",`,
  `  input: one.extend({ paid: z.boolean() }),`,
  `  depends: { move: move.controller },`,
  `  run: ({ move }, { input }) =>`,
  `    move.run({`,
  `      input: {`,
  `        id: input.id,`,
  `        status: input.paid ? "paid" : "approved",`,
  `        from: [input.paid ? "approved" : "paid"],`,
  `      },`,
  `    }),`,
  `});`,
  `export const pay = operation({`,
  `  label: "pr.pay",`,
  `  input: one,`,
  `  depends: { settle: settle.controller },`,
  `  run: ({ settle }, { input }) => settle.run({ input: { ...input, paid: true } }),`,
  `});`,
  `const approvable = operation({`,
  `  label: "pr.approvable",`,
  `  input: one,`,
  `  depends: { target: locked.controller },`,
  `  run: async ({ target }, { input }) => {`,
  `    const row = await target.run({ input });`,
  `    if (!row) return gone;`,
  `    if (row.status !== "requested") return { kind: "failed", reason: "STATUS" } as const;`,
  `    return { kind: "ok", row } as const;`,
  `  },`,
  `});`,
  `export const approve = operation({`,
  `  label: "pr.approve",`,
  `  input: one,`,
  `  depends: { tx, check: approvable.controller },`,
  `  run: async ({ tx, check }, { input }) => {`,
  `    const can = await check.run({ input });`,
  `    if (can.kind !== "ok") return can;`,
  `    await tx.update(pr).set({ status: "approved" }).where(eq(pr.id, can.row.id));`,
  `    return { kind: "done" } as const;`,
  `  },`,
  `});`,
  `export const recall = operation({`,
  `  label: "pr.recall",`,
  `  input: one,`,
  `  depends: { db },`,
  `  run: async ({ db }, { input }) => {`,
  `    const [row] = await db.select().from(pr).where(eq(pr.id, input.id));`,
  `    if (row?.status === "paid") return gone;`,
  `    await db.update(pr).set({ status: "draft" }).where(eq(pr.id, input.id));`,
  `    return { kind: "done" } as const;`,
  `  },`,
  `});`,
  `export const reset = operation({`,
  `  label: "pr.reset",`,
  `  input: one,`,
  `  depends: { db },`,
  `  run: async ({ db }, { input }) => {`,
  `    await db.update(pr).set({ status: "requested" }).where(eq(pr.id, input.id));`,
  `  },`,
  `});`,
  `export const create = operation({`,
  `  label: "pr.create",`,
  `  input: one,`,
  `  depends: { db },`,
  `  run: async ({ db }, { input }) => {`,
  `    await db.insert(pr).values({ id: input.id, status: "draft", kind: "claim" });`,
  `  },`,
  `});`,
  `export const copy = operation({`,
  `  label: "pr.copy",`,
  `  input: one,`,
  `  depends: { db },`,
  `  run: async ({ db }, { input }) => {`,
  `    await db.insert(pr).values({ id: input.id, status: "draft", kind: "copy" });`,
  `  },`,
  `});`,
  `export const rename = operation({`,
  `  label: "team.rename",`,
  `  input: one,`,
  `  depends: { tx },`,
  `  run: async ({ tx }, { input }) => {`,
  `    await tx.update(teams).set({ name: "a" }).where(eq(teams.id, input.id));`,
  `    await tx.update(users).set({ team: "a" }).where(eq(users.id, input.id));`,
  `  },`,
  `});`,
  `export const drop = operation({`,
  `  label: "team.drop",`,
  `  input: one,`,
  `  depends: { tx },`,
  `  run: async ({ tx }, { input }) => {`,
  `    await tx.delete(users).where(eq(users.id, input.id));`,
  `    await tx.delete(teams).where(eq(teams.id, input.id));`,
  `  },`,
  `});`,
  `export const tidy = operation({`,
  `  label: "team.tidy",`,
  `  input: one,`,
  `  depends: { db },`,
  `  run: async ({ db }, { input }) => {`,
  `    await db.delete(users).where(eq(users.id, input.id));`,
  `    await db.delete(teams).where(eq(teams.id, input.id));`,
  `  },`,
  `});`,
  `export const resetAll = operation({`,
  `  label: "pr.resetAll",`,
  `  input: z.object({ ids: z.array(z.number()) }),`,
  `  depends: { reset: reset.controller, pay: pay.controller },`,
  `  run: async ({ reset, pay }, { input }) => {`,
  `    for (const id of input.ids) await pay.run({ input: { id } });`,
  `    for (const id of input.ids) await reset.run({ input: { id } });`,
  `  },`,
  `});`,
  `const jobRow = z.object({ id: z.number(), status: z.string() });`,
  `const read = operation({`,
  `  label: "job.read",`,
  `  input: one,`,
  `  depends: { lite },`,
  `  run: ({ lite }, { input }) =>`,
  `    jobRow.parse(lite.select().from(job).where(eq(job.id, input.id)).get()),`,
  `});`,
  `const held = operation({`,
  `  label: "job.held",`,
  `  input: jobRow,`,
  `  run: (_, { input, raise }) => {`,
  `    const task = input;`,
  `    if (task.id === 0) return raise("NotHeld", { id: task.id });`,
  `    if (!["started"].includes(task.status)) raise("NotHeld", { id: task.id });`,
  `  },`,
  `});`,
  `export const ask = operation({`,
  `  label: "job.ask",`,
  `  input: one,`,
  `  depends: { lite },`,
  `  run: ({ lite }, { input }) => {`,
  `    lite`,
  `      .insert(job)`,
  `      .values({ id: input.id, status: "asked" })`,
  `      .onConflictDoUpdate({ target: job.id, set: { status: "asked" } })`,
  `      .run();`,
  `  },`,
  `});`,
  `export const start = operation({`,
  `  label: "job.start",`,
  `  input: one,`,
  `  depends: { lite },`,
  `  run: ({ lite }, { input }) => {`,
  `    lite`,
  `      .update(job)`,
  `      .set({ status: "started" })`,
  `      .where(and(eq(job.id, input.id), eq(job.status, "asked")))`,
  `      .run();`,
  `  },`,
  `});`,
  `export const finish = operation({`,
  `  label: "job.finish",`,
  `  input: one,`,
  `  depends: { lite, read: read.controller, held: held.controller },`,
  `  run: async ({ lite, read, held }, { input }) => {`,
  `    const row = await read.run({ input });`,
  `    await held.run({ input: row });`,
  `    lite.update(job).set({ status: "done" }).where(eq(job.id, input.id)).run();`,
  `  },`,
  `});`,
  `export const fail = operation({`,
  `  label: "job.fail",`,
  `  input: one,`,
  `  depends: { lite, read: read.controller },`,
  `  run: async ({ lite, read }, { input }) => {`,
  `    const went = await read.settle({ input });`,
  `    if (went.status === "failed") return;`,
  `    lite.update(job).set({ status: "failed" }).where(eq(job.id, input.id)).run();`,
  `    lite.update(run).set({ status: "failed" }).where(eq(run.id, input.id)).run();`,
  `  },`,
  `});`,
  `export const sweep = operation({`,
  `  label: "job.sweep",`,
  `  depends: { file },`,
  `  run: ({ file }) => {`,
  `    file.query("update job set status = 'asked' where status = 'started'").run();`,
  `  },`,
  `});`,
  `export const stop = operation({`,
  `  label: "job.stop",`,
  `  input: one,`,
  `  depends: { lite, read: read.controller },`,
  `  run: async ({ lite, read }, { input }) => {`,
  `    const row = await read.run({ input });`,
  `    if (!["asked", "started"].some((open) => open === row.status)) return;`,
  `    lite.update(job).set({ status: "stopped" }).where(eq(job.id, input.id)).run();`,
  `  },`,
  `});`,
].join("\n");

/** Code with a check that need not hold where the write is, or a lock that need not be there. */
const traps = [
  `import { operation } from "@tinkered/core";`,
  `import { eq } from "drizzle-orm";`,
  `import { z } from "zod";`,
  ``,
  `import { claim } from "./schema";`,
  `import { tx } from "./store";`,
  ``,
  `const one = z.object({ id: z.number() });`,
  `const row = z.object({ id: z.number(), status: z.string().nullable() });`,
  `const wish = z.object({ status: z.enum(["open", "held"]) });`,
  `const read = operation({`,
  `  label: "claim.read",`,
  `  input: one,`,
  `  depends: { tx },`,
  `  run: async ({ tx }, { input }) => {`,
  `    const [found] = await tx.select().from(claim).where(eq(claim.id, input.id));`,
  `    return row.parse(found);`,
  `  },`,
  `});`,
  `const isHeld = operation({`,
  `  label: "claim.isHeld",`,
  `  input: row,`,
  `  run: async (_, { input, raise }) => {`,
  `    if (input.status !== "held") raise("NotHeld", { id: input.id });`,
  `  },`,
  `});`,
  `const answer = z.object({ kind: z.enum(["ok", "failed"]) });`,
  `const can = operation({`,
  `  label: "claim.can",`,
  `  input: row.extend({ force: z.boolean() }),`,
  `  run: (_, { input }) => {`,
  `    if (input.force) return answer.parse({ kind: "ok" });`,
  `    if (input.status !== "held") return { kind: "failed" } as const;`,
  `    return { kind: "ok" } as const;`,
  `  },`,
  `});`,
  `const deps = { tx, read: read.controller, isHeld: isHeld.controller, can: can.controller };`,
  `export const either = operation({`,
  `  label: "claim.either",`,
  `  input: one,`,
  `  depends: deps,`,
  `  run: async ({ tx, read }, { input }) => {`,
  `    const found = await read.run({ input });`,
  `    switch (found.status) {`,
  `      case "open":`,
  `      case "held":`,
  `        await tx.update(claim).set({ status: "shut" }).where(eq(claim.id, input.id));`,
  `    }`,
  `  },`,
  `});`,
  `export const settled = operation({`,
  `  label: "claim.settled",`,
  `  input: one,`,
  `  depends: deps,`,
  `  run: async ({ tx, read, isHeld }, { input }) => {`,
  `    await isHeld.settle({ input: await read.run({ input }) });`,
  `    await tx.update(claim).set({ status: "lost" }).where(eq(claim.id, input.id));`,
  `  },`,
  `});`,
  `export const tried = operation({`,
  `  label: "claim.tried",`,
  `  input: one.extend({ check: z.boolean() }),`,
  `  depends: deps,`,
  `  run: async ({ tx, read, isHeld }, { input }) => {`,
  `    const found = await read.run({ input });`,
  `    if (input.check) await isHeld.run({ input: found });`,
  `    try {`,
  `      await isHeld.run({ input: found });`,
  `    } catch {}`,
  `    await tx.update(claim).set({ status: "lost" }).where(eq(claim.id, input.id));`,
  `  },`,
  `});`,
  `export const forced = operation({`,
  `  label: "claim.forced",`,
  `  input: one.extend({ force: z.boolean() }),`,
  `  depends: deps,`,
  `  run: async ({ tx, read, can }, { input }) => {`,
  `    const found = await read.run({ input });`,
  `    const answer = await can.run({ input: { ...found, force: input.force } });`,
  `    if (answer.kind !== "ok") return;`,
  `    await tx.update(claim).set({ status: "lost" }).where(eq(claim.id, input.id));`,
  `  },`,
  `});`,
  `export const wished = operation({`,
  `  label: "claim.wished",`,
  `  input: one.extend({ patch: wish }),`,
  `  depends: deps,`,
  `  run: async ({ tx }, { input }) => {`,
  `    if (input.patch.status !== "held") return;`,
  `    await tx.update(claim).set({ status: "lost" }).where(eq(claim.id, input.id));`,
  `  },`,
  `});`,
  `export const patched = operation({`,
  `  label: "claim.patched",`,
  `  input: one.extend({ patch: wish }),`,
  `  depends: deps,`,
  `  run: async ({ tx }, { input }) => {`,
  `    await tx`,
  `      .update(claim)`,
  `      .set({ ...input.patch })`,
  `      .where(eq(claim.id, input.id));`,
  `  },`,
  `});`,
  `export const maybeLocked = operation({`,
  `  label: "claim.maybeLocked",`,
  `  input: one.extend({ lock: z.boolean() }),`,
  `  depends: deps,`,
  `  run: async ({ tx, read }, { input }) => {`,
  `    if (input.lock) await tx.select().from(claim).where(eq(claim.id, input.id)).for("update");`,
  `    const found = await read.run({ input });`,
  `    if (found.status !== "open") return;`,
  `    await tx.update(claim).set({ status: "held" }).where(eq(claim.id, input.id));`,
  `  },`,
  `});`,
].join("\n");

const app = {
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
  "src/bun-types/sqlite.d.ts": sqlite,
  "src/schema.ts": schema,
  "src/store.ts": store,
  "src/ops.ts": ops,
  "src/traps.ts": traps,
  "tinker.json": JSON.stringify({
    lint: {
      "src/ops.ts": {
        "typescript/await-thenable": "The ops await what is no promise, as an app may.",
        "eslint/no-unused-vars": "A test takes the one use of an import away.",
      },
      "src/traps.ts": {
        "typescript/switch-exhaustiveness-check": "The traps hold a switch with a case left out.",
        "typescript/await-thenable": "The traps await what is no promise, as an app may.",
      },
    },
  }),
};

/**
 * A folder with the app in it. It links each package, but not `.vite-temp`: the lint would walk
 * into it, and see the short-lived files of other tests.
 */
function folderOf() {
  const folder = mkdtempSync(join(tmpdir(), "tinker-state-line-"));
  folders.push(folder);

  mkdirSync(join(folder, "node_modules"));
  for (const name of readdirSync(at("node_modules"))) {
    if (name === ".vite-temp") continue;
    symlinkSync(at(`node_modules/${name}`), join(folder, "node_modules", name));
  }

  for (const [path, text] of Object.entries(app)) {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), text);
  }
  return folder;
}

/** The lines of the app's graph that start with `word`. Each test makes its own graph, so a tool
 * that plants a bug knows which tests run the code. */
const linesOf = (word: string) =>
  main(["graph", folderOf()], "/")
    .out.split("\n")
    .filter((line) => line.startsWith(word));

test(
  "a state line says the status before, the status after, and where the guard is",
  { timeout: 60_000 },
  () => {
    const lines = linesOf("state pr.status");

    expect(lines).toEqual([
      "state pr.status#any>requested by{pr.resetAll}",
      "state pr.status#approved>draft check{pr.recall}",
      "state pr.status#approved>paid where{pr.pay}",
      "state pr.status#draft>requested where{pr.request}",
      "state pr.status#new>draft by{pr.copy,pr.create}",
      "state pr.status#requested>approved locked{pr.approve}",
      "state pr.status#requested>draft check{pr.recall}",
    ]);
  },
);

test("a column that only inserts write is no status", { timeout: 60_000 }, () => {
  const lines = linesOf("state pr.kind");

  expect(lines).toEqual([]);
});

test(
  "a check that raises is a guard, the status of a settled call is none, and SQL text is unseen",
  { timeout: 60_000 },
  () => {
    const lines = linesOf("state job.status");

    expect(lines).toEqual([
      "state job.status#?>? by{job.sweep}",
      "state job.status#any>asked by{job.ask}",
      "state job.status#any>failed by{job.fail}",
      "state job.status#asked>started where{job.start}",
      "state job.status#asked>stopped check{job.stop}",
      "state job.status#new>asked by{job.ask}",
      "state job.status#started>done check{job.finish}",
      "state job.status#started>stopped check{job.stop}",
    ]);
  },
);

test(
  "a check or a lock that need not hold is not in the line, and a spread's words are",
  { timeout: 60_000 },
  () => {
    const lines = linesOf("state claim.status");

    expect(lines).toEqual([
      "state claim.status#any>held by{claim.patched}",
      "state claim.status#any>lost by{claim.forced,claim.settled,claim.tried,claim.wished}",
      "state claim.status#any>open by{claim.patched}",
      "state claim.status#held>shut check{claim.either}",
      "state claim.status#open>held check{claim.maybeLocked}",
      "state claim.status#open>shut check{claim.either}",
    ]);
  },
);

test(
  "two operations that lock two tables in opposite order have two lock lines",
  { timeout: 60_000 },
  () => {
    const lines = linesOf("lock ");

    expect(lines).toEqual(["lock teams>users by{team.rename}", "lock users>teams by{team.drop}"]);
  },
);

test("a guard the code loses is a finding for each change it held", { timeout: 60_000 }, () => {
  const folder = folderOf();
  main(["graph", folder, "--write"], "/");
  appendFileSync(join(folder, "tinker.graph"), "twice pr.visit pr.parse by{pr.a,pr.b}\n");
  const guard = "and(eq(pr.id, input.id), inArray(pr.status, input.from))";
  writeFileSync(join(folder, "src/ops.ts"), ops.replace(guard, "eq(pr.id, input.id)"));

  const { out } = main(["check", folder], "/");

  const found = out.split("\n").flatMap((line) => line.split(" tinker/graph ").slice(1));
  expect(found).toEqual([
    "state pr.status#any>requested: by{pr.request,pr.resetAll}, tinker.graph says by{pr.resetAll}",
    "state pr.status#any>paid: not in tinker.graph",
    "state pr.status#approved>paid: in tinker.graph, not in the code",
    "state pr.status#draft>requested: in tinker.graph, not in the code",
    "twice pr.visit pr.parse by{pr.a,pr.b}: in tinker.graph, not in the code",
  ]);
});
