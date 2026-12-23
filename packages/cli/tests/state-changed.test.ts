import { expect, test } from "vitest";

import { expected, linesOf } from "./forms/lines";
import type { Form } from "./forms/lines";

const guard = `if (row.status !== "a") return; await to("b");`;
const wordGuard = `if (!words.includes(row.status)) return; await to("b");`;
const open = `const open = (each: { status: string }) => { each.status = "a"; };`;
const add = `const add = (words: string[]) => { words.push("c"); };`;

const rows: Record<string, Form> = {
  byField: { go: `row.status = "a"; ${guard}`, lines: ["any>b by"] },
  byKey: { go: `row["status"] = "a"; ${guard}`, lines: ["any>b by"] },
  byAnyKey: {
    go: `Object.assign(row, { [input.mode ?? ""]: "a" }); ${guard}`,
    lines: ["any>b by"],
  },
  byAssign: { go: `Object.assign(row, { status: "a" }); ${guard}`, lines: ["any>b by"] },
  byReflect: { go: `Reflect.set(row, "status", "a"); ${guard}`, lines: ["any>b by"] },
  byLoop: { go: `for (row.status of ["a"]) {} ${guard}`, lines: ["any>b by"] },
  byPattern: { go: `[row.status] = ["a"]; ${guard}`, lines: ["any>b by"] },
  byNames: {
    go: `({ status: row.status = "a" } = { status: "a" }); ${guard}`,
    lines: ["any>b by"],
  },
  byDelete: { go: `delete (row as { status?: string }).status; ${guard}`, lines: ["any>b by"] },
  byHelper: { beside: open, go: `open(row); ${guard}`, lines: ["any>b by"] },
  byFunction: {
    beside: `function shut(each: { status: string }) { each.status = "a"; }`,
    go: `shut(row); ${guard}`,
    lines: ["any>b by"],
  },
  byRest: {
    go: `const all = (...each: { status: string }[]) => { for (const one of each) one.status = "a"; }; all(row); ${guard}`,
    lines: ["any>b by"],
  },
  bySpread: {
    go: `const first = (one: { status: string }) => { one.status = "a"; }; first(...([row] as const)); ${guard}`,
    lines: ["any>b by"],
  },
  bySecond: {
    go: `const second = (_: number, one: { status: string }) => { one.status = "a"; }; second(1, row); ${guard}`,
    lines: ["any>b by"],
  },
  byTaken: {
    go: `const taken = ({ mine }: { mine: { status: string } }) => { mine.status = "a"; }; taken({ mine: row }); ${guard}`,
    lines: ["any>b by"],
  },
  byReference: { beside: open, go: `[row].forEach(open); ${guard}`, lines: ["any>b by"] },
  byCallOf: { beside: open, go: `open.call(undefined, row); ${guard}`, lines: ["any>b by"] },
  byOtherName: {
    beside: open,
    go: `const start = open; start(row); ${guard}`,
    lines: ["any>b by"],
  },
  byMethod: {
    go: `const box = { open(each: { status: string }) { each.status = "a"; } }; box.open(row); ${guard}`,
    lines: ["any>b by"],
  },
  byModule: {
    other: `export const byModule = (each: { status: string }) => { each.status = "a"; };`,
    go: `other.byModule(row); ${guard}`,
    lines: ["any>b by"],
  },
  byModuleTools: {
    other: `export const tools = { shut(each: { status: string }) { each.status = "a"; } };`,
    go: `other.tools.shut(row); ${guard}`,
    lines: ["any>b by"],
  },
  byClass: {
    beside: `class Box { mine: { status: string }; constructor(each: { status: string }) { this.mine = each; } open() { this.mine.status = "a"; } }`,
    go: `new Box(row).open(); ${guard}`,
    lines: ["any>b by"],
  },
  byThis: {
    go: `const box = { row, open() { this.row.status = "a"; } }; box.open(); ${guard}`,
    lines: ["any>b by"],
  },
  bySameOne: { go: `const same = row; same.status = "a"; ${guard}`, lines: ["any>b by"] },
  byLaterName: {
    go: `let same = { status: "x" }; same = row; same.status = "a"; ${guard}`,
    lines: ["any>b by"],
  },
  byGivenBack: {
    go: `const same = (each: { status: string }) => each; same(row).status = "a"; ${guard}`,
    lines: ["any>b by"],
  },
  byEachOf: { go: `for (const each of [row]) each.status = "a"; ${guard}`, lines: ["any>b by"] },
  byMapped: {
    go: `[row].map((each) => { each.status = "a"; return each; }); ${guard}`,
    lines: ["any>b by"],
  },
  byHolder: { go: `const box = { row }; box.row.status = "a"; ${guard}`, lines: ["any>b by"] },
  byHeld: {
    go: `const held: { row?: { status: string } } = {}; held.row = row; held.row.status = "a"; ${guard}`,
    lines: ["any>b by"],
  },
  byCopyOfHolder: {
    go: `const box = { ...{ row } }; box.row.status = "a"; ${guard}`,
    lines: ["any>b by"],
  },
  byAnySide: {
    go: `(input.paid ? row : { status: "x" }).status = "a"; ${guard}`,
    lines: ["any>b by"],
  },
  inRows: {
    go: `const all = await tx.select().from($T); for (const each of all) each.status = "a"; for (const each of all) { if (each.status !== "a") continue; await to("b"); }`,
    lines: ["any>b by"],
  },
  moreRows: {
    go: `const all = await tx.select().from($T); all.push({ id: 9, status: "a" }); for (const each of all) { if (each.status !== "a") continue; await to("b"); }`,
    lines: ["any>b by"],
  },
  inJoined: {
    go: `const [both] = await tx.select().from($T).innerJoin(table.users, eq(table.users.id, $T.id)); if (!both) return; both.inJoined.status = "a"; if (both.inJoined.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  inText: {
    go: 'const done = await tx.execute(sql`select status from ${$T}`); done.rows[0]!.status = "a"; if (done.rows[0]?.status !== "a") return; await to("b");',
    lines: ["any>b by"],
  },
  ofAnswer: {
    part: `return input.status === "a" ? { kind: "ok" as string } : { kind: "no" as string };`,
    go: `const can = await part.run({ input: row }); can.kind = "ok"; if (can.kind !== "ok") return; await to("b");`,
    lines: ["any>b by"],
  },
};

const words: Record<string, Form> = {
  pushed: { go: `const words = ["a"]; words.push("c"); ${wordGuard}`, lines: ["any>b by"] },
  popped: { go: `const words = ["a", "c"]; words.pop(); ${wordGuard}`, lines: ["any>b by"] },
  pushedByHelper: {
    beside: add,
    go: `const words = ["a"]; add(words); ${wordGuard}`,
    lines: ["any>b by"],
  },
  pushedOn: {
    go: `const words = ["a"]; words.push.apply(words, input.words ?? []); ${wordGuard}`,
    lines: ["any>b by"],
  },
  pushedBound: {
    go: `const words = ["a"]; (input.words ?? []).forEach(words.push.bind(words)); ${wordGuard}`,
    lines: ["any>b by"],
  },
  addedByName: {
    go: `const words = new Set(["a"]); (input.words ?? []).forEach(words.add, words); if (!words.has(row.status)) return; await to("b");`,
    lines: ["any>b by"],
  },
  atPlace: { go: `const words = ["a"]; words[0] = "c"; ${wordGuard}`, lines: ["any>b by"] },
  shortened: {
    go: `const words = ["a", "c"]; words.length = 1; ${wordGuard}`,
    lines: ["any>b by"],
  },
  inField: {
    go: `const words = ["a"]; const box = { words }; box.words.push("c"); ${wordGuard}`,
    lines: ["any>b by"],
  },
  inList: {
    go: `const words = ["a"]; const all = [words]; all[0]?.push("c"); ${wordGuard}`,
    lines: ["any>b by"],
  },
  inClass: {
    beside: `class Seen { list: string[]; constructor(list: string[]) { this.list = list; } add(word: string) { this.list.push(word); } }`,
    go: `const words = ["a"]; new Seen(words).add("c"); ${wordGuard}`,
    lines: ["any>b by"],
  },
  emptyThenFilled: {
    go: `const words: string[] = []; for (const each of input.words ?? []) words.push(each); if (!words.length) return; await to("b");`,
    lines: ["any>b by"],
  },
  nextFilled: {
    go: `const next = { b: ["a"] }; next.b.push("c"); if (!next.b.includes(row.status)) return; await to("b");`,
    lines: ["any>b by"],
  },
  setFilled: {
    go: `const set = { status: "b" }; set.status = "a"; await tx.update($T).set(set).where(eq($T.id, 1)); await to("b");`,
    lines: ["any>? by", "any>b by"],
  },
};

const kept: Record<string, Form> = {
  otherField: { go: `row.id = 2; ${guard}`, lines: ["a>b check"] },
  otherObject: {
    go: `const seen = { status: "x" }; seen.status = "a"; ${guard}`,
    lines: ["a>b check"],
  },
  copied: { go: `const mine = { ...row }; mine.status = "a"; ${guard}`, lines: ["a>b check"] },
  cloned: {
    go: `const mine = structuredClone(row); mine.status = "a"; ${guard}`,
    lines: ["a>b check"],
  },
  otherType: {
    go: `const box = { row, tag: { status: "x", at: 1 } }; box.tag.status = "y"; if (box.row.status !== "a") return; await to("b");`,
    lines: ["a>b check"],
  },
  otherHelper: {
    beside: open,
    other: `export const open = (each: { id: number }) => { each.id = 2; };`,
    go: `open({ status: "x" }); other.open(row); ${guard}`,
    lines: ["a>b check"],
  },
  rowTakenOut: {
    go: `const all = await tx.select().from($T); all.pop(); for (const each of all) { if (each.status !== "a") continue; await to("b"); }`,
    lines: ["a>b check"],
  },
  answerKept: {
    part: `return input.status === "a" ? { kind: "ok" as const, at: 1 } : { kind: "no" as const, at: 2 };`,
    go: `const can = await part.run({ input: row }); can.at = 3; if (can.kind !== "ok") return; await to("b");`,
    lines: ["a>b check"],
  },
  listCopied: {
    go: `const words = ["a"]; const more = [...words]; more.push("c"); ${wordGuard}`,
    lines: ["a>b check"],
  },
  listMapped: {
    go: `const words = ["a"]; words.map((each) => each).push("c"); ${wordGuard}`,
    lines: ["a>b check"],
  },
};

test.each([
  ["a check of a row says nothing when the code changes the row", rows],
  ["a check with a list says nothing when the code changes the list", words],
  ["a change of another field, object or type leaves the check", kept],
])("%s", { timeout: 60_000 }, (_, forms) => {
  expect(linesOf(forms)).toEqual(expected(forms));
});
