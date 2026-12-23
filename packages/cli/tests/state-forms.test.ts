import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterAll, expect, test } from "vitest";

import { main } from "@/index";

/** This package's folder: an app links its `node_modules`, with Core, zod and Drizzle. */
const at = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url));

/**
 * One way to write a change of a status, and the lines it must give. The code runs in the
 * operation `<name>.go`, with a `row` of the table `<name>`, whose status is `a`, `b` or `c`.
 * `to("b")` is the update to `b`, and `find()` a read of the row. `part` is the code of a second
 * operation, `<name>.part`, that `go` can call, and `deep` of a third one that `part` can call. A line with no name is for `<name>.go`.
 */
type Form = { go: string; part?: string; deep?: string; lines: string[] };

const conditions: Record<string, Form> = {
  and: { go: `if (row.status === "a" && input.id > 0) await to("b");`, lines: ["a>b check"] },
  or: {
    go: `if (row.status === "a" || row.status === "c") await to("b");`,
    lines: ["a>b check", "c>b check"],
  },
  orMore: { go: `if (row.status === "a" || input.id > 0) await to("b");`, lines: ["any>b by"] },
  not: { go: `if (!(row.status === "a")) await to("b");`, lines: ["c>b check"] },
  notAnd: {
    go: `if (!(row.status === "a" && input.id > 0)) await to("b");`,
    lines: ["any>b by"],
  },
  notOr: {
    go: `if (!(row.status === "a" || row.status === "b")) await to("b");`,
    lines: ["c>b check"],
  },
  otherwise: {
    go: `if (row.status === "a") await to("c"); else await to("b");`,
    lines: ["a>c check", "c>b check"],
  },
  elseLeaves: {
    go: `if (row.status === "a") row.id; else return; await to("b");`,
    lines: ["a>b check"],
  },
  bothStay: { go: `if (row.status === "a") row.id; await to("b");`, lines: ["any>b by"] },
  throws: { go: `if (row.status !== "a") throw row; await to("b");`, lines: ["a>b check"] },
  inBlock: {
    go: `{ if (row.status !== "a") return; } await to("b");`,
    lines: ["any>b by"],
  },
  wordFirst: { go: `if ("a" === row.status) await to("b");`, lines: ["a>b check"] },
  ternary: {
    go: `row.status === "a" ? await to("b") : await to("c");`,
    lines: ["a>b check", "b>c check"],
  },
  andRun: { go: `row.status === "a" && (await to("b"));`, lines: ["a>b check"] },
  orRun: { go: `row.status === "a" || (await to("b"));`, lines: ["c>b check"] },
  named: { go: `const open = row.status === "a"; if (open) await to("b");`, lines: ["a>b check"] },
  namedLet: { go: `let open = row.status === "a"; if (open) await to("b");`, lines: ["any>b by"] },
  taken: { go: `const { status } = row; if (status === "a") await to("b");`, lines: ["a>b check"] },
  takenAs: {
    go: `const { status: now } = row; if (now === "a") await to("b");`,
    lines: ["a>b check"],
  },
  twoChecks: {
    go: `if (row.status === "a") return; if (row.status === "b") return; await to("b");`,
    lines: ["c>b check"],
  },
  chosenRow: {
    go: `const one = row.id > 0 ? row : await find(); if (one.status === "a") await to("b");`,
    lines: ["a>b check"],
  },
  twoRows: {
    go: `if (row.status !== "a") return; if ((await find()).status !== "c") return; await to("b");`,
    lines: ["?>b check"],
  },
  namedColumn: {
    go: `const status = row.status; if (status === "a") await to("b");`,
    lines: ["a>b check"],
  },
  leftOut: {
    go: `await tx.insert(leftOut).values({ id: 3 }); if (row.status === "d") await to("c"); if (row.status !== "a") await to("b");`,
    lines: ["c>b check", "d>b check", "d>c check", "new>d by"],
  },
};

const lists: Record<string, Form> = {
  includes: {
    go: `if (["a", "c"].includes(row.status)) await to("b");`,
    lines: ["a>b check", "c>b check"],
  },
  excludes: {
    go: `if (["a", "b"].includes(row.status)) return; await to("b");`,
    lines: ["c>b check"],
  },
  some: {
    go: `const open = ["a"]; if (open.some((word) => word === row.status)) await to("b");`,
    lines: ["a>b check"],
  },
  spread: {
    go: `const open = ["a"]; if ([...open, "c"].includes(row.status)) await to("b");`,
    lines: ["a>b check", "c>b check"],
  },
  spreadSent: {
    go: `if ([...input.words, "c"].includes(row.status)) await to("b");`,
    lines: ["any>b by"],
  },
  every: {
    go: `if (["a"].every((word) => word === row.status)) await to("b");`,
    lines: ["any>b by"],
  },
};

const blocks: Record<string, Form> = {
  clause: {
    go: `switch (row.status) { case "a": await to("b"); break; case "c": return; }`,
    lines: ["a>b check"],
  },
  afterSwitch: {
    go: `switch (row.status) { case "a": return; } await to("b");`,
    lines: ["any>b by"],
  },
  defaultClause: {
    go: `switch (row.status) { case "a": return; default: await to("b"); }`,
    lines: ["any>b by"],
  },
  inTry: {
    go: `if (row.status !== "a") return; try { await to("b"); } finally { row.id; }`,
    lines: ["a>b check"],
  },
  inFinally: {
    go: `if (row.status !== "a") return; try { row.id; } finally { await to("b"); }`,
    lines: ["a>b check"],
  },
  inCatch: {
    go: `if (row.status !== "a") return; try { row.id; } catch { await to("b"); }`,
    lines: ["a>b check"],
  },
  afterTry: {
    go: `try { if (row.status !== "a") return; } finally { row.id; } await to("b");`,
    lines: ["any>b by"],
  },
  afterReturn: {
    go: `if (row.id > 0) { return; await to("b"); } await to("c");`,
    lines: ["any>c by"],
  },
  loop: {
    go: `for (const word of ["a", "c"]) if (row.status === word) await to("b");`,
    lines: ["a>b check", "c>b check"],
  },
  loopGoesOn: {
    go: `for (const each of [row]) { if (each.status !== "a") continue; await to("b"); }`,
    lines: ["a>b check"],
  },
  callback: {
    go: `if (row.status !== "a") return; await Promise.all([1].map(() => to("b")));`,
    lines: ["a>b check"],
  },
  afterCallback: {
    go: `[1].map(() => { if (row.status !== "a") return; }); await to("b");`,
    lines: ["any>b by"],
  },
  whileLoop: {
    go: `while (row.id > 0) { if (row.status !== "a") return; await to("b"); }`,
    lines: ["a>b check"],
  },
  clauseRunsOn: {
    go: `switch (row.status) { case "a": row.id; case "b": await to("c"); }`,
    lines: ["a>c check", "b>c check"],
  },
};

const ok = `({ kind: "ok" }) as const`;
const no = `({ kind: "no" }) as const`;

const answers: Record<string, Form> = {
  kindTernary: {
    part: `return input.status === "a" ? ${ok} : ${no};`,
    go: `const can = await part.run({ input: row }); if (can.kind !== "ok") return; await to("b");`,
    lines: ["a>b check"],
  },
  kindSwitch: {
    part: `if (input.status !== "a") return ${no}; return ${ok};`,
    go: `const can = await part.run({ input: row }); switch (can.kind) { case "ok": await to("b"); }`,
    lines: ["a>b check"],
  },
  kindOther: {
    part: `if (input.status !== "a") return ${no}; return ${ok};`,
    go: `const can = await part.run({ input: row }); if (can.kind === "no") await to("b");`,
    lines: ["c>b check"],
  },
  nothing: {
    part: `if (input.status === "a") return input; return undefined;`,
    go: `const can = await part.run({ input: row }); if (!can) return; await to("b");`,
    lines: ["a>b check"],
  },
  lastLine: {
    part: `if (input.status === "a") return input;`,
    go: `const can = await part.run({ input: row }); if (can) await to("b");`,
    lines: ["a>b check"],
  },
  fallback: {
    part: `if (input.status !== "a") return null; return input ?? null;`,
    go: `const can = await part.run({ input: row }); if (can) await to("b");`,
    lines: ["a>b check"],
  },
  anyAnswer: {
    part: `if (input.status === "a") return ${ok}; return ${no};`,
    go: `const can = await part.run({ input: row }); await to("b");`,
    lines: ["any>b by"],
  },
  callbackAnswer: {
    part: `[1].map(() => { return input; }); if (input.status !== "a") return null; return input;`,
    go: `const can = await part.run({ input: row }); if (can) await to("b");`,
    lines: ["a>b check"],
  },
  ownLine: {
    part: `if (input.status !== "a") raise("No", { id: input.id }); return input;`,
    go: `await part.run({ input: row }); await to("b");`,
    lines: ["a>b check"],
  },
  inPart: {
    part: `if ((await find()).status !== "a") return; await to("b");`,
    go: `await part.run({ input: row });`,
    lines: ["a>b check{inPart.part}"],
  },
  sentRow: {
    part: `if (input.status !== "a") return; await to("b");`,
    go: `await part.run({ input: row });`,
    lines: ["a>b check"],
  },
  aboveAndIn: {
    part: `if (input.status === "a") return; await to("b");`,
    go: `if (row.status === "b") return; await part.run({ input: row });`,
    lines: ["c>b check"],
  },
  given: {
    part: `if ((await find()).status !== "a") return; await to("b");`,
    go: `return part.run({ input: row });`,
    lines: ["a>b check{given.part}"],
  },
  inCondition: {
    part: `if (input.status !== "a") return ${no}; return ${ok};`,
    go: `if ((await part.run({ input: row })).kind !== "ok") return; await to("b");`,
    lines: ["a>b check"],
  },
  inSwitch: {
    part: `if (input.status !== "a") return ${no}; return ${ok};`,
    go: `switch ((await part.run({ input: row })).kind) { case "ok": await to("b"); }`,
    lines: ["a>b check"],
  },
  inTernary: {
    part: `if (input.status !== "a") return ${no}; return ${ok};`,
    go: `(await part.run({ input: row })).kind === "ok" ? await to("b") : row.id;`,
    lines: ["a>b check"],
  },
  beforeAnd: {
    part: `if (input.status !== "a") return ${no}; return ${ok};`,
    go: `(await part.run({ input: row })).kind === "ok" && (await to("b"));`,
    lines: ["a>b check"],
  },
  overList: {
    part: `await to("b"); return [input];`,
    go: `for (const each of await part.run({ input: row })) each.id;`,
    lines: ["any>b by"],
  },
  ternaryNo: {
    part: `return input.status === "a" ? ${ok} : ${no};`,
    go: `const can = await part.run({ input: row }); if (can.kind === "no") await to("b");`,
    lines: ["c>b check"],
  },
  fallbackNull: {
    part: `if (input.status === "a") return input; return input.text ?? null;`,
    go: `const can = await part.run({ input: row }); if (can) return; await to("b");`,
    lines: ["c>b check"],
  },
  passedOnNo: {
    deep: `if (input.status !== "a") return ${no}; return ${ok};`,
    part: `const can = await deep.run({ input }); if (can.kind === "no") return can; return ${ok};`,
    go: `const can = await part.run({ input: row }); if (can.kind === "no") await to("b");`,
    lines: ["c>b check"],
  },
  passedOnOk: {
    deep: `if (input.status !== "a") return ${no}; return ${ok};`,
    part: `const can = await deep.run({ input }); if (can.kind === "no") return can; return ${ok};`,
    go: `const can = await part.run({ input: row }); if (can.kind !== "ok") return; await to("b");`,
    lines: ["a>b check"],
  },
  twoWays: {
    part: `if (input.status === "a") return null; if (input.id > 0) return input; return { id: 1 };`,
    go: `const can = await part.run({ input: row }); if (can) await to("b");`,
    lines: ["c>b check"],
  },
};

const sent: Record<string, Form> = {
  flag: {
    part: `if (input.paid) await to("b"); else await to("c");`,
    go: `await part.run({ input: { ...row, paid: true } });`,
    lines: ["any>b by"],
  },
  flagOff: {
    part: `if (input.paid) await to("b"); else await to("c");`,
    go: `await part.run({ input: { ...row, paid: false } });`,
    lines: ["any>c by"],
  },
  flagNot: {
    part: `!input.paid ? await to("b") : await to("c");`,
    go: `await part.run({ input: { ...row, paid: false } });`,
    lines: ["any>b by"],
  },
  flagNone: {
    part: `if (!input.paid) await to("b"); else await to("c");`,
    go: `await part.run({ input: row });`,
    lines: ["any>b by", "any>c by"],
  },
  mode: {
    part: `if (input.mode === "fast") await to("b"); else await to("c");`,
    go: `await part.run({ input: { ...row, mode: "slow" } });`,
    lines: ["any>c by"],
  },
  modeNot: {
    part: `if (input.mode !== "fast") await to("b"); else await to("c");`,
    go: `await part.run({ input: { ...row, mode: "slow" } });`,
    lines: ["any>b by"],
  },
  oneOfTwo: {
    part: `await tx.update(oneOfTwo).set({ status: input.next }).where(eq(oneOfTwo.id, input.id));`,
    go: `await part.run({ input: { ...row, next: row.id > 0 ? "b" : "c" } }); await to("a");`,
    lines: ["any>a by", "any>b by", "any>c by"],
  },
  taken: {
    go: `const { status } = input; if (status === "a") await to("b");`,
    lines: ["any>b by"],
  },
  spreadFirst: {
    part: `if (input.mode === "fast") await to("b"); else await to("c");`,
    go: `const fast = { mode: "fast" }; await part.run({ input: { ...row, ...fast } });`,
    lines: ["any>b by"],
  },
  spreadLast: {
    part: `if (input.mode === "fast") await to("b"); else await to("c");`,
    go: `await part.run({ input: { mode: "fast", ...row } });`,
    lines: ["any>b by", "any>c by"],
  },
  shortMode: {
    part: `if (input.mode === "fast") await to("b"); else await to("c");`,
    go: `const mode = "fast"; await part.run({ input: { ...row, mode } });`,
    lines: ["any>b by"],
  },
};

const guards: Record<string, Form> = {
  notEqual: {
    go: `await tx.update(notEqual).set({ status: "b" }).where(ne(notEqual.status, "a"));`,
    lines: ["c>b where"],
  },
  notIn: {
    go: `await tx.update(notIn).set({ status: "b" }).where(notInArray(notIn.status, ["a", "b"]));`,
    lines: ["c>b where"],
  },
  eitherWord: {
    go: `await tx.update(eitherWord).set({ status: "b" }).where(or(eq(eitherWord.status, "a"), eq(eitherWord.status, "c")));`,
    lines: ["a>b where", "c>b where"],
  },
  eitherColumn: {
    go: `await tx.update(eitherColumn).set({ status: "b" }).where(or(eq(eitherColumn.status, "a"), eq(eitherColumn.id, 1)));`,
    lines: ["any>b by"],
  },
  sentWord: {
    go: `await tx.update(sentWord).set({ status: "b" }).where(eq(sentWord.status, input.text));`,
    lines: ["?>b where"],
  },
  otherTable: {
    go: `await tx.update(otherTable).set({ status: "b" }).where(eq(table.notIn.status, "a"));`,
    lines: ["any>b by"],
  },
  noWhere: { go: `await tx.update(noWhere).set({ status: "b" });`, lines: ["any>b by"] },
  whereAndCheck: {
    go: `if (row.status === "b") return; await tx.update(whereAndCheck).set({ status: "b" }).where(ne(whereAndCheck.status, "a"));`,
    lines: ["c>b where"],
  },
  andMaybe: {
    go: `await tx.update(andMaybe).set({ status: "b" }).where(and(eq(andMaybe.status, "a"), input.id > 0 ? eq(andMaybe.id, 1) : undefined));`,
    lines: ["a>b where"],
  },
};

const writes: Record<string, Form> = {
  short: {
    go: `const status = "b"; await tx.update(short).set({ status }).where(eq(short.id, 1));`,
    lines: ["any>b by"],
  },
  chosen: {
    go: `const next = row.id > 0 ? "b" : "c"; await tx.update(chosen).set({ status: next }).where(eq(chosen.id, 1));`,
    lines: ["any>b by", "any>c by"],
  },
  made: {
    go: `const patch = { status: "b" }; await tx.update(made).set(patch).where(eq(made.id, 1));`,
    lines: ["any>b by"],
  },
  over: {
    go: `await tx.update(over).set({ ...input.patch, status: "b" }).where(eq(over.id, 1));`,
    lines: ["any>b by"],
  },
  typed: {
    go: `await tx.update(typed).set({ status: input.next }).where(eq(typed.id, 1)); await to("a");`,
    lines: ["any>a by", "any>b by", "any>c by"],
  },
  sentText: {
    go: `await tx.update(sentText).set({ status: input.text }).where(eq(sentText.id, 1)); await to("b");`,
    lines: ["any>? by", "any>b by"],
  },
  odd: {
    go: `await tx.update(odd).set({ status: "in review" }).where(eq(odd.id, 1));`,
    lines: ["any>in_review by"],
  },
  tagged: {
    go: "await tx.execute(sql`update ${tagged} set status = 'b' where id = 1`); await to(\"b\");",
    lines: ["?>? by", "any>b by"],
  },
  upsert: {
    go: `await tx.insert(upsert).values({ id: 1, status: "a" }).onConflictDoUpdate({ target: upsert.id, set: { status: "b" } });`,
    lines: ["any>b by"],
  },
  chosenWord: {
    go: `const next = row.id > 0 ? { word: "b" } : { word: "c" }; await tx.update(chosenWord).set({ status: next.word }).where(eq(chosenWord.id, 1));`,
    lines: ["any>b by", "any>c by"],
  },
  onlyTyped: {
    go: `await tx.update(onlyTyped).set({ status: input.next }).where(eq(onlyTyped.id, 1));`,
    lines: [],
  },
};

const locks: Record<string, Form> = {
  lockFirst: {
    go: `await tx.select().from(lockFirst).for("update"); if ((await find()).status !== "a") return; await to("b");`,
    lines: ["a>b locked"],
  },
  lockLate: {
    go: `if (row.status !== "a") return; await tx.select().from(lockLate).for("update"); await to("b");`,
    lines: ["a>b check"],
  },
  lockOther: {
    go: `await tx.select().from(table.lockFirst).for("update"); if ((await find()).status !== "a") return; await to("b");`,
    lines: ["a>b check"],
  },
  lockInPart: {
    part: `await tx.select().from(lockInPart).for("update"); return find();`,
    go: `const mine = await part.run({ input: row }); if (mine.status !== "a") return; await to("b");`,
    lines: ["a>b locked"],
  },
  lockEnds: {
    go: `await db.transaction(async (tx) => { await tx.select().from(lockEnds).for("update"); }); if ((await find()).status !== "a") return; await to("b");`,
    lines: ["a>b check"],
  },
  checkTwice: {
    go: `if (row.status !== "a") return; await tx.select().from(checkTwice).for("update"); if ((await find()).status !== "a") return; await to("b");`,
    lines: ["a>b locked"],
  },
  lockOneWay: {
    part: `if (input.id > 0) { await tx.select().from(lockOneWay).for("update"); if (input.status !== "a") return null; return input; } if (input.status !== "a") return null; return input;`,
    go: `const can = await part.run({ input: row }); if (can) await to("b");`,
    lines: ["a>b check"],
  },
};

const schemaOf = (names: string[]) =>
  [
    `import { integer, pgTable, text } from "drizzle-orm/pg-core";`,
    ``,
    ...names.map(
      (name) =>
        `export const ${name} = pgTable("${name}", { id: integer("id").notNull(), status: text("status").default("d").notNull() });`,
    ),
    ...["teams", "users", "seats"].map(
      (name) =>
        `export const ${name} = pgTable("${name}", { id: integer("id"), name: text("name") });`,
    ),
  ].join("\n");

const store = [
  `import { resource } from "@tinkered/core";`,
  `import type { PgAsyncDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";`,
  ``,
  `type Db = PgAsyncDatabase<PgQueryResultHKT>;`,
  `type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];`,
  `declare const opened: { db: Db; tx: Tx };`,
  `export const db = resource({ label: "db", factory: () => opened.db });`,
  `export const tx = resource({ label: "tx", factory: () => opened.tx });`,
].join("\n");

const imports = [
  `import { operation } from "@tinkered/core";`,
  `import { and, eq, ne, notInArray, or, sql } from "drizzle-orm";`,
  `import { z } from "zod";`,
  ``,
  `import * as table from "./schema";`,
  `import { db, tx } from "./store";`,
  ``,
];

/** The code of a form, with `to(…)` and `find()` written out for its table. */
const written = (name: string, code: string) =>
  code
    .replaceAll(/to\((".")\)/g, `tx.update(${name}).set({ status: $1 }).where(eq(${name}.id, 1))`)
    .replaceAll("find()", `read.run({ input })`);

const again: Record<string, Form> = {
  twice: {
    go: `if (row.status !== "a") return; await to("b"); await to("c");`,
    lines: ["a>b check", "a>c check"],
  },
  newCheck: {
    go: `if (row.status !== "a") return; await to("b"); if ((await find()).status === "b") await to("c");`,
    lines: ["?>c locked", "a>b check"],
  },
  twiceInPart: {
    part: `await to("b"); if ((await find()).status === "b") await to("c");`,
    go: `if (row.status === "a") await part.run({ input: row });`,
    lines: ["a>b check", "b>c locked{twiceInPart.part}"],
  },
  guardAfter: {
    part: `if ((await find()).status !== "a") return null; await to("b"); return input;`,
    go: `const done = await part.run({ input: row }); if (done) await tx.update(guardAfter).set({ status: "c" }).where(eq(guardAfter.status, "b"));`,
    lines: ["a>b check{guardAfter.part}", "b>c where"],
  },
  noWordLeft: {
    go: `if (row.status === "a" || row.status === "b" || row.status === "c") return; await to("a");`,
    lines: ["?>a check"],
  },
};

/** The operations of a form. `go` also inserts `a` and `c`, so the column has three words. */
const opsOf = ([name, { deep, part, go }]: [string, Form]) => [
  `{`,
  `  const { ${name} } = table;`,
  `  const read = operation({`,
  `    label: "${name}.read",`,
  `    input,`,
  `    depends: { tx },`,
  `    run: async ({ tx }) => {`,
  `      const [row] = await tx.select().from(${name});`,
  `      return found.parse(row);`,
  `    },`,
  `  });`,
  `  const deep = operation({`,
  `    label: "${name}.deep",`,
  `    input,`,
  `    run: async (_deps, { input }) => { ${deep ?? ""} },`,
  `  });`,
  `  const part = operation({`,
  `    label: "${name}.part",`,
  `    input,`,
  `    depends: { tx, db, read: read.controller, deep: deep.controller },`,
  `    run: async ({ tx, db, read, deep }, { raise, input }) => { ${written(name, part ?? "")} },`,
  `  });`,
  `  forms.push(operation({`,
  `    label: "${name}.go",`,
  `    input,`,
  `    depends: { tx, db, read: read.controller, part: part.controller },`,
  `    run: async ({ tx, db, read, part }, { input }) => {`,
  `      await tx.insert(${name}).values([{ id: 1, status: "a" }, { id: 2, status: "c" }]);`,
  `      const row = await read.run({ input });`,
  `      ${written(name, go)}`,
  `    },`,
  `  }));`,
  `}`,
];

const lockOp = (label: string, deps: string, run: string) =>
  `const ${label} = operation({ label: "lock.${label}", depends: { ${deps} }, run: async (deps) => { const { ${deps.replaceAll(/: \w+\.controller/g, "")} } = deps; ${run} } });`;

const orders = [
  `const { teams, users, seats } = table;`,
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
  `export { above, again, begun, loose, plain, text, third };`,
];

const opsFile = (forms: Record<string, Form>) =>
  [
    ...imports,
    `const word = z.enum(["a", "b", "c"]);`,
    `const found = z.object({ id: z.number(), status: z.string() });`,
    `const input = found.extend({`,
    `  text: z.string(),`,
    `  words: z.array(z.string()),`,
    `  next: z.enum(["b", "c"]).nullable(),`,
    `  patch: z.object({ status: word }),`,
    `  paid: z.boolean(),`,
    `  mode: z.string(),`,
    `}).partial({ text: true, words: true, next: true, patch: true, paid: true, mode: true });`,
    `export const forms: unknown[] = [];`,
    ...Object.entries(forms).flatMap(opsOf),
  ].join("\n");

const appOf = (forms: Record<string, Form>) => ({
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
  "src/schema.ts": schemaOf(Object.keys(forms)),
  "src/store.ts": store,
  "src/ops.ts": opsFile(forms),
  "src/orders.ts": [...imports, ...orders].join("\n"),
});

const folders: string[] = [];

afterAll(() => {
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});

/** The lines of the graph of an app with these forms. Each test reads its own app, so a tool that
 * plants a bug knows which tests run the code. */
function graphLines(forms: Record<string, Form>) {
  const folder = mkdtempSync(join(tmpdir(), "tinker-state-forms-"));
  folders.push(folder);
  symlinkSync(at("node_modules"), join(folder, "node_modules"));
  for (const [path, text] of Object.entries(appOf(forms))) {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), text);
  }
  return main(["graph", folder], "/").out.split("\n");
}

/** The lines of each form, without those of its inserts, and short as a form writes them. */
function linesOf(forms: Record<string, Form>) {
  const printed = graphLines(forms);
  return Object.keys(forms).map((name) => {
    const start = `state ${name}.status#`;
    const lines = printed.filter((line) => line.startsWith(start) && !/#new>[ac] /.test(line));
    return [name, ...lines.map((line) => line.replace(start, "").replace(`{${name}.go}`, ""))];
  });
}

const wanted = (forms: Record<string, Form>) =>
  Object.entries(forms).map(([name, { lines }]) => [name, ...lines]);

const timeout = 60_000;

test("a check holds where its condition lets the code run", { timeout }, () => {
  expect(linesOf(conditions)).toEqual(wanted(conditions));
});

test("a check against a list holds for each word the code names in it", { timeout }, () => {
  expect(linesOf(lists)).toEqual(wanted(lists));
});

test("a check holds in a switch, a try, a loop and a callback, not after them", { timeout }, () => {
  expect(linesOf(blocks)).toEqual(wanted(blocks));
});

test("what a call answered says which of its checks hold", { timeout }, () => {
  expect(linesOf(answers)).toEqual(wanted(answers));
});

test("a flag or a word the caller gives picks the branch that runs", { timeout }, () => {
  expect(linesOf(sent)).toEqual(wanted(sent));
});

test("the where of an update is a guard on the words of its own table", { timeout }, () => {
  expect(linesOf(guards)).toEqual(wanted(guards));
});

test("the words of a write come from its value, or else from its type", { timeout }, () => {
  expect(linesOf(writes)).toEqual(wanted(writes));
});

test(
  "of two checks that cannot both hold, the where counts, then the lowest operation",
  { timeout },
  () => {
    expect(linesOf(again)).toEqual(wanted(again));
  },
);

test("a check is locked only when the call holds a lock of that table", { timeout }, () => {
  expect(linesOf(locks)).toEqual(wanted(locks));
});

test(
  "a lock line names the lowest operation that takes the locks in that order",
  { timeout },
  () => {
    const lines = graphLines({}).filter((line) => line.startsWith("lock "));

    expect(lines).toEqual([
      "lock seats>teams>users by{lock.third}",
      "lock teams>seats by{lock.text}",
      "lock teams>users by{lock.both}",
      "lock users>seats by{lock.begun}",
    ]);
  },
);
