import { expect, test } from "vitest";

import { expected, linesOf } from "./forms/lines";
import type { Form } from "./forms/lines";

const guard = `if (row.status !== "a") return; await to("b");`;
const all = `(await tx.select().from($T))`;
const eachOpen = `for (const each of open) { if (each.status !== "a") continue; await to("b"); }`;

/** The code reads all rows, takes the lock, and then checks some of them. */
const after = (take: string, check: string, lines: string[]): Form => ({
  go: `${take} await lockAll(); ${check}`,
  lines,
});

const items: Record<string, Form> = {
  filtered: after(`const open = ${all}.filter((each) => each.id > 0);`, eachOpen, ["a>b check"]),
  sorted: after(`const open = ${all}.toSorted((a, b) => a.id - b.id);`, eachOpen, ["a>b check"]),
  copied: after(`const open = [...${all}];`, eachOpen, ["a>b check"]),
  ownRow: {
    go: `await Promise.all([row].map(async (each = row) => { if (each.status !== "a") return; await to("b"); }));`,
    lines: ["a>b check"],
  },
  atPlace: after(`const mine = ${all}.at(0);`, `if (mine?.status === "a") return; await to("b");`, [
    "c>b check",
  ]),
  lastFound: after(
    `const mine = ${all}.findLast((each) => each.id > 0);`,
    `if (mine?.status !== "a") return; await to("b");`,
    ["a>b check"],
  ),
  noLastFound: after(
    `const mine = ${all}.findLast((each) => each.id > 0);`,
    `if (mine?.status === "a") return; await to("b");`,
    ["any>b by"],
  ),
  mapped: after(`const open = ${all}.map((each) => ({ id: each.id, status: "a" }));`, eachOpen, [
    "any>b by",
  ]),
  wordAt: {
    go: `const only = ["a"].at(input.id); if (row.status !== only) return; await to("b");`,
    lines: ["a>b check"],
  },
  noWordAt: {
    go: `const shut = ["a"].at(input.id); if (row.status === shut) return; await to("b");`,
    lines: ["any>b by"],
  },
  wordsOfTwo: {
    go: `const open = input.paid ? ["a"] : ["a", "b"]; if (!open.includes(row.status)) return; await to("c");`,
    lines: ["a>c check", "b>c check"],
  },
  listOrText: {
    go: `const open = input.paid ? ["a"] : "abc"; if (!open.includes(row.status)) return; await to("b");`,
    lines: ["any>b by"],
  },
  unitedAll: {
    go: `const open = await tx.select().from($T).unionAll(tx.select().from(table.users)); ${eachOpen}`,
    lines: ["any>b by"],
  },
  inBoth: after(
    `const open = await tx.select().from($T).intersect(tx.select().from($T));`,
    eachOpen,
    ["a>b check"],
  ),
  otherInText: after(
    "const open = await tx.select().from($T).where(sql`id in (select id from ${table.users})`);",
    eachOpen,
    ["a>b check"],
  ),
  rowOrText: {
    go: `const mine = input.paid ? row : (input.text ?? ""); if (mine) return; await to("b");`,
    lines: ["any>b by"],
  },
  twoTables: {
    go: `const [user] = await tx.select().from(table.users); const now = input.paid ? row.status : user?.status; if (now !== "a") return; await to("b");`,
    lines: ["any>b by"],
  },
  oneTable: {
    go: `const [mine] = await tx.select().from($T); const now = input.paid ? row.status : mine?.status; if (now !== "a") return; await to("b");`,
    lines: ["a>b check"],
  },
};

const open = `const open = (...all: { status: string }[]) => { for (const each of all) each.status = "a"; };`;
const second = `const second = (one: { status: string }, two: { status: string }) => { two.status = one.status; };`;
const stray = `const stray = { id: 2, status: "x" };`;

const given: Record<string, Form> = {
  inRest: { beside: open, go: `${stray} open(stray, row); ${guard}`, lines: ["any>b by"] },
  bySpread: {
    beside: second,
    go: `${stray} const pair = [stray, row] as const; second(...pair); ${guard}`,
    lines: ["any>b by"],
  },
  inPlace: { beside: second, go: `${stray} second(row, stray); ${guard}`, lines: ["a>b check"] },
  atOnce: {
    beside: open,
    go: `${stray} open(stray); ((each: { status: string }) => each.status)(row); ${guard}`,
    lines: ["a>b check"],
  },
  byDefault: {
    go: `const { mine = row }: { mine?: typeof row } = {}; mine.status = "a"; ${guard}`,
    lines: ["any>b by"],
  },
  ofOuter: {
    go: `const tree = { status: "x", kid: { status: "a" } }; tree.status = "c"; if (row.status !== tree.kid.status) return; await to("b");`,
    lines: ["a>b check"],
  },
};

/** A write by text, of a column that only the run knows. */
const textWrite = (of: string) =>
  `await tx.execute(sql\`update \${${of}} set \${sql.raw(input.text ?? "")}\`); ${guard}`;

const others: Record<string, Form> = {
  anyColumn: { go: textWrite("$T"), lines: ["?>? by", "a>b check"] },
  ofOther: { go: textWrite("table.users"), lines: ["a>b check", "lock users>ofother by"] },
};

/** An operation gives another one an input with no `mode`, which its schema fills. */
const noMode = (name: string, sent: string): Form => ({
  beside: `
    const byMode = operation({ label: "$name.byMode", input: input.extend({ mode: word.default("c") }), depends: { tx }, run: async ({ tx }, { input }) => { await tx.update($name).set({ status: input.mode ?? "b" }).where(eq($name.id, 1)); } });
    forms.push(operation({ label: "$name.start", input, depends: { byMode: byMode.controller }, run: ({ byMode }, { input }) => byMode.run({ input: ${sent} }) }));
  `,
  go: "",
  lines: ["a", "b", "c"].map((each) => `any>${each} by{${name}.start}`),
});

const defaults: Record<string, Form> = {
  byFunction: {
    column: `text("status").$default(() => "b").notNull()`,
    go: `await tx.insert($T).values({ id: 3 }); await to("c");`,
    lines: ["any>c by", "new>b by"],
  },
  byOtherFunction: {
    column: `text("status").$defaultFn(() => "b").notNull()`,
    go: `await tx.insert($T).values({ id: 3 }); await to("c");`,
    lines: ["any>c by", "new>b by"],
  },
  inSchema: noMode("inSchema", `{ id: 1, status: "a" }`),
  inUndefined: noMode("inUndefined", `{ id: 1, status: "a", mode: undefined }`),
  inEither: noMode("inEither", `input.paid ? { id: 1, status: "a" } : { id: 2, status: "a" }`),
};

const users = `tx.delete(table.users)`;
const teams = `await tx.delete(table.teams);`;

const waits: Record<string, Form> = {
  atLast: { go: `await ${users}.finally(() => 1); ${teams}`, lines: ["lock users>teams by"] },
  lockAtLast: {
    go: `await lockAll().finally(() => 1); if ((await find()).status !== "a") return; await to("b");`,
    lines: ["a>b locked"],
  },
  inBrackets: { go: `await (${users}); ${teams}`, lines: ["lock users>teams by"] },
  asType: { go: `await (${users} as Promise<unknown>); ${teams}`, lines: ["lock users>teams by"] },
  inFunction: {
    go: `async function first() { return ${users}; } await first(); ${teams}`,
    lines: [],
  },
  returned: {
    go: `await Promise.all([1].map(() => { return ${users}; })); ${teams}`,
    lines: ["lock users>teams by"],
  },
  handedOn: {
    beside: `const later = (run: () => Promise<unknown>) => run;`,
    go: `later(() => lockAll()); if ((await find()).status !== "a") return; await to("b");`,
    lines: ["a>b check"],
  },
  leftLoop: {
    go: `for (;;) { if (input.paid) { ${teams} break; } switch (input.mode) { case "x": row.id; break; } await ${users}; break; }`,
    lines: [],
  },
  notReturned: {
    go: `await Promise.all([1].map(() => { void ${users}; })); ${teams}`,
    lines: [],
  },
};

test.each([
  ["rows and words that code picks out of a list are still those of the list", items],
  ["a call changes the arguments that its function changes, and no other", given],
  ["a write of a column the graph cannot name is of its own table", others],
  ["a word that a default gives has a line", defaults],
  ["a table is locked when the run itself waited for the call", waits],
])("%s", { timeout: 60_000 }, (_, forms) => {
  expect(linesOf(forms)).toEqual(expected(forms));
});
