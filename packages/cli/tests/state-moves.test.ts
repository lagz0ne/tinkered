import { expect, test } from "vitest";

import { expected, linesOf } from "./forms/lines";
import type { Form } from "./forms/lines";

const known = `if (!["a", "b"].includes(row.status)) return;`;
const next = `const next = row.status === "a" ? "b" : "c";`;
const write = `await tx.update($T).set({ status: next }).where(eq($T.id, 1));`;
const inTwo = `inArray($T.status, ["a", "b"])`;
const apart = ["a>b check", "b>c check"];
const every = ["a>b check", "a>c check", "b>c check"];

const picked: Record<string, Form> = {
  inPlace: {
    go: `${known} await tx.update($T).set({ status: row.status === "a" ? "b" : "c" }).where(eq($T.id, 1));`,
    lines: apart,
  },
  named: { go: `${known} ${next} ${write}`, lines: apart },
  turned: {
    go: `${known} const next = row.status !== "a" ? "c" : "b"; ${write}`,
    lines: apart,
  },
  wordFirst: {
    go: `${known} const next = "a" === row.status ? "b" : "c"; ${write}`,
    lines: apart,
  },
  taken: {
    go: `${known} const { status } = row; const next = status === "a" ? "b" : "c"; ${write}`,
    lines: apart,
  },
  inTwoSteps: {
    go: `if (!["a", "b", "c"].includes(row.status)) return; const next = row.status === "a" ? "b" : row.status === "b" ? "c" : "a"; ${write}`,
    lines: ["a>b check", "b>c check", "c>a check"],
  },
  inTable: {
    beside: `const nextOf: Record<string, string> = { a: "b", b: "c" };`,
    go: `${known} const next = nextOf[row.status]; ${write}`,
    lines: apart,
  },
  notInTable: {
    beside: `const nextOf: Record<string, string> = { a: "b" };`,
    go: `${known} const next = nextOf[row.status]; ${write}`,
    lines: ["a>b check"],
  },
  notAsked: {
    go: `if (row.status === "b") return; const next = row.status === "a" ? "b" : "a"; ${write}`,
    lines: ["a>b check", "c>a check"],
  },
  inRow: {
    go: `${known} const patch = row.status === "a" ? { status: "b" } : { status: "c" }; await tx.update($T).set(patch).where(eq($T.id, 1));`,
    lines: apart,
  },
  besideOthers: {
    go: `${known} await tx.update($T).set({ id: 2, ...(row.status === "a" ? { status: "b" } : { status: "c" }) }).where(eq($T.id, 1));`,
    lines: apart,
  },
  upsert: {
    go: `${known} ${next} await tx.insert($T).values({ id: 1, status: "a" }).onConflictDoUpdate({ target: $T.id, set: { status: next } });`,
    lines: apart,
  },
  afterLock: {
    go: `await lockAll(); const mine = await find(); if (!["a", "b"].includes(mine.status)) return; const next = mine.status === "a" ? "b" : "c"; ${write}`,
    lines: ["a>b locked", "b>c locked"],
  },
  inWhereAfterLock: {
    go: `await lockAll(); const mine = await find(); if (!["a", "b"].includes(mine.status)) return; const next = mine.status === "a" ? "b" : "c"; await tx.update($T).set({ status: next }).where(and(eq($T.id, 1), ${inTwo}));`,
    lines: ["a>b where", "b>c where"],
  },
  asRead: {
    go: `const was = z.enum(["a", "b"]).parse(row.status); const next = was === "a" ? "b" : "c"; await tx.update($T).set({ status: next }).where(and(eq($T.id, 1), eq($T.status, was)));`,
    lines: ["a>b where", "b>c where"],
  },
};

const together: Record<string, Form> = {
  inWhere: {
    go: `${known} ${next} await tx.update($T).set({ status: next }).where(and(eq($T.id, 1), ${inTwo}));`,
    lines: ["a>b where", "a>c where", "b>c where"],
  },
  asReadOrOther: {
    go: `const was = z.enum(["a", "b"]).parse(row.status); const next = was === "a" ? "b" : "c"; await tx.update($T).set({ status: next }).where(or(eq($T.status, was), eq($T.status, "a")));`,
    lines: ["a>b where", "a>c where", "b>c where"],
  },
  byInput: {
    go: `${known} const next = input.paid ? "b" : "c"; ${write}`,
    lines: every,
  },
  byOtherTable: {
    go: `${known} const [user] = await tx.select().from(table.users); if (!user) return; const next = user.status === "a" ? "b" : "c"; ${write}`,
    lines: every,
  },
  byOtherColumn: {
    go: `${known} const [one] = await tx.select().from($T); const next = String(one?.id) === "a" ? "b" : "c"; ${write}`,
    lines: every,
  },
  changedFirst: {
    go: `const mine = await find(); if (!["a", "b"].includes(row.status)) return; mine.status = "x"; const next = mine.status === "a" ? "b" : "c"; ${write}`,
    lines: every,
  },
  unchecked: { go: `${next} ${write}`, lines: ["any>b by", "any>c by"] },
  sent: {
    part: `await tx.update($T).set({ status: input.next ?? "b" }).where(eq($T.id, 1));`,
    go: `${known} ${next} await part.run({ input: { ...row, next } });`,
    lines: every,
  },
  twice: {
    go: `if (row.status !== "a") return; await to("b"); await to("c");`,
    lines: ["a>b check", "a>c check"],
  },
};

const copies: Record<string, Form> = {
  copied: {
    go: `let next: "b" | "c" = "b"; [1].forEach(() => { next = input.next ?? "b"; }); const last = next; await tx.update($T).set({ status: last }).where(eq($T.id, 1));`,
    lines: ["any>b by", "any>c by"],
  },
  copiedField: {
    go: `const state: { next: "b" | "c" } = { next: "b" }; [state].forEach((each) => { each.next = input.next ?? "b"; }); const last = state.next; await tx.update($T).set({ status: last }).where(eq($T.id, 1)); await to("b");`,
    lines: ["any>b by", "any>c by"],
  },
};

test.each([
  ["a write that picks its word by the one before has a line for each pair", picked],
  ["a write has a line for all pairs when the code does not show which go together", together],
  ["a copy of a name that changes has each word of its type", copies],
])("%s", { timeout: 60_000 }, (_, forms) => {
  expect(linesOf(forms)).toEqual(expected(forms));
});
