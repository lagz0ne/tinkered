import { expect, test } from "vitest";

import { expected, linesOf } from "./forms/lines";
import type { Form } from "./forms/lines";

const listed: Record<string, Form> = {
  eachOfTwo: {
    go: `for (const word of input.paid ? ["a"] : ["c"]) if (row.status === word) await to("b");`,
    lines: ["a>b check", "c>b check"],
  },
  rowsOfTwo: {
    go: `const rows = input.paid ? await tx.select().from($T) : [row]; for (const each of rows) { if (each.status !== "a") continue; await to("b"); }`,
    lines: ["a>b check"],
  },
  valuesOf: {
    go: `for (const word of Object.values({ one: "a", two: "c" })) if (row.status === word) await to("b");`,
    lines: ["a>b check", "c>b check"],
  },
  valuesHas: {
    go: `if (Object.values({ one: "a", two: "c" }).includes(row.status)) await to("b");`,
    lines: ["a>b check", "c>b check"],
  },
  keysOf: {
    go: `if (Object.keys({ a: 1, c: 2 }).includes(row.status)) await to("b");`,
    lines: ["a>b check", "c>b check"],
  },
  keysOpen: {
    go: `if (Object.keys({ a: 1, ...input.patch }).includes(row.status)) await to("b");`,
    lines: ["any>b by"],
  },
  keysOfRow: {
    go: `if (Object.keys(row).includes(row.status)) await to("b");`,
    lines: ["any>b by"],
  },
  entriesOf: {
    go: `for (const [from, next] of Object.entries({ a: "b", b: "c" })) if (row.status === from) await tx.update($T).set({ status: next });`,
    lines: ["a>b check", "b>c check"],
  },
  entriesAt: {
    go: `for (const [at, word] of ["a", "c"].entries()) if (at >= 0 && row.status === word) await to("b");`,
    lines: ["a>b check", "c>b check"],
  },
  joinedList: {
    go: `if (["a"].concat(input.words ?? []).includes(row.status)) await to("b");`,
    lines: ["any>b by"],
  },
  shutTwo: {
    go: `const shut = input.paid ? ["a", "b"] : ["a"]; if (shut.includes(row.status)) return; await to("b");`,
    lines: ["c>b check"],
  },
  shutNone: {
    go: `const shut = input.paid ? ["a"] : ["c"]; if (shut.includes(row.status)) return; await to("b");`,
    lines: ["any>b by"],
  },
  secondWord: {
    go: `if (row.status !== ["a", "c"][1]) return; await to("b");`,
    lines: ["c>b check"],
  },
  noThirdWord: {
    go: `if (row.status !== ["a", "c"][2]) return; await to("b");`,
    lines: ["any>b by"],
  },
  noSet: {
    go: `if (new Set<string>().has(row.status)) return; await to("b");`,
    lines: ["any>b by"],
  },
  inSet: {
    go: `if (!new Set(["a"]).has(row.status)) return; await to("b");`,
    lines: ["a>b check"],
  },
  inMap: {
    go: `if (!new Map([["a", "b"]]).has(row.status)) return; await to("b");`,
    lines: ["any>b by"],
  },
  spreadValues: {
    go: `if (![...Object.values({ x: "a" })].includes(row.status)) return; await to("b");`,
    lines: ["a>b check"],
  },
  restOfList: {
    go: `const [first, ...others] = ["a", "b", "c"]; if (!others.includes(row.status)) return; await to("a"); return first;`,
    lines: ["b>a check", "c>a check"],
  },
  restOfOpenList: {
    go: `const [first, ...others] = ["a", ...(input.words ?? [])]; if (!others.includes(row.status)) return; await to("b"); return first;`,
    lines: ["any>b by"],
  },
  tenth: {
    go: `const rows = await tx.select().from($T); if (rows[10]?.status !== "a") return; await to("b");`,
    lines: ["a>b check"],
  },
  letterAt: { go: `if (row.status.at(0) !== "a") return; await to("b");`, lines: ["any>b by"] },
};

const copied: Record<string, Form> = {
  restOfRow: {
    go: `const { id, ...rest } = row; if (rest.status !== "a") return; await to("b"); return id;`,
    lines: ["a>b check"],
  },
  restWithout: {
    go: `const { status, ...rest } = row; const mine: { status?: string } = rest; if (mine.status !== "a") return; await to("b"); return status;`,
    lines: ["any>b by"],
  },
  restByName: {
    go: `const key = "status"; const { [key]: now, ...rest } = row; const mine: { status?: string } = rest; if (mine?.status !== "a") return; await to("b"); return now;`,
    lines: ["any>b by"],
  },
  takenByName: {
    go: `const key = "status"; const { [key]: now } = row; if (now !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  takenBySent: {
    go: `const { [input.mode ?? "x"]: now } = { ...row } as Record<string, unknown>; if (now !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  takenOrElse: {
    go: `const { status = "a" } = row; if (status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  rowOrNull: {
    go: `const mine = row || null; if (mine?.status !== "a") return; await to("b");`,
    lines: ["a>b check"],
  },
  rowOrNullish: {
    go: `const mine = row ?? null; if (!mine) return; if (mine.status !== "a") return; await to("b");`,
    lines: ["a>b check"],
  },
  rowOrWord: {
    go: `const mine = input.paid ? row : { id: 1, status: "a" }; if (mine?.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  twoColumns: {
    go: `const now: unknown = input.paid ? row.status : row.id; if (now !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  parsedTwo: {
    go: `const mine = found.parse(input.paid ? row : await find()); if (mine?.status !== "a") return; await to("b");`,
    lines: ["a>b check"],
  },
  parsedMade: {
    go: `const mine = found.parse({ id: 1, status: row.status }); if (mine?.status !== "a") return; await to("b");`,
    lines: ["a>b check"],
  },
  parsedSpread: {
    go: `const mine = found.parse({ ...row, id: 1 }); if (mine?.status !== "a") return; await to("b");`,
    lines: ["a>b check"],
  },
  parsedAsync: {
    go: `const mine = await found.parseAsync(row); if (mine?.status !== "a") return; await to("b");`,
    lines: ["a>b check"],
  },
  parsedList: {
    go: `const [mine] = z.array(found).parse([row]); if (mine?.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  cloned: {
    go: `const mine = structuredClone(row); if (mine?.status !== "a") return; await to("b");`,
    lines: ["a>b check"],
  },
  objectOf: {
    go: `const mine = Object(row); if (mine?.status !== "a") return; await to("b");`,
    lines: ["a>b check"],
  },
  thenBlock: {
    go: `const mine = await tx.select().from($T).then((all) => { return all[0]; }); if (mine?.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  thenTwo: {
    go: `const mine = await tx.select().from($T).then((all) => all[0], () => undefined); if (mine?.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  oneReadLate: {
    go: `const early = row.status; await lockAll(); const now = input.paid ? early : (await find()).status; if (now !== "a") return; await to("b");`,
    lines: ["a>b check"],
  },
  bothReadLate: {
    go: `await lockAll(); const now = input.paid ? (await find()).status : (await find()).status; if (now !== "a") return; await to("b");`,
    lines: ["a>b locked"],
  },
};

const altered: Record<string, Form> = {
  listInRecord: {
    go: `const open = { words: ["a"] }; if (input.paid) open.words.push("c"); if (!open.words.includes(row.status)) return; await to("b");`,
    lines: ["any>b by"],
  },
  wordTwoDown: {
    go: `const open = { at: { word: "a" } }; if (input.paid) open.at.word = "c"; if (row.status !== open.at.word) return; await to("b");`,
    lines: ["any>b by"],
  },
  otherTwoDown: {
    go: `const open = { at: { word: "a", id: 1 } }; if (input.paid) open.at.id = 2; if (row.status !== open.at.word) return; await to("b");`,
    lines: ["a>b check"],
  },
  rowsPushed: {
    go: `const rows = await tx.select().from($T); rows.push({ id: 3, status: "x" }); if (rows[0]?.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  rowsCut: {
    go: `const rows = await tx.select().from($T); rows.splice(0, 1); if (rows[0]?.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  rowsShifted: {
    go: `const rows = await tx.select().from($T); const mine = rows.shift(); if (mine?.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  rowsRewritten: {
    go: `const rows = await tx.select().from($T); for (const each of rows) each.status = "x"; if (rows[0]?.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  rowsRenumbered: {
    go: `const rows = await tx.select().from($T); for (const each of rows) each.id = 7; if (rows[0]?.status !== "a") return; await to("b");`,
    lines: ["a>b check"],
  },
  joinedLost: {
    go: `const [both] = await tx.select().from($T).innerJoin(table.users, eq(table.users.id, $T.id)); if (!both) return; both.joinedLost.status = "x"; if (both.joinedLost.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
};

const written: Record<string, Form> = {
  restOfRecord: {
    go: `const { id, ...patch } = { id: 1, status: "b" }; await tx.update($T).set(patch).where(eq($T.id, id));`,
    lines: ["any>b by"],
  },
  restGone: {
    go: `const { status, ...patch } = { id: 1, status: "b" }; await tx.update($T).set(patch); await to("a"); return status;`,
    lines: ["any>a by"],
  },
  restOfTwo: {
    go: `const { id, ...patch } = input.paid ? { id: 1, status: "b" } : { id: 2, status: "c" }; await tx.update($T).set(patch).where(eq($T.id, id));`,
    lines: ["any>b by", "any>c by"],
  },
  spreadSentOrNot: {
    go: `await tx.update($T).set({ status: "b", ...(input.paid ? input.patch : { id: 2 }) }); await to("a");`,
    lines: ["any>a by", "any>b by", "any>c by"],
  },
  spreadNothing: {
    go: `await tx.update($T).set({ status: "b", ...null }); await to("a");`,
    lines: ["any>a by", "any>b by"],
  },
  spreadOpen: {
    go: `await tx.update($T).set({ status: "b", ...{ ...input.patch, id: 1 } }); await to("a");`,
    lines: ["any>a by", "any>b by", "any>c by"],
  },
  spreadApart: {
    go: `const patch = { id: 1, ...(input.paid ? { status: "b" } : { text: "x" }) }; await tx.update($T).set(patch); await to("a");`,
    lines: ["any>a by", "any>b by"],
  },
  takenDefault: {
    go: `const { word = "b" }: { word?: string } = {}; await tx.update($T).set({ status: word }); await to("a");`,
    lines: ["any>a by", "any>b by"],
  },
  textAdded: {
    go: `await tx.update($T).set({ status: "b" + input.id }); await to("a");`,
    lines: ["any>? by", "any>a by"],
  },
  andOr: {
    go: `await tx.update($T).set({ status: (input.paid && "b") || "c" }); await to("a");`,
    lines: ["any>a by", "any>b by", "any>c by"],
  },
  maybeOrNull: {
    go: `const word = (input.paid ? "b" : undefined) ?? "c"; await tx.update($T).set({ status: word }); await to("a");`,
    lines: ["any>a by", "any>b by", "any>c by"],
  },
  nullWord: {
    column: `text("status")`,
    go: `await tx.update($T).set({ status: input.paid ? "b" : null }); await to("a");`,
    lines: ["any>a by", "any>b by"],
  },
  patchInModule: {
    beside: `const shut = { status: "b" };`,
    go: `await tx.update($T).set(shut).where(eq($T.id, 1)); await to("a");`,
    lines: ["any>a by", "any>b by"],
  },
};

const added: Record<string, Form> = {
  leftOutMaybe: {
    go: `await tx.insert($T).values({ id: 3, status: input.paid ? "b" : undefined }); await to("a");`,
    lines: ["any>a by", "new>b by", "new>d by"],
  },
  nullInsert: {
    column: `text("status")`,
    go: `await tx.insert($T).values({ id: 3, status: null }); await to("a");`,
    lines: ["any>a by", "new>? by"],
  },
  insertMapBlock: {
    go: `await tx.insert($T).values((input.ids ?? []).map((id) => { return { id, status: "b" }; })); await to("a");`,
    lines: ["any>a by", "new>? by"],
  },
  insertMapLeftOut: {
    go: `await tx.insert($T).values((input.ids ?? []).map((id) => ({ id }))); await to("a");`,
    lines: ["any>a by", "new>d by"],
  },
  insertOfTwo: {
    go: `await tx.insert($T).values(input.paid ? { id: 3, status: "b" } : { id: 4, status: "c" }); await to("a");`,
    lines: ["any>a by", "new>b by"],
  },
  insertPatch: {
    go: `await tx.insert($T).values({ id: 3, ...input.patch }); await to("b");`,
    lines: ["any>b by", "new>b by", "new>d by"],
  },
  insertListOfTwo: {
    go: `await tx.insert($T).values([...(input.paid ? [{ id: 3, status: "b" }] : [])]); await to("a");`,
    lines: ["any>a by", "new>b by"],
  },
};

const given: Record<string, Form> = {
  sentOfTwo: {
    part: `if (input.mode === "fast") await to("b"); else await to("c");`,
    go: `await part.run({ input: input.paid ? { ...row, mode: "fast" } : { ...row, mode: "slow" } });`,
    lines: ["any>b by", "any>c by"],
  },
  sentOfSame: {
    part: `if (input.mode === "fast") await to("b"); else await to("c");`,
    go: `await part.run({ input: input.paid ? { ...row, mode: "fast" } : { id: 2, status: "a", mode: "fast" } });`,
    lines: ["any>b by"],
  },
  sentLeftOut: {
    part: `if (input.mode === "fast") await to("b"); else await to("c");`,
    go: `await part.run({ input: { ...row, mode: undefined } });`,
    lines: ["any>b by", "any>c by"],
  },
  sentTruthy: {
    part: `if (input.mode) await to("b"); else await to("c");`,
    go: `await part.run({ input: { ...row, mode: "slow" } });`,
    lines: ["any>b by", "any>c by"],
  },
  sentLess: {
    part: `if ((input.mode ?? "") < "fast") await to("b"); else await to("c");`,
    go: `await part.run({ input: { ...row, mode: "slow" } });`,
    lines: ["any>b by", "any>c by"],
  },
};

const shared: Record<string, Form> = {
  byEnum: {
    beside: `enum Status { Open = "a", Shut = "b" }`,
    go: `if (row.status !== Status.Open) return; await tx.update($T).set({ status: Status.Shut });`,
    lines: ["a>b check"],
  },
  whereInModule: {
    beside: `const isOpen = eq(table.whereInModule.status, "a");`,
    go: `await tx.update($T).set({ status: "b" }).where(isOpen);`,
    lines: ["a>b where"],
  },
  wordInModule: {
    beside: `const words = { open: "a", shut: "b" } as const;`,
    go: `if (row.status !== words.open) return; await tx.update($T).set({ status: words.shut });`,
    lines: ["a>b check"],
  },
};

test.each([
  ["a check holds for each word that a list, a set or the fields of an object may hold", listed],
  ["a row keeps its columns in a copy, a pattern, a schema or a fallback to nothing", copied],
  ["a change of a part of a value takes away only what it may have changed", altered],
  ["a write gives each word that its value may have, also through a spread or a rest", written],
  ["a new row has the words of its values, or the default of a column it may leave out", added],
  ["a word that the caller gives picks a branch only when it is the only one", given],
  ["the words, the rows and the guards of a module are read where the run uses them", shared],
])("%s", { timeout: 60_000 }, (_, forms) => {
  const lines = linesOf(forms);

  expect(lines).toEqual(expected(forms));
});
