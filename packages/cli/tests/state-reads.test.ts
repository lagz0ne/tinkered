import { expect, test } from "vitest";

import { expected, linesOf } from "./forms/lines";
import type { Form } from "./forms/lines";

const ok = `({ kind: "ok" }) as const`;
const no = `({ kind: "no" }) as const`;

const before: Record<string, Form> = {
  firstOfList: {
    go: `const [mine] = await tx.select().from($T); await lockAll(); if (mine?.status !== "a") return; await to("b");`,
    lines: ["a>b check"],
  },
  firstByIndex: {
    go: `const mine = (await tx.select().from($T))[0]; await lockAll(); if (mine?.status !== "a") return; await to("b");`,
    lines: ["a>b check"],
  },
  firstInLet: {
    go: `let [mine] = await tx.select().from($T); await lockAll(); if (mine?.status !== "a") return; await to("b");`,
    lines: ["a>b check"],
  },
  firstOfAll: {
    go: `const [mine] = await Promise.all([find(), 1]); await lockAll(); if (mine.status !== "a") return; await to("b");`,
    lines: ["a>b check"],
  },
  firstInObject: {
    go: `const { all: [mine] } = { all: await tx.select().from($T) }; await lockAll(); if (mine?.status !== "a") return; await to("b");`,
    lines: ["a>b check"],
  },
  entries: {
    go: `const rows = await tx.select().from($T); await lockAll(); for (const [, each] of rows.entries()) { if (each.status !== "a") continue; await to("b"); }`,
    lines: ["a>b check"],
  },
  spreadRow: {
    go: `const mine = { ...row, seen: true }; await lockAll(); if (mine.status !== "a") return; await to("b");`,
    lines: ["a>b check"],
  },
  echoed: {
    part: `return { ...input, text: "x" };`,
    go: `await lockAll(); const full = await part.run({ input: row }); if (full.status !== "a") return; await to("b");`,
    lines: ["a>b check"],
  },
  readInPart: {
    part: `const mine = await find(); await lockAll(); return mine;`,
    go: `const mine = await part.run({ input: row }); if (mine.status !== "a") return; await to("b");`,
    lines: ["a>b check"],
  },
  picked: {
    go: `const [mine] = await tx.select({ now: $T.status }).from($T); await lockAll(); if (mine?.now !== "a") return; await to("b");`,
    lines: ["a>b check"],
  },
  joined: {
    go: `const [both] = await tx.select().from($T).innerJoin(table.users, eq(table.users.id, $T.id)); await lockAll(); if (both?.joined.status !== "a") return; await to("b");`,
    lines: ["a>b check"],
  },
  byText: {
    go: 'const { rows } = await tx.execute(sql`select status from ${$T}`); await lockAll(); if (rows[0]?.status !== "a") return; await to("b");',
    lines: ["a>b check"],
  },
  related: {
    beside: `declare const full: Full;`,
    go: `const mine = await full.query.related.findFirst(); await lockAll(); if (mine?.status !== "a") return; await to("b");`,
    lines: ["a>b check"],
  },
  sentText: {
    part: "return sql`select status from ${$T}`;",
    go: `const query = await part.run({ input: row }); const { rows } = await tx.execute(query); await lockAll(); if (rows[0]?.status !== "a") return; await to("b");`,
    lines: ["a>b check"],
  },
  savepointEnds: {
    go: `await tx.transaction(async (sub) => { await sub.select().from($T).for("update"); }); if ((await find()).status !== "a") return; await to("b");`,
    lines: ["a>b check"],
  },
};

const after: Record<string, Form> = {
  thenFirst: {
    go: `const mine = await lockAll().then((all) => all[0]); if (mine?.status !== "a") return; await to("b");`,
    lines: ["a>b locked"],
  },
  pickedLocked: {
    go: `const [mine] = await tx.select({ now: $T.status }).from($T).for("update"); if (mine?.now !== "a") return; await to("b");`,
    lines: ["a>b locked"],
  },
  pickedRow: {
    go: `const [mine] = await tx.select({ mine: $T }).from($T).for("update"); if (mine?.mine.status !== "a") return; await to("b");`,
    lines: ["a>b locked"],
  },
  textLocked: {
    go: 'await lockAll(); const { rows } = await tx.execute(sql`select status from ${$T}`); if (rows[0]?.status !== "a") return; await to("b");',
    lines: ["a>b locked"],
  },
  returned: {
    go: `const [mine] = await tx.update($T).set({ status: "b" }).where(eq($T.id, 1)).returning(); if (mine?.status !== "b") return; await to("c");`,
    lines: ["any>b by", "b>c locked"],
  },
  returnedField: {
    go: `const [mine] = await tx.update($T).set({ status: "b" }).where(eq($T.id, 1)).returning({ now: $T.status }); if (mine?.now !== "b") return; await to("c");`,
    lines: ["any>b by", "b>c locked"],
  },
  savepoint: {
    go: `await tx.transaction(async (sub) => { await sub.select().from($T).for("update"); if ((await find()).status !== "a") return; await sub.update($T).set({ status: "b" }).where(eq($T.id, 1)); });`,
    lines: ["a>b locked"],
  },
};

const sent: Record<string, Form> = {
  sentAt: {
    go: `if (input.rows?.[0]?.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  sentFirst: {
    go: `const [first] = input.rows ?? []; if (first?.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  sentFound: {
    go: `const first = input.rows?.find((each) => each.id === row.id); if (first?.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  sentFiltered: {
    go: `for (const each of (input.rows ?? []).filter((one) => one.id > 0)) { if (each.status !== "a") continue; await to("b"); }`,
    lines: ["any>b by"],
  },
  sentEntries: {
    go: `for (const [at, each] of (input.rows ?? []).entries()) { if (at < 0 || each.status !== "a") continue; await to("b"); }`,
    lines: ["any>b by"],
  },
  sentParsed: {
    go: `const mine = found.parse(input); if (mine.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  sentCopy: {
    go: `const mine = structuredClone(input); if (mine.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  sentInLet: {
    go: `let { status } = input; if (status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  sentThrough: {
    go: `const pick = (one: { status: string }) => one; if (pick(input).status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  sentBack: {
    part: `return { status: input.status, id: 1 };`,
    go: `const back = await part.run({ input }); if (back.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  sentOrRead: {
    go: `const mine = input.paid ? row : input; if (mine.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  sentWhole: {
    beside: `forms.push(operation({ label: "$T.whole", input, depends: { tx }, run: async ({ tx }, ctx) => { if (ctx.input.status !== "a") return; await to("b"); } }));`,
    go: "",
    lines: ["any>b by{sentWhole.whole}"],
  },
  fetched: {
    go: `const paid: any = await fetch("x").then((answer) => answer.json()); if (paid.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  otherTable: {
    go: `const [bill] = await tx.select().from(table.users); if (bill?.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  otherColumn: {
    go: `const [bill] = await tx.select({ status: table.users.status }).from($T); if (bill?.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  joinedOther: {
    go: `const [both] = await tx.select().from($T).innerJoin(table.users, eq(table.users.id, $T.id)); if (both?.users.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  otherRelation: {
    beside: `declare const full: Full;`,
    go: `const bill = await full.query.users.findFirst(); if (bill?.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  filledColumn: {
    go: `if ((row.status ?? "a") !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
};

const changed: Record<string, Form> = {
  throughName: {
    go: `const patch = { status: "b" }; const same = patch; if (input.paid) same.status = "c"; await tx.update($T).set(patch).where(eq($T.id, 1)); await to("a");`,
    lines: ["any>? by", "any>a by"],
  },
  listThroughName: {
    go: `const from = ["a"]; const more = from; if (input.paid) more.push("c"); if (!from.includes(row.status)) return; await to("b");`,
    lines: ["any>b by"],
  },
  throughFunction: {
    beside: `const add = (list: string[]) => { list.push("c"); };`,
    go: `const from = ["a"]; if (input.paid) add(from); if (!from.includes(row.status)) return; await to("b");`,
    lines: ["any>b by"],
  },
  throughLoop: {
    go: `const patch = { status: "b" }; for (const each of [patch]) each.status = "c"; await tx.update($T).set(patch).where(eq($T.id, 1)); await to("a");`,
    lines: ["any>? by", "any>a by"],
  },
  otherList: {
    other: `export const open = ["a"]; export const widen = () => { open.push("c"); };`,
    go: `if (!other.open.includes(row.status)) return; await to("b");`,
    lines: ["any>b by"],
  },
  otherListFromHere: {
    other: `export const shut = ["a"];`,
    beside: `other.shut.push("c");`,
    go: `if (!other.shut.includes(row.status)) return; await to("b");`,
    lines: ["any>b by"],
  },
  otherListKept: {
    other: `export const kept = ["a"];`,
    go: `if (!other.kept.includes(row.status)) return; await to("b");`,
    lines: ["a>b check"],
  },
};

const lets: Record<string, Form> = {
  laterWord: {
    go: `let next = "b"; if (input.paid) next = "c"; await tx.update($T).set({ status: next }).where(eq($T.id, 1));`,
    lines: ["any>b by", "any>c by"],
  },
  noFirstWord: {
    go: `let next: string; if (input.paid) next = "c"; else next = "b"; await tx.update($T).set({ status: next }).where(eq($T.id, 1));`,
    lines: ["any>b by", "any>c by"],
  },
  laterPatch: {
    go: `let patch: { status: string } = { status: "b" }; if (input.paid) patch = { status: "c" }; await tx.update($T).set(patch).where(eq($T.id, 1));`,
    lines: ["any>b by", "any>c by"],
  },
  laterSent: {
    go: `let next = "b"; if (input.text) next = input.text; await tx.update($T).set({ status: next }).where(eq($T.id, 1));`,
    lines: ["any>? by", "any>b by"],
  },
  afterUse: {
    go: `let last = "a"; for (const id of input.ids ?? []) { if (row.status !== last) continue; await to("b"); last = "c"; }`,
    lines: ["a>b check", "c>b check"],
  },
  notThis: {
    go: `let from = "a"; if (input.paid) from = "c"; if (row.status === from) return; await to("b");`,
    lines: ["any>b by"],
  },
  joinedText: {
    go: `let next = "b"; next += "x"; await tx.update($T).set({ status: next }).where(eq($T.id, 1)); await to("a");`,
    lines: ["any>? by", "any>a by"],
  },
  fromList: {
    go: `let next; [next] = ["b"]; await tx.update($T).set({ status: next }).where(eq($T.id, 1)); await to("c");`,
    lines: ["any>? by", "any>c by"],
  },
  wholeThenPart: {
    go: `let patch: { status: string } = { status: "b" }; patch = { status: "c" }; patch.status = "a"; await tx.update($T).set(patch).where(eq($T.id, 1)); await to("b");`,
    lines: ["any>? by", "any>b by"],
  },
};

const words: Record<string, Form> = {
  sentOrWord: {
    go: `await tx.update($T).set({ status: input.next ?? "b" }).where(eq($T.id, 1));`,
    lines: ["any>b by", "any>c by"],
  },
  textOrWord: {
    go: `await tx.update($T).set({ status: input.text ?? "b" }).where(eq($T.id, 1));`,
    lines: ["any>? by", "any>b by"],
  },
  wordOrSame: {
    go: `await tx.update($T).set({ status: input.paid ? "b" : row.status }).where(eq($T.id, 1));`,
    lines: ["any>? by", "any>b by"],
  },
  wordOrNone: {
    go: `await tx.update($T).set({ status: input.paid ? "b" : undefined }).where(eq($T.id, 1));`,
    lines: ["any>b by"],
  },
  oneOfThree: {
    go: `await tx.update($T).set({ status: input.paid ? "a" : row.id > 0 ? "b" : "c" }).where(eq($T.id, 1));`,
    lines: ["any>a by", "any>b by", "any>c by"],
  },
  byKey: {
    go: `const next = { x: "b", y: "c" }[input.mode ?? "x"]; await tx.update($T).set({ status: next }).where(eq($T.id, 1));`,
    lines: ["any>b by", "any>c by"],
  },
  pairs: {
    go: `for (const [from, next] of [["a", "b"], ["b", "c"]] as const) { if (row.status !== from) continue; await tx.update($T).set({ status: next }).where(eq($T.id, 1)); }`,
    lines: ["a>b check", "b>c check"],
  },
  steps: {
    go: `for (const step of [{ from: "a", next: "b" }, { from: "b", next: "c" }] as const) { if (row.status !== step.from) continue; await tx.update($T).set({ status: step.next }).where(eq($T.id, 1)); }`,
    lines: ["a>b check", "b>c check"],
  },
  entriesOf: {
    go: `for (const [from, next] of Object.entries({ a: "b", b: "c" })) { if (row.status !== from) continue; await tx.update($T).set({ status: next }).where(eq($T.id, 1)); }`,
    lines: ["a>b check", "b>c check"],
  },
  keysOf: {
    go: `for (const next of Object.keys({ b: 1, c: 2 })) await tx.update($T).set({ status: next }).where(eq($T.id, 1));`,
    lines: ["any>b by", "any>c by"],
  },
  valuesOf: {
    go: `for (const next of Object.values({ x: "b", y: "c" })) await tx.update($T).set({ status: next }).where(eq($T.id, 1));`,
    lines: ["any>b by", "any>c by"],
  },
  foundWord: {
    go: `const next = ["b", "c"].find((each) => each !== row.status); await tx.update($T).set({ status: next }).where(eq($T.id, 1));`,
    lines: ["any>b by", "any>c by"],
  },
  longList: {
    go: `for (const next of ["b", "c", "b", "b", "b", "b", "b", "b", "b", "b", "b", "b", "b"]) await tx.update($T).set({ status: next }).where(and(eq($T.id, 1), ne($T.status, next)));`,
    lines: ["?>b where", "?>c where"],
  },
  enumWord: {
    beside: `enum Status { Open = "a", Shut = "b" }`,
    go: `if (row.status !== Status.Open) return; await tx.update($T).set({ status: Status.Shut }).where(eq($T.id, 1));`,
    lines: ["a>b check"],
  },
  schemaWord: {
    go: `if (row.status !== word.enum.a) return; await tx.update($T).set({ status: word.enum.b }).where(eq($T.id, 1));`,
    lines: ["a>b check"],
  },
  answered: {
    part: `return { status: input.paid ? "b" : "c" };`,
    go: `const patch = await part.run({ input: row }); await tx.update($T).set(patch).where(eq($T.id, 1));`,
    lines: ["any>b by", "any>c by"],
  },
  conflictApart: {
    go: `const conflict = { target: $T.id, set: { status: "b" } }; await tx.insert($T).values({ id: 1, status: "a" }).onConflictDoUpdate(conflict);`,
    lines: ["any>b by"],
  },
  conflictAnswered: {
    part: `return { target: $T.id, set: { status: "b" } };`,
    go: `await tx.insert($T).values({ id: 1, status: "a" }).onConflictDoUpdate(await part.run({ input: row })); await to("c");`,
    lines: ["?>? by", "any>c by"],
  },
  handedOn: {
    beside: `const start = (op: unknown) => op; forms.push(operation({ label: "$T.mark", input, depends: { tx }, run: async ({ tx }) => { await to("b"); } }));`,
    go: `start(row.id);`,
    lines: ["any>b by{handedOn.mark}"],
  },
};

const tests: Record<string, Form> = {
  setHas: {
    go: `const open = new Set(["a"]); if (!open.has(row.status)) return; await to("b");`,
    lines: ["a>b check"],
  },
  byText: { go: `if (row["status"] !== "a") return; await to("b");`, lines: ["a>b check"] },
  apart: {
    go: `const mine = and(eq($T.id, 1), eq($T.status, "a")); await tx.update($T).set({ status: "b" }).where(mine);`,
    lines: ["a>b where"],
  },
  orNothing: {
    go: `await tx.update($T).set({ status: "b" }).where(or(eq($T.status, "a"), undefined));`,
    lines: ["a>b where"],
  },
  orEmpty: { go: `await tx.update($T).set({ status: "b" }).where(or());`, lines: ["any>b by"] },
  notThat: {
    go: `await tx.update($T).set({ status: "b" }).where(not(eq($T.status, "a")));`,
    lines: ["c>b where"],
  },
  notBoth: {
    go: `await tx.update($T).set({ status: "b" }).where(not(and(eq($T.status, "a"), eq($T.id, 1))));`,
    lines: ["any>b by"],
  },
  notEither: {
    go: `await tx.update($T).set({ status: "b" }).where(not(or(eq($T.status, "a"), eq($T.id, 1))));`,
    lines: ["c>b where"],
  },
  otherRow: {
    go: `const up = alias($T, "up"); await tx.update($T).set({ status: "b" }).from(up).where(and(eq(up.id, $T.id), eq(up.status, "a")));`,
    lines: ["any>b by"],
  },
  aliasOfModule: {
    other: `export * as pg from "drizzle-orm/pg-core";`,
    go: `const up = other.pg.alias($T, "up"); await tx.update($T).set({ status: "b" }).from(up).where(and(eq(up.id, $T.id), eq(up.status, "a")));`,
    lines: ["any>b by"],
  },
  sameAsRead: {
    go: `await tx.update($T).set({ status: "b" }).where(and(eq($T.id, 1), eq($T.status, row.status)));`,
    lines: ["?>b where"],
  },
  takenKind: {
    part: `return input.status === "a" ? ${ok} : ${no};`,
    go: `const { kind } = await part.run({ input: row }); if (kind !== "ok") return; await to("b");`,
    lines: ["a>b check"],
  },
  listedKind: {
    part: `return input.status === "a" ? ${ok} : ${no};`,
    go: `const can = await part.run({ input: row }); if (!["ok"].includes(can.kind)) return; await to("b");`,
    lines: ["a>b check"],
  },
  inCondition: {
    part: `return input.status === "a" ? input : null;`,
    go: `if (!(await part.run({ input: row }))) return; await to("b");`,
    lines: ["a>b check"],
  },
  settled: {
    part: `if (input.status !== "a") raise("No", { id: 1 }); return input;`,
    go: `const can = await part.settle({ input: row }); if (can.status !== "ok") return; await to("b");`,
    lines: ["any>b by"],
  },
  hidden: {
    go: `const status = "c"; { const status = row.status; if (status !== "a") return; await to("b"); } if (status === "c") await to("c");`,
    lines: ["a>b check", "any>c by"],
  },
};

const orders: Record<string, Form> = {
  runLater: {
    go: `const free = async () => { await tx.delete(table.seats); }; await tx.delete(table.users); await free();`,
    lines: [],
  },
  declaredLater: {
    go: `await tx.delete(table.users); await free(); async function free() { await tx.delete(table.teams); }`,
    lines: [],
  },
  ownOrder: {
    go: `const free = async () => { await tx.delete(table.seats); await tx.delete(table.users); }; await free();`,
    lines: ["lock seats>users by"],
  },
  twoTransactions: {
    go: `const one = async (at: Tx) => { await at.delete(table.seats); }; const two = async (at: Tx) => { await at.delete(table.teams); }; await db.transaction(one); await db.transaction(two);`,
    lines: [],
  },
  leavesBlock: {
    go: `held: { for (const each of input.ids ?? []) { if (each > 3) { await tx.delete(table.users); break held; } } await tx.delete(table.seats); }`,
    lines: [],
  },
  goesOnOuter: {
    go: `held: for (const one of input.ids ?? []) { for (const two of input.ids ?? []) { if (two > one) { await tx.delete(table.users); continue held; } } await tx.delete(table.seats); return; }`,
    lines: ["lock users>seats by"],
  },
  inWhere: {
    part: `await tx.delete(table.users); return input;`,
    go: `await tx.delete($T).where(eq($T.id, (await part.run({ input: row })).id));`,
    lines: ["lock users>inwhere by"],
  },
  besideEach: {
    part: `await tx.delete(table.users); await tx.delete(table.seats);`,
    go: `await Promise.all([part.run({ input: row }), tx.delete(table.teams)]);`,
    lines: ["lock users>seats by{besideEach.part}"],
  },
  inCallback: {
    go: `await tx.delete(table.users); await Promise.all([1].map(() => tx.delete(table.seats)));`,
    lines: ["lock users>seats by"],
  },
};

/** Eighteen operations, and each calls the next one two times with an input of its own. */
const calls = Array.from({ length: 18 }, (_, at) => {
  const send = (word: string) => `await next.run({ input: { ...input, at${at}: "${word}" } });`;
  return `const call${at} = operation({ label: "deep.call${at}", input: z.any(), depends: { next: call${at + 1}.controller }, run: async ({ next }, { input }) => { ${send("x")} ${send("y")} } });`;
});

/** Eighteen tables, and each is locked or not. */
const tables = Array.from({ length: 18 }, (_, at) => `t${at}`);

const deep: Record<string, Form> = {
  deep: {
    other: [
      `import { operation } from "@tinkered/core"; import { eq } from "drizzle-orm"; import { integer, pgTable } from "drizzle-orm/pg-core"; import { z } from "zod"; import { deep } from "./schema"; import { tx } from "./store";`,
      `const call18 = operation({ label: "deep.call18", input: z.any(), depends: { tx }, run: async ({ tx }) => { await tx.update(deep).set({ status: "b" }).where(eq(deep.id, 1)); } });`,
      ...calls.toReversed(),
      ...tables.map((name) => `export const ${name} = pgTable("${name}", { id: integer("id") });`),
    ].join("\n"),
    go: tables.map((name, at) => `if (row.id > ${at}) await tx.delete(other.${name});`).join(" "),
    lines: ["any>b by{deep.call0}", `lock ${tables.join(">")} by`],
  },
};

test.each([
  ["a row read before the lock is checked, not locked, however the code holds it", before],
  ["a row read under the lock is locked, however the code holds it", after],
  ["what the caller sent, or another table gave, is no check of the row", sent],
  ["a value that the code changes, by any name or in any file, says no word", changed],
  ["a let that gets whole values holds one of them", lets],
  ["each word a write may put has a line", words],
  ["a check counts however the code asks it", tests],
  ["an order of locks holds only when one lock surely comes after the other", orders],
  ["code with 262,144 ways through it is read in seconds", deep],
])("%s", { timeout: 60_000 }, (_, forms) => {
  const lines = linesOf(forms);

  expect(lines).toEqual(expected(forms));
});
