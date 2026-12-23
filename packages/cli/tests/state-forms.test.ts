import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterAll, expect, test } from "vitest";

import { main } from "@/index";

/** This package's folder: an app links its `node_modules`, with Core, zod and Drizzle. */
const at = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url));

/**
 * One way to write a change of a status, and the lines it must give. The code runs in the
 * operation `<name>.go`, with a `row` of the table `<name>`, whose status is `a`, `b` or `c`.
 * `to("b")` is the update to `b`, and `find()` a read of the row. `part` is the code of a second
 * operation, `<name>.part`, that `go` can call, and `deep` of a third one that `part` can call.
 * `beside` is a plain function next to them. A line with no name is for `<name>.go`.
 */
type Form = { go: string; part?: string; deep?: string; beside?: string; lines: string[] };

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
  notChosen: {
    go: `const next = input.paid ? "b" : "c"; if (row.status === next) return; await tx.update(notChosen).set({ status: next }).where(eq(notChosen.id, 1));`,
    lines: ["any>b by", "any>c by"],
  },
  chosenFrom: {
    go: `const from = input.paid ? "a" : "c"; if (row.status !== from) return; await to("b");`,
    lines: ["a>b check", "c>b check"],
  },
  otherThing: {
    go: `const paid = await find(); if (paid.status !== "b") return; await to("b");`,
    lines: ["?>b check"],
  },
  someItems: {
    go: `const from = ["a", ...(input.words ?? [])]; if (!from.length) await to("c"); if (row.status !== "a") return; await to("b");`,
    lines: ["a>b check"],
  },
  noItems: {
    go: `const from: string[] = []; if (from.length) await to("c"); if (row.status !== "a") return; await to("b");`,
    lines: ["a>b check"],
  },
  maybeItems: {
    go: `const from = [...(input.words ?? [])]; if (from.length) await to("c"); if (row.status !== "a") return; await to("b");`,
    lines: ["a>b check", "any>c by"],
  },
  alteredRow: {
    go: `const seen = { ...row }; seen.status = input.mode ?? "a"; if (seen.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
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
  excludesChoice: {
    go: `if ([input.paid ? "a" : "c", "b"].includes(row.status)) return; await to("b");`,
    lines: ["a>b check", "c>b check"],
  },
  altered: {
    go: `const from = ["a"]; if (input.paid) from.push("c"); if (!from.includes(row.status)) return; await to("b");`,
    lines: ["any>b by"],
  },
  someNone: {
    go: `if (["a", "b"].some((word) => word === row.status)) return; await to("b");`,
    lines: ["c>b check"],
  },
  someOther: {
    go: `if (["a", "b"].some((word) => word !== row.status)) await to("c");`,
    lines: ["any>c by"],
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
  loopOther: {
    go: `for (const word of ["a", "c"]) if (row.status !== word) await to("b");`,
    lines: ["any>b by"],
  },
  sentRows: {
    go: `for (const each of input.rows ?? []) { if (each.status !== "a") continue; await to("b"); }`,
    lines: ["any>b by"],
  },
  sentToMap: {
    go: `await Promise.all((input.rows ?? []).map(async (each) => { if (each.status !== "a") return; await to("b"); }));`,
    lines: ["any>b by"],
  },
  foundRows: {
    go: `const rows = await tx.select().from(foundRows); await Promise.all(rows.map(async (each) => { if (each.status !== "a") return; await to("b"); }));`,
    lines: ["a>b check"],
  },
  localFunction: {
    go: `const move = async (each: { status: string }) => { if (each.status !== "a") return; await to("b"); }; for (const each of input.rows ?? []) await move(each);`,
    lines: ["any>b by"],
  },
  functionLater: {
    go: `await mark(); if (row.status !== "a") return; async function mark() { await to("b"); }`,
    lines: ["any>b by"],
  },
  functionAfterReturn: {
    go: `return mark(); async function mark() { await to("b"); }`,
    lines: ["any>b by"],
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
  notWaitedFor: {
    part: `if ((await find()).status !== "a") raise("No", { id: input.id }); return input;`,
    go: `const done = part.run({ input: row }); await to("b"); await done;`,
    lines: ["any>b by"],
  },
  caught: {
    part: `if (input.status !== "a") raise("No", { id: input.id }); return input;`,
    go: `await part.run({ input: row }).catch(() => null); await to("b");`,
    lines: ["any>b by"],
  },
  mayBeEmpty: {
    part: `if (input.status === "a") return null; return input.text;`,
    go: `const why = await part.run({ input: row }); if (why) return; await to("b");`,
    lines: ["any>b by"],
  },
  isEmpty: {
    part: `if (input.status === "a") return null; return input;`,
    go: `const why = await part.run({ input: row }); if (why) return; await to("b");`,
    lines: ["a>b check"],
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
  notOneOfTwo: {
    go: `const next = input.paid ? "b" : "c"; await tx.update(notOneOfTwo).set({ status: next }).where(and(eq(notOneOfTwo.id, 1), ne(notOneOfTwo.status, next)));`,
    lines: ["?>b where", "?>c where"],
  },
  alteredList: {
    go: `const from = ["a"]; if (input.paid) from.push("c"); await tx.update(alteredList).set({ status: "b" }).where(inArray(alteredList.status, from));`,
    lines: ["?>b where"],
  },
  looseWhere: {
    go: `if (row.status !== "a") return; await tx.update(looseWhere).set({ status: "b" }).where(ne(looseWhere.status, "b"));`,
    lines: ["a>b check"],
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
  patchOver: {
    go: `const patch = { status: "b" }; if (input.paid) patch.status = "c"; await tx.update(patchOver).set(patch); await to("a");`,
    lines: ["any>? by", "any>a by"],
  },
  patchLater: {
    go: `const patch: { status?: string } = {}; if (input.paid) Object.assign(patch, { status: "b" }); await tx.update(patchLater).set(patch); await to("a");`,
    lines: ["any>? by", "any>a by"],
  },
  spreadChoice: {
    go: `await tx.update(spreadChoice).set({ ...(input.paid ? { status: "b" } : { status: "c" }) }); await to("a");`,
    lines: ["any>a by", "any>b by", "any>c by"],
  },
  spreadMaybe: {
    go: `await tx.update(spreadMaybe).set({ status: "b", ...(input.paid && { status: "c" }) }); await to("a");`,
    lines: ["any>a by", "any>b by", "any>c by"],
  },
  spreadSure: {
    go: `await tx.update(spreadSure).set({ status: "b", ...(input.paid ? { status: "a" } : { status: "c" }) }); await to("a");`,
    lines: ["any>a by", "any>c by"],
  },
  madeKey: {
    go: `const key = input.paid ? "id" : "status"; await tx.update(madeKey).set({ [key]: "b" }); await to("a");`,
    lines: ["any>? by", "any>a by"],
  },
  anyValue: {
    go: `await tx.update(anyValue).set(JSON.parse(input.text ?? "")); await to("a");`,
    lines: ["any>? by", "any>a by"],
  },
  setLater: {
    go: `const change = tx.update(setLater); await change.set({ status: "b" }); await to("a");`,
    lines: ["?>? by", "any>a by"],
  },
  raw: {
    go: `await tx.execute(sql.raw("update raw set status = 'b'")); await to("b");`,
    lines: ["?>? by", "any>b by"],
  },
  insertText: {
    go: "await tx.execute(sql`insert into ${insertText} (id, status) values (1, 'b')`); await to(\"b\");",
    lines: ["any>b by", "new>? by"],
  },
  insertOrUpdate: {
    go: "await tx.execute(sql`insert into ${insertOrUpdate} (id, status) values (1, 'b') on conflict (id) do update set status = 'b'`); await to(\"b\");",
    lines: ["?>? by", "any>b by", "new>? by"],
  },
  inFunction: {
    beside: `const mark = (tx: Tx) => tx.update(inFunction).set({ status: "b" });`,
    go: `await mark(tx); await to("b");`,
    lines: ["?>? by", "any>b by"],
  },
  insertInFunction: {
    beside: `const add = (tx: Tx) => tx.insert(insertInFunction).values({ id: 3 });`,
    go: `await add(tx); await to("b");`,
    lines: ["any>b by", "new>? by"],
  },
  insertSelect: {
    go: `await tx.insert(insertSelect).select(tx.select().from(insertSelect)); await to("b");`,
    lines: ["any>b by", "new>? by"],
  },
  insertMapped: {
    go: `await tx.insert(insertMapped).values((input.ids ?? []).map((id) => ({ id, status: "b" }))); await to("b");`,
    lines: ["any>b by", "new>b by"],
  },
  insertPushed: {
    go: `const rows: { id: number; status: string }[] = []; for (const id of input.ids ?? []) rows.push({ id, status: "b" }); await tx.insert(insertPushed).values(rows); await to("b");`,
    lines: ["any>b by", "new>? by"],
  },
  insertSome: {
    go: `await tx.insert(insertSome).values([{ id: 3, status: "b" }, { id: 4 }]); await to("b");`,
    lines: ["any>b by", "new>b by", "new>d by"],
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
  lockInWhile: {
    go: `while (input.id > 5) await tx.select().from(lockInWhile).for("update"); if ((await find()).status !== "a") return; await to("b");`,
    lines: ["a>b check"],
  },
  lockInFor: {
    go: `for (let i = 0; i < input.id; i += 1) await tx.select().from(lockInFor).for("update"); if ((await find()).status !== "a") return; await to("b");`,
    lines: ["a>b check"],
  },
  lockOrElse: {
    go: `const held = input.patch ?? (await tx.select().from(lockOrElse).for("update")); if ((await find()).status !== "a") return; await to("b"); return held;`,
    lines: ["a>b check"],
  },
  lockAssigned: {
    go: `let held: unknown = input.patch; held ??= await tx.select().from(lockAssigned).for("update"); if ((await find()).status !== "a") return; await to("b"); return held;`,
    lines: ["a>b check"],
  },
  lockInFunction: {
    go: `async function lock() { await tx.select().from(lockInFunction).for("update"); } if (input.paid) await lock(); if ((await find()).status !== "a") return; await to("b");`,
    lines: ["a>b check"],
  },
  lockInMethod: {
    go: `const at = { async lock() { await tx.select().from(lockInMethod).for("update"); } }; if (input.paid) await at.lock(); if ((await find()).status !== "a") return; await to("b");`,
    lines: ["a>b check"],
  },
  lockAfterBreak: {
    go: `held: { if (input.paid) break held; await tx.select().from(lockAfterBreak).for("update"); } if ((await find()).status !== "a") return; await to("b");`,
    lines: ["a>b check"],
  },
  lockSettled: {
    part: `if (input.id > 5) raise("Late", { id: 1 }); await tx.select().from(lockSettled).for("update");`,
    go: `await part.settle({ input: row }); if ((await find()).status !== "a") return; await to("b");`,
    lines: ["a>b check"],
  },
  lockCaught: {
    part: `if (input.id > 5) raise("Late", { id: 1 }); await tx.select().from(lockCaught).for("update");`,
    go: `await part.run({ input: row }).catch(() => null); if ((await find()).status !== "a") return; await to("b");`,
    lines: ["a>b check"],
  },
  lockNotWaited: {
    go: `const held = tx.select().from(lockNotWaited).for("update"); if ((await find()).status !== "a") return; await to("b"); await held;`,
    lines: ["a>b check"],
  },
  lockReturnsEarly: {
    part: `if (input.paid) return; await tx.select().from(lockReturnsEarly).for("update");`,
    go: `await part.run({ input: row }); if ((await find()).status !== "a") return; await to("b");`,
    lines: ["a>b check"],
  },
  lockBothWays: {
    go: `if (input.paid) await tx.select().from(lockBothWays).for("update"); else await tx.update(lockBothWays).set({ id: 1 }); if ((await find()).status !== "a") return; await to("b");`,
    lines: ["a>b locked"],
  },
  lockOrLeave: {
    go: `if (input.paid) await tx.select().from(lockOrLeave).for("update"); else return; if ((await find()).status !== "a") return; await to("b");`,
    lines: ["a>b locked"],
  },
  lockEachCase: {
    go: `switch (input.mode) { case "x": await tx.select().from(lockEachCase).for("update"); break; default: await tx.delete(lockEachCase); } if ((await find()).status !== "a") return; await to("b");`,
    lines: ["a>b locked"],
  },
  lockSomeCase: {
    go: `switch (input.mode) { case "x": await tx.select().from(lockSomeCase).for("update"); break; } if ((await find()).status !== "a") return; await to("b");`,
    lines: ["a>b check"],
  },
  lockInTry: {
    go: `try { await tx.select().from(lockInTry).for("update"); } catch { row.id; } if ((await find()).status !== "a") return; await to("b");`,
    lines: ["a>b check"],
  },
  lockShare: {
    go: `await tx.select().from(lockShare).for("share"); if ((await find()).status !== "a") return; await to("b");`,
    lines: ["a>b check"],
  },
  lockNoKey: {
    go: `await tx.select().from(lockNoKey).for("no key update"); if ((await find()).status !== "a") return; await to("b");`,
    lines: ["a>b locked"],
  },
  lockOfOther: {
    go: `await tx.select().from(table.users).leftJoin(lockOfOther, eq(lockOfOther.id, 1)).for("update", { of: table.users }); if ((await find()).status !== "a") return; await to("b");`,
    lines: ["a>b check"],
  },
  lockOfBoth: {
    go: `await tx.select().from(table.users).leftJoin(lockOfBoth, eq(lockOfBoth.id, 1)).for("update", { of: [table.users, lockOfBoth] }); if ((await find()).status !== "a") return; await to("b");`,
    lines: ["a>b locked"],
  },
  readBeforeLock: {
    go: `await tx.select().from(readBeforeLock).for("update"); if (row.status !== "a") return; await to("b");`,
    lines: ["a>b check"],
  },
  askedBeforeLock: {
    go: `const open = (await find()).status === "a"; await tx.select().from(askedBeforeLock).for("update"); if (!open) return; await to("b");`,
    lines: ["a>b check"],
  },
  sentBeforeLock: {
    part: `if (input.status !== "a") return null; return input;`,
    go: `await tx.select().from(sentBeforeLock).for("update"); const can = await part.run({ input: { ...row, id: 1 } }); if (can) await to("b");`,
    lines: ["a>b check"],
  },
  sentAfterLock: {
    part: `if (input.status !== "a") return null; return input;`,
    go: `await tx.select().from(sentAfterLock).for("update"); const now = await find(); const can = await part.run({ input: { ...now, paid: input.paid } }); if (can) await to("b");`,
    lines: ["a>b locked"],
  },
  lockedRow: {
    go: `const [mine] = await tx.select().from(lockedRow).for("update"); if (mine?.status !== "a") return; await to("b");`,
    lines: ["a>b locked"],
  },
  letRow: {
    go: `let mine = row; await tx.select().from(letRow).for("update"); if (mine.status !== "a") return; await to("b"); mine = row;`,
    lines: ["any>b by"],
  },
  lockIfAny: {
    part: `if (!input.ids?.length) return; await tx.select().from(lockIfAny).where(inArray(lockIfAny.id, input.ids)).for("update");`,
    go: `await part.run({ input: { ...row, ids: [input.id] } }); if ((await find()).status !== "a") return; await to("b");`,
    lines: ["a>b locked"],
  },
  lockIfSome: {
    part: `if (!input.ids?.length) return; await tx.select().from(lockIfSome).where(inArray(lockIfSome.id, input.ids)).for("update");`,
    go: `await part.run({ input: { ...row, ids: [...(input.ids ?? [])] } }); if ((await find()).status !== "a") return; await to("b");`,
    lines: ["a>b check"],
  },
  lockAltered: {
    part: `input.ids = []; if (!input.ids.length) return; await tx.select().from(lockAltered).for("update");`,
    go: `await part.run({ input: { ...row, ids: [input.id] } }); if ((await find()).status !== "a") return; await to("b");`,
    lines: ["a>b check"],
  },
};

const again: Record<string, Form> = {
  twice: {
    go: `if (row.status !== "a") return; await to("b"); await to("c");`,
    lines: ["a>b check", "a>c check"],
  },
  newCheck: {
    go: `if (row.status !== "a") return; await to("b"); if ((await find()).status === "b") await to("c");`,
    lines: ["?>c check", "a>b check"],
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

/**
 * The operations of a form, with `to(…)` and `find()` written out for its table. `go` also
 * inserts `a` and `c`, so the column has three words.
 */
const opsOf = ([name, { beside, deep, part, go }]: [string, Form]) =>
  [
    `{`,
    `  const { ${name} } = table;`,
    `  ${beside ?? ""}`,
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
    `    run: async ({ tx, db, read, deep }, { raise, input }) => { ${part ?? ""} },`,
    `  });`,
    `  forms.push(operation({`,
    `    label: "${name}.go",`,
    `    input,`,
    `    depends: { tx, db, read: read.controller, part: part.controller },`,
    `    run: async ({ tx, db, read, part }, { input }) => {`,
    `      await tx.insert(${name}).values([{ id: 1, status: "a" }, { id: 2, status: "c" }]);`,
    `      const row = await read.run({ input });`,
    `      ${go}`,
    `    },`,
    `  }));`,
    `}`,
  ]
    .join("\n")
    .replaceAll(/to\((".")\)/g, `tx.update(${name}).set({ status: $1 }).where(eq(${name}.id, 1))`)
    .replaceAll("find()", `read.run({ input })`);

const settings = {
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
    `export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];`,
    `declare const opened: { db: Db; tx: Tx };`,
    `export const db = resource({ label: "db", factory: () => opened.db });`,
    `export const tx = resource({ label: "tx", factory: () => opened.tx });`,
  ].join("\n"),
};

/** What the operations of all forms use. */
const head = [
  `import { operation } from "@tinkered/core";`,
  `import { and, eq, inArray, ne, notInArray, or, sql } from "drizzle-orm";`,
  `import { z } from "zod";`,
  ``,
  `import * as table from "./schema";`,
  `import { db, tx } from "./store";`,
  `import type { Tx } from "./store";`,
  ``,
  `const word = z.enum(["a", "b", "c"]);`,
  `const found = z.object({ id: z.number(), status: z.string() });`,
  `const input = found.extend({`,
  `  text: z.string(),`,
  `  words: z.array(z.string()),`,
  `  next: z.enum(["b", "c"]).nullable(),`,
  `  patch: z.object({ status: word }),`,
  `  paid: z.boolean(),`,
  `  mode: z.string(),`,
  `  ids: z.array(z.number()),`,
  `  rows: z.array(found),`,
  `}).partial({ text: true, words: true, next: true, patch: true, paid: true, mode: true, ids: true, rows: true });`,
  `export const forms: unknown[] = [];`,
  ``,
];

/** A table for each form, and one that forms join with. */
const schema = [
  `import { integer, pgTable, text } from "drizzle-orm/pg-core";`,
  ``,
  `export const users = pgTable("users", { id: integer("id"), name: text("name") });`,
];

const folders: string[] = [];

afterAll(() => {
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});

/**
 * The graph of an app with these forms. Each test reads its own app, so a tool that plants a bug
 * knows which tests run the code.
 */
function graphOf(forms: Record<string, Form>) {
  const folder = mkdtempSync(join(tmpdir(), "tinker-state-forms-"));
  folders.push(folder);
  symlinkSync(at("node_modules"), join(folder, "node_modules"));
  mkdirSync(join(folder, "src"));

  const tables = Object.keys(forms).map(
    (name) =>
      `export const ${name} = pgTable("${name}", { id: integer("id").notNull(), status: text("status").default("d").notNull() });`,
  );
  const files = {
    ...settings,
    "src/schema.ts": [...schema, ...tables].join("\n"),
    "src/ops.ts": [...head, ...Object.entries(forms).map(opsOf)].join("\n"),
  };
  for (const [path, text] of Object.entries(files)) writeFileSync(join(folder, path), text);
  return main(["graph", folder], "/").out.split("\n");
}

/** The lines of each form, without those of its inserts, and short as a form writes them. */
function linesOf(forms: Record<string, Form>) {
  const printed = graphOf(forms);
  return Object.keys(forms).map((name) => {
    const start = `state ${name.toLowerCase()}.status#`;
    const lines = printed.filter((line) => line.startsWith(start) && !/#new>[ac] /.test(line));
    return [name, ...lines.map((line) => line.replace(start, "").replace(`{${name}.go}`, ""))];
  });
}

test.each([
  ["a check holds where its condition lets the code run", conditions],
  ["a check against a list holds for each word the code names in it", lists],
  ["a check holds in a switch, a try, a loop and a callback, not after them", blocks],
  ["what a call answered says which of its checks hold", answers],
  ["a flag or a word the caller gives picks the branch that runs", sent],
  ["the where of an update is a guard on the words of its own table", guards],
  ["the words of a write come from its value, or else from its type", writes],
  ["of two checks that cannot both hold, the where counts, then the lowest operation", again],
  ["a check is locked only when the row was read under a lock of its table", locks],
])("%s", { timeout: 60_000 }, (_, forms) => {
  const lines = linesOf(forms);

  expect(lines).toEqual(Object.entries(forms).map(([name, form]) => [name, ...form.lines]));
});
