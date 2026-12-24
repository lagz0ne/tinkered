import { expect, test } from "vitest";

import { expected, linesOf } from "./forms/lines";
import type { Form } from "./forms/lines";

const after = `if ((await find()).status !== "a") return; await to("b");`;

/** A check of what a schema gives back for the row. */
const parsed = (schema: string, lines: string[]): Form => ({
  go: `const mine = ${schema}.parse(row); if (mine.status !== "a") return; await to("b");`,
  lines,
});

const missing: Record<string, Form> = {
  maybeRow: {
    go: `const mine = input.paid ? row : undefined; if (mine?.status === "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  maybeRowIs: {
    go: `const mine = input.paid ? row : undefined; if (mine?.status !== "a") return; await to("b");`,
    lines: ["a>b check"],
  },
  maybeAnd: {
    go: `const mine = input.paid && row; if (mine && mine.status === "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  maybeField: {
    go: `const now = input.paid ? row.status : null; if (now === "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  maybeFalse: {
    go: `const now = input.paid === true && row.status; if (now === "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  sureRow: {
    go: `const mine = input.paid ? row : undefined; if (!mine) return; if (mine.status === "a") return; await to("b");`,
    lines: ["c>b check"],
  },
  noRowGiven: {
    part: `const [mine] = await tx.select().from($T); return mine ?? null;`,
    go: `const mine = await part.run({ input: row }); if (mine?.status === "a") return; await to("b");`,
    lines: ["c>b check"],
  },
  noRowOrOther: {
    part: `if (input.paid) return null; const [mine] = await tx.select().from($T); return mine;`,
    go: `const mine = await part.run({ input: row }); if (mine?.status === "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  keyMaybe: {
    go: `const shut: Record<string, string> = { x: "a" }; if (row.status === shut[input.mode ?? ""]) return; await to("b");`,
    lines: ["any>b by"],
  },
  placeMaybe: {
    go: `const shut = ["a"]; if (row.status === shut[input.id]) return; await to("b");`,
    lines: ["any>b by"],
  },
  keyIs: {
    go: `const open: Record<string, string> = { x: "a" }; if (row.status !== open[input.mode ?? ""]) return; await to("b");`,
    lines: ["a>b check"],
  },
  itemMaybe: {
    go: `for (const word of ["a", input.text]) { if (row.status === word) return; } await to("b");`,
    lines: ["any>b by"],
  },
  someRest: {
    go: `if (!["a", ...(input.words ?? [])].some((word) => word === row.status)) return; await to("b");`,
    lines: ["any>b by"],
  },
  someRestNot: {
    go: `if (["a", ...(input.words ?? [])].some((word) => word === row.status)) return; await to("b");`,
    lines: ["c>b check"],
  },
  ownItem: {
    go: `await Promise.all([undefined, row].map(async (each = { id: 1, status: "a" }) => { if (each.status !== "a") return; await to("b"); }));`,
    lines: ["any>b by"],
  },
  summed: {
    go: `const all = await tx.select().from($T); await all.reduce(async (last, each) => { await last; if (each.status !== "a") return; await to("b"); }, Promise.resolve());`,
    lines: ["a>b check"],
  },
  summedLast: {
    go: `const first = { id: 0, status: "a" }; [row].reduce((last, each) => { if (last.status === "a") void to("b"); return each; }, first);`,
    lines: ["any>b by"],
  },
  failure: {
    go: `await find().catch(async (error: { status: string }) => { if (error.status !== "a") throw error; await to("b"); });`,
    lines: ["any>b by"],
  },
  thenEither: {
    go: `await find().then(async (each) => { if (each.status !== "a") return; await to("b"); }, async (each: { status: string }) => { if (each.status !== "c") return; await to("b"); });`,
    lines: ["a>b check", "any>b by"],
  },
  united: {
    go: `const all = await tx.select().from($T).union(tx.select().from(table.users)); for (const each of all) { if (each.status !== "a") continue; await to("b"); }`,
    lines: ["any>b by"],
  },
  takenRest: {
    go: `const { id, ...mine } = row; if (mine.status !== "a") return; await to("b"); return id;`,
    lines: ["a>b check"],
  },
  takenOther: {
    go: `const { status, ...mine } = { ...row, status: "x" }; if ((mine as { status?: string }).status === "a") return; await to("b"); return status;`,
    lines: ["any>b by"],
  },
  listRest: {
    go: `const [, ...others] = ["x", "a"]; if (!others.includes(row.status)) return; await to("b");`,
    lines: ["a>b check"],
  },
  listRestOpen: {
    go: `const [, ...others] = ["x", "a", ...(input.words ?? [])]; if (!others.includes(row.status)) return; await to("b");`,
    lines: ["any>b by"],
  },
};

const schemas: Record<string, Form> = {
  same: parsed("found", ["a>b check"]),
  sameWord: parsed("z.object({ status: word })", ["a>b check"]),
  refined: parsed("found.extend({ status: z.string().min(1) }).refine((each) => each.id > 0)", [
    "a>b check",
  ]),
  checkedText: parsed(
    "found.extend({ mail: z.email().optional(), key: z.uuid().nullish(), day: z.string().datetime().optional() })",
    ["a>b check"],
  ),
  either: parsed("z.union([found, z.object({ status: word })])", ["a>b check"]),
  picked: parsed("found.pick({ status: true })", ["a>b check"]),
  caught: parsed(`z.object({ status: z.enum(["a", "b"]).catch("a") })`, ["any>b by"]),
  filled: parsed(`z.object({ status: z.string().default("a") })`, ["any>b by"]),
  changedTo: parsed(`z.object({ status: z.string().transform(() => "a") })`, ["any>b by"]),
  changedLater: parsed(`found.transform((each) => ({ ...each, status: "a" }))`, ["any>b by"]),
  lowered: parsed("z.object({ status: z.string().toLowerCase() })", ["any>b by"]),
  piped: parsed("z.object({ status: z.string().pipe(z.string().trim()) })", ["any>b by"]),
  before: parsed(`z.preprocess(() => ({ status: "a" }), z.object({ status: z.string() }))`, [
    "any>b by",
  ]),
  named: {
    beside: `const kept = z.object({ status: z.string().catch("a") });`,
    go: `const mine = kept.parse(row); if (mine.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  inField: {
    beside: `const status = z.string().catch("a"); const kept = z.object({ status });`,
    go: `const mine = kept.parse(row); if (mine.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  chosenSchema: {
    go: `const mine = (input.paid ? found : found.transform((each) => ({ ...each, status: "a" }))).parse(row); if (mine.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  notParse: {
    beside: `const kept = { parse: (_: unknown) => ({ status: "a" }) };`,
    go: `const mine = kept.parse(row); if (mine.status !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  rawSame: {
    part: `if (input.status !== "a") return; await to("b");`,
    go: `await part.run({ rawInput: row });`,
    lines: ["a>b check"],
  },
  rawOrInput: {
    part: `if (input.status !== "a") return; await to("b");`,
    go: `await part.run(input.paid ? { rawInput: row } : { input: { id: 1, status: "a" } });`,
    lines: ["any>b by"],
  },
  lazyPlain: parsed(`z.lazy(() => found)`, ["a>b check"]),
  lazyChanged: parsed(
    `z.object({ status: z.lazy(() => z.string().transform((each) => (each === "c" ? "a" : "c"))) })`,
    ["any>b by"],
  ),
  readChanged: parsed(
    `z.object({ get status() { return z.string().transform((each) => (each === "c" ? "a" : "c")); } })`,
    ["any>b by"],
  ),
  rawChanged: {
    beside: `const flips = found.extend({ status: z.string().transform((each) => (each === "c" ? "a" : "c")) });
      const flip = operation({ label: "rawChanged.flip", input: flips, depends: { tx }, run: async ({ tx }, { input }) => { if (input.status !== "a") return; await to("b"); } });
      forms.push(operation({ label: "rawChanged.call", input, depends: { tx, read: operation({ label: "rawChanged.own", input, depends: { tx }, run: async ({ tx }) => found.parse((await tx.select().from($T))[0]) }).controller, flip: flip.controller }, run: async ({ read, flip }, { input }) => { const row = await read.run({ input }); await flip.run({ rawInput: row }); } }));`,
    go: ``,
    lines: ["any>b by{rawChanged.call}"],
  },
};

const waits: Record<string, Form> = {
  lockAwaited: { go: `await lockAll(); ${after}`, lines: ["a>b locked"] },
  lockGathered: { go: `await Promise.all([lockAll()]); ${after}`, lines: ["a>b locked"] },
  lockSpread: { go: `await Promise.all([...[lockAll()]]); ${after}`, lines: ["a>b locked"] },
  lockReturned: {
    go: `const lock = () => lockAll(); await lock(); ${after}`,
    lines: ["a>b check"],
  },
  lockMayFail: { go: `await Promise.allSettled([lockAll()]); ${after}`, lines: ["a>b check"] },
  lockCaught: { go: `await lockAll().catch(() => []); ${after}`, lines: ["a>b check"] },
  lockThenBoth: {
    go: `await lockAll().then(() => 1, () => 2); ${after}`,
    lines: ["a>b check"],
  },
  lockThen: { go: `await lockAll().then(() => 1); ${after}`, lines: ["a>b locked"] },
  lockLater: { go: `const work = lockAll(); ${after} await work;`, lines: ["a>b check"] },
  lockInList: {
    go: `const work = [lockAll()]; ${after} await Promise.all(work);`,
    lines: ["a>b check"],
  },
  lockRaced: { go: `await Promise.race([lockAll()]); ${after}`, lines: ["a>b check"] },
  lockByNoOne: { go: `void lockAll(); ${after}`, lines: ["a>b check"] },
  lockSkips: {
    go: `await tx.select().from($T).for("update", { skipLocked: true }); ${after}`,
    lines: ["a>b locked"],
  },
  lockUnknown: {
    go: `const how = { skipLocked: true, ...(input.paid ? { of: table.users } : {}) }; await tx.select().from($T).for("update", how as { skipLocked: true }); ${after}`,
    lines: ["a>b check"],
  },
  lockEither: {
    go: `await tx.select().from($T).for(input.paid ? "update" : "share"); ${after}`,
    lines: ["a>b check"],
  },
  lockForEach: {
    go: `(input.ids ?? []).forEach(async () => { await lockAll(); }); ${after}`,
    lines: ["a>b check"],
  },
  lockByUpsert: {
    go: `await tx.insert($T).values({ id: 1, status: "a" }).onConflictDoUpdate({ target: $T.id, set: { id: 1 } }); ${after}`,
    lines: ["a>b check"],
  },
};

const users = `await tx.delete(table.users);`;
const teams = `await tx.delete(table.teams);`;
const seats = `await tx.delete(table.seats);`;

const orders: Record<string, Form> = {
  gathered: {
    go: `await Promise.all([tx.delete(table.users), tx.delete(table.teams)]);`,
    lines: ["lock users>teams by"],
  },
  gatheredCalls: {
    part: users,
    go: `await Promise.all([part.run({ input: row }), tx.delete(table.teams)]); ${seats}`,
    lines: ["lock teams>seats by", "lock users>seats by"],
  },
  listed: {
    go: `const work = [tx.delete(table.users)]; ${teams} await Promise.all(work);`,
    lines: [],
  },
  mapped: {
    go: `const work = (input.ids ?? []).map(async () => { ${users} ${teams} }); ${seats} await Promise.all(work);`,
    lines: ["lock users>teams by"],
  },
  mappedWaited: {
    go: `await Promise.all((input.ids ?? []).map(async () => { ${users} })); ${seats}`,
    lines: ["lock users>seats by"],
  },
  caught: {
    go: `try { ${users} throw new Error("x"); } catch { ${seats} }`,
    lines: ["lock users>seats by"],
  },
  raised: {
    part: `try { ${users} raise("Late", { id: 1 }); } catch { ${seats} }`,
    go: ``,
    lines: ["lock users>seats by{raised.part}"],
  },
  atLast: {
    go: `try { ${users} if (input.paid) return; ${teams} } finally { ${seats} }`,
    lines: ["lock users>teams>seats by"],
  },
  atLastOfLoop: {
    go: `for (;;) { try { ${users} break; } finally { ${seats} } }`,
    lines: ["lock users>seats by"],
  },
  partFails: {
    part: `if (input.paid) raise("Late", { id: 1 }); return null;`,
    go: `try { await tx.transaction(async (own) => { await own.delete(table.users); await part.run({ input: row }); }); } catch { ${seats} }`,
    lines: [],
  },
  partFailsAfter: {
    go: `${users} try { await tx.transaction(async (own) => { await own.delete(table.teams); }); } catch { ${seats} }`,
    lines: ["lock users>seats by", "lock users>teams by"],
  },
  partGoesOn: {
    go: `await tx.transaction(async (own) => { await own.delete(table.users); }); ${seats}`,
    lines: ["lock users>seats by"],
  },
  upsertLocks: {
    go: `await tx.insert(table.users).values({ id: 1 }).onConflictDoUpdate({ target: table.users.id, set: { status: "x" } }); ${seats}`,
    lines: ["lock users>seats by"],
  },
  upsertText: {
    go: `await tx.execute(sql\`insert into users (id) values (1) on conflict (id) do update set status = 'x'\`); ${seats}`,
    lines: ["lock users>seats by"],
  },
  insertOnly: {
    go: `await tx.insert(table.users).values({ id: 1 }).onConflictDoNothing(); ${seats}`,
    lines: [],
  },
};

test.each([
  ["a value that may be missing is none of the words", missing],
  ["a schema that may change a word gives back an unknown one", schemas],
  ["a lock holds only after the code waits for it", waits],
  ["an order of locks follows what the code waits for, and what fails", orders],
])("%s", { timeout: 60_000 }, (_, forms) => {
  expect(linesOf(forms)).toEqual(expected(forms));
});
